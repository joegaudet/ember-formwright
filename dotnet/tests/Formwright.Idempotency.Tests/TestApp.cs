using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Logging;

namespace Formwright.Idempotency.Tests;

/// <summary>
/// An ASP.NET Core app on a TestServer, with the middleware in front of one handler. The handler
/// counts its calls, echoes the body, and answers as the test asks.
/// </summary>
public sealed class TestApp : IAsyncDisposable
{
    public const string Key = "8e03978e-40d5-43e8-bc93-6894a57f9324";
    public const string Order = "{\"sku\":\"TBL-OAK-180\",\"qty\":1}";
    public const string Docs = "https://joegaudet.com/ember-formwright/guide/going-further/idempotency.md";

    private readonly List<IdempotencyEvent> _events = [];
    private WebApplication? _app;
    private int _count;

    private TestApp()
    {
    }

    /// <summary>The status of each answer. The default is 201.</summary>
    public Func<int> Status { get; set; } = () => 201;

    /// <summary>The wait of the handler, in milliseconds.</summary>
    public int Delay { get; set; }

    /// <summary>More response headers.</summary>
    public List<KeyValuePair<string, string>> Headers { get; } = [];

    /// <summary>The handler throws an exception.</summary>
    public bool Throws { get; set; }

    /// <summary>The calls of the handler.</summary>
    public int Count => Volatile.Read(ref _count);

    /// <summary>The events of the middleware, when the test captures them.</summary>
    public IReadOnlyList<IdempotencyEvent> Events
    {
        get
        {
            lock (_events) return _events.ToList();
        }
    }

    public HttpClient Client { get; private set; } = null!;

    public static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Starts an app.</summary>
    /// <param name="configure">Changes the options. The store is a new memory store.</param>
    /// <param name="before">Adds middleware before UseIdempotency.</param>
    /// <param name="map">Maps more routes. The handler takes each other route.</param>
    /// <param name="builder">Changes the builder, for example the logging.</param>
    /// <param name="captureEvents">Sets OnEvent to capture the events.</param>
    public static async Task<TestApp> StartAsync(
        Action<IdempotencyOptions>? configure = null,
        Action<WebApplication>? before = null,
        Action<WebApplication, TestApp>? map = null,
        Action<WebApplicationBuilder>? builder = null,
        bool captureEvents = true)
    {
        var test = new TestApp();
        var web = WebApplication.CreateBuilder();
        web.WebHost.UseTestServer();
        web.Logging.ClearProviders();
        builder?.Invoke(web);
        web.Services.AddIdempotency(options =>
        {
            options.Store = new MemoryStore();
            if (captureEvents)
            {
                options.OnEvent = e =>
                {
                    lock (test._events) test._events.Add(e);
                };
            }
            configure?.Invoke(options);
        });
        var app = web.Build();
        before?.Invoke(app);
        app.UseIdempotency();
        map?.Invoke(app, test);
        app.Map("/{**path}", test.HandleAsync);
        await app.StartAsync(Ct);
        test._app = app;
        test.Client = app.GetTestClient();
        return test;
    }

    /// <summary>Sends one request.</summary>
    /// <param name="method">The method.</param>
    /// <param name="path">The path and the query string.</param>
    /// <param name="body">The body.</param>
    /// <param name="key">The key, sent as a Structured Field string. Null sends no header.</param>
    /// <param name="rawKey">The raw header value. It wins over the key.</param>
    /// <param name="contentType">The content type.</param>
    /// <param name="headers">More request headers.</param>
    public async Task<Answer> SendAsync(
        string method = "POST",
        string path = "/orders",
        string body = Order,
        string? key = Key,
        string? rawKey = null,
        string contentType = "application/json",
        IEnumerable<KeyValuePair<string, string>>? headers = null)
    {
        using var request = new HttpRequestMessage(new HttpMethod(method), path);
        if (method is not ("GET" or "HEAD"))
        {
            request.Content = new ByteArrayContent(Encoding.UTF8.GetBytes(body));
            request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(contentType);
        }
        if (rawKey is not null) request.Headers.TryAddWithoutValidation("Idempotency-Key", rawKey);
        else if (key is not null) request.Headers.TryAddWithoutValidation("Idempotency-Key", $"\"{key}\"");
        foreach (var (name, value) in headers ?? []) request.Headers.TryAddWithoutValidation(name, value);
        return await Answer.FromAsync(await Client.SendAsync(request, Ct));
    }

    public async ValueTask DisposeAsync()
    {
        Client.Dispose();
        if (_app is not null) await _app.DisposeAsync();
    }

    private async Task HandleAsync(HttpContext context)
    {
        var count = Interlocked.Increment(ref _count);
        using var reader = new StreamReader(context.Request.Body);
        var text = await reader.ReadToEndAsync(context.RequestAborted);
        if (Delay > 0) await Task.Delay(Delay, context.RequestAborted);
        if (Throws) throw new InvalidOperationException("boom");
        context.Response.StatusCode = Status();
        context.Response.ContentType = "application/json";
        foreach (var (name, value) in Headers) context.Response.Headers.Append(name, value);
        await context.Response.WriteAsync(JsonSerializer.Serialize(new { id = 40 + count, echo = text }), context.RequestAborted);
    }
}

/// <summary>The answer to one request, read in full.</summary>
public sealed record Answer(int Status, HttpResponseHeaders Headers, HttpContentHeaders ContentHeaders, string Text)
{
    public static async Task<Answer> FromAsync(HttpResponseMessage response)
    {
        using (response)
            return new Answer((int)response.StatusCode, response.Headers, response.Content.Headers, await response.Content.ReadAsStringAsync());
    }

    /// <summary>The value of a header, from the response headers or the content headers, or null.</summary>
    public string? Header(string name) =>
        Headers.TryGetValues(name, out var values) || ContentHeaders.TryGetValues(name, out values) ? string.Join(", ", values) : null;

    /// <summary>The Idempotent-Replayed header, or null.</summary>
    public string? Replayed => Header("Idempotent-Replayed");

    /// <summary>The <c>type</c> of a problem body.</summary>
    public string ProblemType
    {
        get
        {
            Assert.Equal("application/problem+json", Header("Content-Type"));
            using var json = JsonDocument.Parse(Text);
            return json.RootElement.GetProperty("type").GetString()!;
        }
    }
}

/// <summary>A logger provider that keeps each line.</summary>
public sealed class CapturingLoggerProvider : ILoggerProvider
{
    private readonly List<(string Category, LogLevel Level, string Message)> _lines = [];

    public IReadOnlyList<(string Category, LogLevel Level, string Message)> Lines
    {
        get
        {
            lock (_lines) return _lines.ToList();
        }
    }

    public ILogger CreateLogger(string categoryName) => new Logger(this, categoryName);

    public void Dispose()
    {
    }

    private sealed class Logger(CapturingLoggerProvider provider, string category) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            lock (provider._lines) provider._lines.Add((category, logLevel, formatter(state, exception)));
        }
    }
}
