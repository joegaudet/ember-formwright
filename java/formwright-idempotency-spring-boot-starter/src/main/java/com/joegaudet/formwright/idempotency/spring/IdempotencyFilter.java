package com.joegaudet.formwright.idempotency.spring;

import com.joegaudet.formwright.idempotency.Begin;
import com.joegaudet.formwright.idempotency.EngineRequest;
import com.joegaudet.formwright.idempotency.Header;
import com.joegaudet.formwright.idempotency.IdempotencyEngine;
import com.joegaudet.formwright.idempotency.IdempotencyKey;
import com.joegaudet.formwright.idempotency.SavedResponse;
import com.joegaudet.formwright.idempotency.Scopes;
import com.joegaudet.formwright.idempotency.Ticket;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.MultipartConfigElement;
import jakarta.servlet.ServletContext;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.beans.factory.BeanFactoryUtils;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.annotation.AnnotationAwareOrderComparator;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.context.support.WebApplicationContextUtils;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerExecutionChain;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.servlet.handler.AbstractHandlerMethodMapping;
import org.springframework.web.util.ServletRequestPathUtils;

/**
 * The servlet filter of the middleware. It runs the engine before the handler: it passes the
 * request, answers with a problem or a replay, or runs the handler with a claim. After the handler,
 * it saves or releases the record, and then sends the response.
 *
 * <p>It runs after Spring Security, so that the scope has the user. When the handler starts async
 * processing, or sends an error that the container turns into an error page, the filter finishes
 * the record in the async or the error dispatch. {@link IdempotencyRequestListener} finishes a
 * record that no dispatch finished.
 */
public final class IdempotencyFilter implements Filter {

  /** The order of the filter: after Spring Security (-100), before the dispatcher servlet. */
  public static final int DEFAULT_ORDER = -90;

  /** The dispatcher types of the filter. */
  public static final Set<DispatcherType> DISPATCHER_TYPES =
      Collections.unmodifiableSet(EnumSet.of(DispatcherType.REQUEST, DispatcherType.ASYNC, DispatcherType.ERROR));

  private static final String PENDING = IdempotencyFilter.class.getName() + ".pending";

  /**
   * A claim whose handler did not finish yet, and the response that keeps its body. Each capture of
   * the claim shares {@code saved}, so the record is saved one time.
   */
  private record Pending(Ticket ticket, CapturingResponse capture, AtomicBoolean saved) {}

  /** The handler mappings of the app, and whether one handler has {@link Idempotent}. */
  private record Handlers(List<HandlerMapping> mappings, boolean anyMarked) {}

  private final IdempotencyEngine engine;
  private final IdempotencyScopeResolver scope;
  private final MultipartConfigElement multipart;
  private volatile Handlers handlers;

  /**
   * A filter for an engine.
   *
   * @param engine the engine
   * @param scope gives the user of a request
   * @param multipart the multipart limits of the app, or {@code null}
   */
  public IdempotencyFilter(IdempotencyEngine engine, IdempotencyScopeResolver scope,
      MultipartConfigElement multipart) {
    this.engine = engine;
    this.scope = scope;
    this.multipart = multipart;
  }

  @Override
  public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
      throws IOException, ServletException {
    if (!(request instanceof HttpServletRequest http) || !(response instanceof HttpServletResponse httpResponse)) {
      chain.doFilter(request, response);
      return;
    }
    switch (http.getDispatcherType()) {
      case REQUEST -> begin(http, httpResponse, chain);
      case ASYNC -> resume(http, httpResponse, chain, false);
      case ERROR -> resume(http, httpResponse, chain, true);
      default -> chain.doFilter(request, response);
    }
  }

  private void begin(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws IOException, ServletException {
    if (!engine.protects(request.getMethod()) || request.getAttribute(PENDING) != null) {
      chain.doFilter(request, response);
      return;
    }
    // The body filter wraps the request before Spring Security. Without it, this filter wraps it.
    CachedBodyRequest existing = (CachedBodyRequest) request.getAttribute(CachedBodyRequest.ATTRIBUTE);
    CachedBodyRequest[] created = {null};
    HttpServletRequest original = request;
    String query = request.getQueryString();
    Begin begin = engine.begin(EngineRequest.builder()
        .method(request.getMethod())
        .path(request.getRequestURI())
        .target(query == null || query.isEmpty() ? request.getRequestURI() : request.getRequestURI() + "?" + query)
        .key(request.getHeader(IdempotencyKey.HEADER))
        .contentType(request.getContentType())
        .contentLength(request.getContentLengthLong())
        .scope(() -> Scopes.defaultScope(scope.user(original), original.getHeader("Authorization")))
        .body(() -> {
          if (existing != null) {
            return existing.cachedBody();
          }
          created[0] = new CachedBodyRequest(original, engine.options().maxBodyBytes(), multipart);
          original.setAttribute(CachedBodyRequest.ATTRIBUTE, created[0]);
          return created[0].cachedBody();
        })
        .markedRequired(() -> isMarked(original))
        .build());
    HttpServletRequest forward = created[0] == null ? request : created[0];
    switch (begin) {
      case Begin.Pass pass -> chain.doFilter(forward, response);
      case Begin.Respond respond -> write(response, respond.response());
      case Begin.Proceed proceed -> run(proceed.ticket(), forward, response, chain);
    }
  }

  private void run(Ticket ticket, HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws IOException, ServletException {
    Pending pending = pending(ticket, response, new AtomicBoolean());
    request.setAttribute(PENDING, pending);
    dispatch(request, pending.capture(), chain);
    afterDispatch(request, pending, false);
  }

  private void resume(HttpServletRequest request, HttpServletResponse response, FilterChain chain, boolean error)
      throws IOException, ServletException {
    if (!(request.getAttribute(PENDING) instanceof Pending pending)) {
      chain.doFilter(request, response);
      return;
    }
    if (error) {
      pending = pending(pending.ticket(), response, pending.saved());
      request.setAttribute(PENDING, pending);
      dispatch(request, pending.capture(), chain);
    } else {
      dispatch(request, response, chain);
    }
    afterDispatch(request, pending, error);
  }

  /** A body over the limit saves the record before its first byte goes to the client. */
  private Pending pending(Ticket ticket, HttpServletResponse response, AtomicBoolean saved) {
    CapturingResponse capture = new CapturingResponse(response, engine.options().maxResponseBytes(),
        record -> save(ticket, saved, record));
    return new Pending(ticket, capture, saved);
  }

  private void dispatch(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws IOException, ServletException {
    try {
      chain.doFilter(request, response);
    } catch (IOException | ServletException | RuntimeException | Error e) {
      if (request.getAttribute(PENDING) instanceof Pending pending) {
        request.removeAttribute(PENDING);
        try {
          engine.abort(pending.ticket());
        } catch (RuntimeException release) {
          e.addSuppressed(release);
        }
      }
      throw e;
    }
  }

  private void afterDispatch(HttpServletRequest request, Pending pending, boolean errorDispatch) throws IOException {
    if (request.isAsyncStarted() || (pending.capture().errorSent() && !errorDispatch)) {
      return;
    }
    request.removeAttribute(PENDING);
    try {
      finish(pending);
    } finally {
      pending.capture().copyToResponse();
    }
  }

  private void finish(Pending pending) {
    CapturingResponse capture = pending.capture();
    byte[] body = capture.overLimit() || capture.errorSent() ? new byte[0] : capture.body();
    save(pending.ticket(), pending.saved(), new SavedResponse(capture.getStatus(), capture.headers(), body));
  }

  private void save(Ticket ticket, AtomicBoolean saved, SavedResponse record) {
    if (saved.compareAndSet(false, true)) {
      engine.finish(ticket, record);
    }
  }

  /**
   * Finishes a claim that no dispatch finished: for example an error with no error page. The
   * record keeps the status and the headers, with no body.
   *
   * @param request the request at its end
   */
  void finishLeftover(ServletRequest request) {
    if (request.getAttribute(PENDING) instanceof Pending pending) {
      request.removeAttribute(PENDING);
      finish(pending);
    }
  }

  private static void write(HttpServletResponse response, SavedResponse saved) throws IOException {
    response.setStatus(saved.status());
    for (Header header : saved.headers()) {
      response.addHeader(header.name(), header.value());
    }
    byte[] body = saved.body();
    response.setContentLength(body.length);
    if (body.length > 0) {
      response.getOutputStream().write(body);
    }
  }

  private boolean isMarked(HttpServletRequest request) {
    Handlers found = handlers(request.getServletContext());
    if (!found.anyMarked()) {
      return false;
    }
    Set<String> before = new HashSet<>(Collections.list(request.getAttributeNames()));
    Object path = request.getAttribute(ServletRequestPathUtils.PATH_ATTRIBUTE);
    try {
      ServletRequestPathUtils.parseAndCache(request);
      for (HandlerMapping mapping : found.mappings()) {
        HandlerExecutionChain chain = mapping.getHandler(request);
        if (chain != null) {
          return chain.getHandler() instanceof HandlerMethod method && isMarked(method);
        }
      }
      return false;
    } catch (Exception e) {
      return false;
    } finally {
      for (String name : Collections.list(request.getAttributeNames())) {
        if (!before.contains(name)) {
          request.removeAttribute(name);
        }
      }
      if (path != null) {
        request.setAttribute(ServletRequestPathUtils.PATH_ATTRIBUTE, path);
      }
    }
  }

  private static boolean isMarked(HandlerMethod method) {
    return method.hasMethodAnnotation(Idempotent.class)
        || AnnotatedElementUtils.hasAnnotation(method.getBeanType(), Idempotent.class);
  }

  private Handlers handlers(ServletContext servletContext) {
    Handlers found = handlers;
    if (found != null) {
      return found;
    }
    WebApplicationContext context = WebApplicationContextUtils.findWebApplicationContext(servletContext);
    if (context == null) {
      return new Handlers(List.of(), false);
    }
    List<HandlerMapping> mappings = new ArrayList<>(
        BeanFactoryUtils.beansOfTypeIncludingAncestors(context, HandlerMapping.class, true, false).values());
    AnnotationAwareOrderComparator.sort(mappings);
    boolean anyMarked = false;
    for (HandlerMapping mapping : mappings) {
      if (mapping instanceof AbstractHandlerMethodMapping<?> methods) {
        anyMarked |= methods.getHandlerMethods().values().stream().anyMatch(IdempotencyFilter::isMarked);
      }
    }
    found = new Handlers(List.copyOf(mappings), anyMarked);
    handlers = found;
    return found;
  }
}
