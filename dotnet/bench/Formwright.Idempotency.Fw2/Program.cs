// FW-2 of the plan: the cost of the middleware for one large multipart/form-data POST.
//
//   dotnet run -c Release --project dotnet/bench/Formwright.Idempotency.Fw2
//
// For each mode, the program starts a new server process, sends warm-up requests, then measured
// requests of 10 MiB (the default MaxBodyBytes, so the middleware protects them). The handler
// reads the form with ReadFormAsync and gives the SHA-256 of the file. The program reports the
// time of each request, the peak RSS of the server (VmHWM) and the bytes that the server
// allocated for each request.
//
// Modes: none (no middleware), no-key (the middleware, no Idempotency-Key header), key (the
// middleware, a new key for each request).
using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Formwright.Idempotency;

if (args.Length > 0 && args[0] == "serve")
{
    await Serve(int.Parse(args[1], CultureInfo.InvariantCulture), args[2]);
    return;
}

var requests = args.Length > 0 ? int.Parse(args[0], CultureInfo.InvariantCulture) : 20;
const int Warmup = 3;
const string Boundary = "----Fw2Boundary7MA4YWxkTrZu0gW";
var body = Multipart(Boundary, (int)IdempotencyDefaults.MaxBodyBytes, out var fileSha);
Console.WriteLine($"Body: {body.Length:N0} bytes of multipart/form-data (MaxBodyBytes {IdempotencyDefaults.MaxBodyBytes:N0}), {requests} requests after {Warmup} warm-up requests.");
Console.WriteLine();
Console.WriteLine("| Mode | Median ms | p95 ms | Server peak RSS MiB | Allocated MiB per request |");
Console.WriteLine("| ---- | --------: | -----: | ------------------: | ------------------------: |");
foreach (var mode in new[] { "none", "no-key", "key" })
{
    var result = await Measure(mode, body, fileSha, requests, Warmup);
    Console.WriteLine(string.Create(CultureInfo.InvariantCulture,
        $"| {mode} | {result.Median:F1} | {result.P95:F1} | {result.PeakRssMiB:F1} | {result.AllocatedMiB:F1} |"));
}

static async Task<Result> Measure(string mode, byte[] body, string fileSha, int requests, int warmup)
{
    var port = FreePort();
    var dll = typeof(Result).Assembly.Location;
    using var server = Process.Start(new ProcessStartInfo("dotnet", [dll, "serve", port.ToString(CultureInfo.InvariantCulture), mode])
    {
        RedirectStandardOutput = true,
        RedirectStandardError = true,
    })!;
    _ = server.StandardOutput.ReadToEndAsync();
    _ = server.StandardError.ReadToEndAsync();
    using var client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}") };
    for (var i = 0; ; i++)
    {
        try
        {
            if ((await client.GetAsync("/health")).IsSuccessStatusCode) break;
        }
        catch (HttpRequestException) when (i < 300)
        {
            await Task.Delay(100);
        }
    }

    var times = new List<double>();
    long allocatedBefore = 0;
    for (var i = 0; i < warmup + requests; i++)
    {
        if (i == warmup) allocatedBefore = (await Memory(client)).Allocated;
        using var content = new ByteArrayContent(body);
        content.Headers.ContentType = MediaTypeHeaderValue.Parse($"multipart/form-data; boundary={Boundary}");
        using var request = new HttpRequestMessage(HttpMethod.Post, "/upload") { Content = content };
        if (mode == "key") request.Headers.TryAddWithoutValidation("Idempotency-Key", $"\"{Guid.NewGuid()}\"");
        var started = Stopwatch.GetTimestamp();
        using var response = await client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        var elapsed = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        if (response.StatusCode != HttpStatusCode.Created || !text.Contains(fileSha, StringComparison.Ordinal))
            throw new InvalidOperationException($"{mode}: {(int)response.StatusCode} {text}");
        if (response.Headers.Contains("Idempotent-Replayed")) throw new InvalidOperationException($"{mode}: a replay");
        if (i >= warmup) times.Add(elapsed);
    }
    var memory = await Memory(client);
    var peak = PeakRss(server.Id);
    server.Kill(entireProcessTree: true);
    await server.WaitForExitAsync();
    times.Sort();
    return new Result(
        times[times.Count / 2],
        times[Math.Min(times.Count - 1, (int)Math.Ceiling(times.Count * 0.95) - 1)],
        peak / 1024.0 / 1024.0,
        (memory.Allocated - allocatedBefore) / (double)requests / 1024.0 / 1024.0);
}

static async Task<(long Allocated, long PeakWorkingSet)> Memory(HttpClient client)
{
    using var json = JsonDocument.Parse(await client.GetStringAsync("/memory"));
    return (json.RootElement.GetProperty("allocated").GetInt64(), json.RootElement.GetProperty("peakWorkingSet").GetInt64());
}

static long PeakRss(int pid)
{
    foreach (var line in File.ReadLines($"/proc/{pid}/status"))
    {
        if (line.StartsWith("VmHWM:", StringComparison.Ordinal))
            return long.Parse(line[6..].Trim().Split(' ')[0], CultureInfo.InvariantCulture) * 1024;
    }
    return 0;
}

static int FreePort()
{
    using var listener = new TcpListener(IPAddress.Loopback, 0);
    listener.Start();
    return ((IPEndPoint)listener.LocalEndpoint).Port;
}

static byte[] Multipart(string boundary, int total, out string fileSha)
{
    var head = Encoding.ASCII.GetBytes(string.Join("\r\n",
        $"--{boundary}",
        "Content-Disposition: form-data; name=\"sku\"",
        "",
        "TBL-OAK-180",
        $"--{boundary}",
        "Content-Disposition: form-data; name=\"file\"; filename=\"scan.bin\"",
        "Content-Type: application/octet-stream",
        "",
        ""));
    var tail = Encoding.ASCII.GetBytes($"\r\n--{boundary}--\r\n");
    var file = new byte[total - head.Length - tail.Length];
    new Random(7).NextBytes(file);
    fileSha = Convert.ToHexString(SHA256.HashData(file)).ToLowerInvariant();
    return [.. head, .. file, .. tail];
}

static async Task Serve(int port, string mode)
{
    var builder = WebApplication.CreateBuilder();
    builder.WebHost.UseUrls($"http://127.0.0.1:{port}");
    builder.Logging.SetMinimumLevel(LogLevel.Warning);
    builder.Services.AddIdempotency(options => options.Store = new MemoryStore());
    var app = builder.Build();
    if (mode != "none") app.UseIdempotency();
    app.MapGet("/health", () => "ok");
    app.MapGet("/memory", () => Results.Json(new
    {
        allocated = GC.GetTotalAllocatedBytes(precise: true),
        peakWorkingSet = Process.GetCurrentProcess().PeakWorkingSet64,
    }));
    app.MapPost("/upload", async (HttpRequest request) =>
    {
        var form = await request.ReadFormAsync(request.HttpContext.RequestAborted);
        var file = form.Files["file"] ?? throw new InvalidOperationException("No file.");
        await using var stream = file.OpenReadStream();
        var sha = Convert.ToHexString(await SHA256.HashDataAsync(stream, request.HttpContext.RequestAborted)).ToLowerInvariant();
        return Results.Created("/uploads/1", new { sku = form["sku"].ToString(), bytes = file.Length, sha256 = sha });
    });
    await app.RunAsync();
}

internal sealed record Result(double Median, double P95, double PeakRssMiB, double AllocatedMiB);
