"""The Django middleware.

.. code-block:: python

    MIDDLEWARE = [
        # ...
        "django.contrib.auth.middleware.AuthenticationMiddleware",
        "formwright_idempotency.django.IdempotencyMiddleware",
        # ...
    ]
    FORMWRIGHT_IDEMPOTENCY = {
        "STORE": "formwright_idempotency.stores.RedisStore",
        "STORE_OPTIONS": {"url": "redis://127.0.0.1:6379/0"},
    }
"""

from __future__ import annotations

import io
import threading
from collections.abc import AsyncIterator, Callable, Iterable, Iterator, Mapping
from typing import Any

from asgiref.sync import sync_to_async
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.signals import got_request_exception
from django.http import HttpRequest, HttpResponse
from django.http.request import RawPostDataException
from django.http.response import HttpResponseBase
from django.urls import Resolver404, resolve

from .._marks import is_marked
from .._paths import quote_path
from ..asgi import request_target as asgi_target
from ..engine import EngineRequest, IdempotencyEngine, Pass, Respond, Ticket
from ..response import DEFAULTS
from ..scope import default_scope
from ..store import SavedResponse
from ..wsgi import NO_BODY
from ..wsgi import request_target as wsgi_target

SETTING = "FORMWRIGHT_IDEMPOTENCY"
"""The name of the Django setting."""

OPTIONS = (
    "store",
    "store_options",
    "scope",
    "methods",
    "required",
    "ttl",
    "lock_timeout",
    "save_server_errors",
    "max_body_bytes",
    "max_response_bytes",
    "save_headers",
    "on_event",
)
"""The keys of the setting. Write them in upper case or in lower case."""

_EXCEPTION = "_formwright_idempotency_exception"


def _mark_exception(sender: object, request: HttpRequest | None = None, **extra: Any) -> None:
    # Django turns an exception of a view into a 500 response before the middleware sees it,
    # and sends this signal first. The middleware then releases the record.
    if request is not None:
        setattr(request, _EXCEPTION, True)


got_request_exception.connect(_mark_exception, dispatch_uid="formwright_idempotency")


def user_scope(request: HttpRequest) -> str | None:
    """The default scope hook: the primary key of ``request.user`` for a signed-in user.

    Put the middleware after ``AuthenticationMiddleware``, so that ``request.user`` exists.
    """
    user = getattr(request, "user", None)
    if user is None or not user.is_authenticated:
        return None
    return str(user.pk)


def _setting() -> dict[str, Any]:
    raw = getattr(settings, SETTING, None)
    if not isinstance(raw, Mapping):
        raise ImproperlyConfigured(
            f'Set {SETTING} to a dict with a store, for example {{"STORE":'
            ' "formwright_idempotency.stores.MemoryStore"}.'
        )
    config: dict[str, Any] = {}
    for name, value in raw.items():
        key = str(name).lower()
        if key not in OPTIONS:
            known = ", ".join(option.upper() for option in OPTIONS)
            raise ImproperlyConfigured(
                f"{SETTING} has the unknown key {name}. The keys are {known}."
            )
        config[key] = value
    return config


def _load(value: Any, name: str) -> Any:
    if not isinstance(value, str):
        return value
    from django.utils.module_loading import import_string

    try:
        return import_string(value)
    except ImportError as error:
        raise ImproperlyConfigured(f"{SETTING}[{name!r}]: cannot import {value}.") from error


def _store(config: dict[str, Any]) -> Any:
    if config.get("store") is None:
        raise ImproperlyConfigured(
            f'Set {SETTING}["STORE"], for example "formwright_idempotency.stores.RedisStore".'
        )
    store = _load(config["store"], "STORE")
    options = config.get("store_options") or {}
    if isinstance(store, type) or not hasattr(store, "claim"):
        return store(**options)
    if options:
        raise ImproperlyConfigured(
            f'{SETTING}["STORE_OPTIONS"] needs STORE as a class or a dotted path, not a store.'
        )
    return store


def _marked(request: HttpRequest) -> bool:
    try:
        match = resolve(request.path_info, getattr(request, "urlconf", None))
    except Resolver404:
        return False
    return is_marked(match.func)


def request_target(request: HttpRequest) -> tuple[str, str]:
    """Return the path and the target of a request, as the client sent them."""
    scope = getattr(request, "scope", None)
    if isinstance(scope, dict):
        return asgi_target(scope)
    if request.META.get("RAW_URI") or request.META.get("REQUEST_URI"):
        return wsgi_target(request.META)
    # Django replaces PATH_INFO in META with the decoded path, so encode request.path again.
    path = quote_path(request.path)
    query = str(request.META.get("QUERY_STRING") or "")
    return path, f"{path}?{query}" if query else path


def _content_length(request: HttpRequest) -> int | None:
    value = str(request.META.get("CONTENT_LENGTH") or "")
    return int(value) if value.isdigit() else None


def _body(request: HttpRequest) -> bytes:
    try:
        return request.body
    except RawPostDataException as error:
        raise ImproperlyConfigured(
            "A middleware read the request body before IdempotencyMiddleware. Put"
            " IdempotencyMiddleware above it in MIDDLEWARE."
        ) from error


def _forget_body(request: HttpRequest) -> None:
    # Django keeps a request with a parsed multipart body in a reference cycle with its upload
    # handlers, so the request goes only when the garbage collector runs. Without the
    # middleware, such a request keeps no copy of the body, and its stream is at the end.
    # request.body made a copy and a new stream on it: drop them, so that each large upload
    # does not stay in memory until the collector runs.
    state = vars(request)
    parsed = request.content_type == "multipart/form-data" and "_files" in state
    if parsed and state.pop("_body", None) is not None:
        state["_stream"] = io.BytesIO()


def respond(saved: SavedResponse) -> HttpResponse:
    """Return a Django response for a replay or a problem.

    Django keeps one value for each header name, so the values of a repeated header are
    joined with a comma.
    """
    response = HttpResponse(b"" if saved.status in NO_BODY else saved.body, status=saved.status)
    del response["Content-Type"]
    for name, value in saved.headers:
        response[name] = f"{response[name]}, {value}" if response.has_header(name) else value
    if saved.status not in NO_BODY:
        response["Content-Length"] = str(len(saved.body))
    return response


class _Capture:
    """A copy of the streamed body for the record, up to the limit + 1 byte."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.chunks: list[bytes] = []
        self.size = 0

    def add(self, chunk: bytes) -> None:
        if self.size <= self.limit:
            self.chunks.append(chunk[: self.limit + 1 - self.size])
            self.size += len(chunk)


class _Stream:
    """The streamed body of a claimed request. The record is complete before the last chunk.
    When the server closes the response first, the record is released."""

    def __init__(
        self,
        engine: IdempotencyEngine,
        ticket: Ticket,
        request: HttpRequest,
        response: HttpResponseBase,
        content: Any,
    ) -> None:
        self._engine = engine
        self._request = request
        self._ticket = ticket
        self._status = response.status_code
        self._headers = tuple(response.items())
        self._content = content
        self._capture = _Capture(engine.max_response_bytes)
        self._lock = threading.Lock()
        self._done = False

    def _end(self, finished: bool) -> None:
        with self._lock:
            if self._done:
                return
            self._done = True
        _forget_body(self._request)
        if finished:
            body = b"".join(self._capture.chunks)
            self._engine.finish(self._ticket, SavedResponse(self._status, self._headers, body))
        else:
            self._engine.abort(self._ticket)

    def close(self) -> None:
        """Django calls it when the server closes the response."""
        self._end(finished=False)


class _SyncStream(_Stream):
    def __iter__(self) -> Iterator[bytes]:
        held: bytes | None = None
        for chunk in self._content:
            self._capture.add(chunk)
            if held is not None:
                yield held
            held = chunk
        self._end(finished=True)
        if held is not None:
            yield held


class _AsyncStream(_Stream):
    def __aiter__(self) -> AsyncIterator[bytes]:
        return self._iterate()

    async def _iterate(self) -> AsyncIterator[bytes]:
        held: bytes | None = None
        async for chunk in self._content:
            self._capture.add(chunk)
            if held is not None:
                yield held
            held = chunk
        # A store can use the ORM, and the ORM refuses a call in an event loop.
        await sync_to_async(self._end)(finished=True)
        if held is not None:
            yield held


class IdempotencyMiddleware:
    """A Django middleware that runs each POST and PATCH with an Idempotency-Key one time.

    The setting ``FORMWRIGHT_IDEMPOTENCY`` configures it. ``STORE`` is a store, a class or a
    dotted path, and ``STORE_OPTIONS`` are the arguments of the class. ``SCOPE`` and
    ``ON_EVENT`` take a function or a dotted path. The other keys are the options of
    :class:`formwright_idempotency.IdempotencyEngine`.

    The default scope is the primary key of a signed-in ``request.user``. A view marked with
    :func:`formwright_idempotency.django.idempotent` needs a key. The middleware reads
    ``request.body``, so the body limit is also ``DATA_UPLOAD_MAX_MEMORY_SIZE``: a bigger
    body passes with no protection. The middleware is synchronous. Under ASGI, Django runs it
    in a thread.
    """

    sync_capable = True
    async_capable = False

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponseBase]) -> None:
        self.get_response = get_response
        config = _setting()
        store = _store(config)
        scope = config.get("scope")
        self.scope_hook: Callable[[HttpRequest], object] = (
            user_scope if scope is None else _load(scope, "SCOPE")
        )
        max_body_bytes = int(config.get("max_body_bytes", DEFAULTS.max_body_bytes))
        upload_limit = settings.DATA_UPLOAD_MAX_MEMORY_SIZE
        if upload_limit is not None:
            max_body_bytes = min(max_body_bytes, int(upload_limit))
        on_event = config.get("on_event")
        self.engine = IdempotencyEngine(
            store,
            methods=config.get("methods"),
            required=config.get("required", False),
            ttl=config.get("ttl", DEFAULTS.ttl),
            lock_timeout=config.get("lock_timeout", DEFAULTS.lock_timeout),
            save_server_errors=bool(config.get("save_server_errors", False)),
            max_body_bytes=max_body_bytes,
            max_response_bytes=int(config.get("max_response_bytes", DEFAULTS.max_response_bytes)),
            save_headers=tuple(config.get("save_headers", ())),
            on_event=None if on_event is None else _load(on_event, "ON_EVENT"),
        )

    def _scope(self, request: HttpRequest) -> str:
        user = self.scope_hook(request)
        return default_scope(
            None if user is None else str(user), request.headers.get("Authorization")
        )

    def __call__(self, request: HttpRequest) -> HttpResponseBase:
        method = str(request.method or "GET").upper()
        if method not in self.engine.methods:
            return self.get_response(request)
        path, target = request_target(request)
        begin = self.engine.begin(
            EngineRequest(
                method=method,
                path=path,
                target=target,
                key=request.headers.get("Idempotency-Key"),
                content_type=request.META.get("CONTENT_TYPE") or None,
                content_length=_content_length(request),
                required=lambda: _marked(request),
                scope=lambda: self._scope(request),
                body=lambda: _body(request),
            )
        )
        if isinstance(begin, Pass):
            return self.get_response(request)
        if isinstance(begin, Respond):
            return respond(begin.response)
        ticket = begin.ticket
        try:
            response = self.get_response(request)
        except BaseException:
            self.engine.abort(ticket)
            raise
        finally:
            _forget_body(request)
        if getattr(request, _EXCEPTION, False):
            self.engine.abort(ticket)
        elif response.streaming:
            self._stream(ticket, request, response)
        else:
            body = bytes(getattr(response, "content", b""))
            saved = SavedResponse(response.status_code, tuple(response.items()), body)
            self.engine.finish(ticket, saved)
        return response

    def _stream(self, ticket: Ticket, request: HttpRequest, response: Any) -> None:
        content: Iterable[bytes] = response.streaming_content
        kind = _AsyncStream if response.is_async else _SyncStream
        response.streaming_content = kind(self.engine, ticket, request, response, content)
