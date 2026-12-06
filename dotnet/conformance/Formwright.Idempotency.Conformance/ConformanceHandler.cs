using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;

namespace Formwright.Idempotency.Conformance;

/// <summary>
/// The routes of a conformance app, as in <c>packages/idempotency-conformance/src/app.ts</c>:
/// <c>GET /_conformance/health</c>, <c>GET /_conformance/count?path=</c>, and a handler for each
/// other request that answers as the <c>X-Respond-*</c> headers ask.
/// </summary>
public static class ConformanceHandler
{
    /// <summary>Maps the routes.</summary>
    /// <param name="app">The app, after <c>UseIdempotency</c>.</param>
    public static void Map(WebApplication app)
    {
        var counts = new ConcurrentDictionary<string, int>(StringComparer.Ordinal);
        app.MapGet("/_conformance/health", () => Results.Text("ok"));
        app.MapGet("/_conformance/count", (HttpRequest request) =>
            Results.Json(new { count = counts.GetValueOrDefault(request.Query["path"].ToString()) }));
        app.Map("/{**path}", async context =>
        {
            var path = RawPath(context);
            var count = counts.AddOrUpdate(path, 1, (_, n) => n + 1);
            using var body = new MemoryStream();
            await context.Request.Body.CopyToAsync(body, context.RequestAborted);
            var headers = context.Request.Headers;
            if (int.TryParse(headers["X-Respond-Delay"], CultureInfo.InvariantCulture, out var delay) && delay > 0)
                await Task.Delay(delay, context.RequestAborted);
            if (!string.IsNullOrEmpty(headers["X-Respond-Throw"])) throw new InvalidOperationException("X-Respond-Throw");
            var status = int.TryParse(headers["X-Respond-Status"], CultureInfo.InvariantCulture, out var s) ? s : 201;
            var size = int.TryParse(headers["X-Respond-Size"], CultureInfo.InvariantCulture, out var z) ? z : 0;

            var response = context.Response;
            response.StatusCode = status;
            response.ContentType = "application/json";
            response.Headers.Location = $"{path}/{count}";
            response.Headers.ETag = $"\"{count}\"";
            response.Headers["X-Saved"] = count.ToString(CultureInfo.InvariantCulture);
            response.Headers["X-Request-Id"] = count.ToString(CultureInfo.InvariantCulture);
            response.Headers.SetCookie = $"session={count}";
            var json = JsonSerializer.SerializeToUtf8Bytes(
                new
                {
                    count,
                    method = context.Request.Method,
                    path,
                    bodySha256 = Convert.ToHexString(SHA256.HashData(body.GetBuffer().AsSpan(0, (int)body.Length))).ToLowerInvariant(),
                    bodyBytes = body.Length,
                    padding = new string('x', size),
                });
            await response.Body.WriteAsync(json, context.RequestAborted);
        });
    }

    /// <summary>The path as received, as <c>url.pathname</c> gives it in the TypeScript app.</summary>
    private static string RawPath(HttpContext context)
    {
        var raw = context.Features.Get<IHttpRequestFeature>()?.RawTarget;
        if (string.IsNullOrEmpty(raw) || raw[0] != '/') return context.Request.Path.ToUriComponent();
        var query = raw.IndexOf('?', StringComparison.Ordinal);
        return query < 0 ? raw : raw[..query];
    }
}
