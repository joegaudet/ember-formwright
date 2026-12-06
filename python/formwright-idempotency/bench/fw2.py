"""FW-2: the cost of the middleware for one upload of 10 MiB.

For each framework, the script starts a server with the middleware and a memory store. It sends
the same multipart/form-data POST of 10 MiB with no key, then with a new key, and measures:

- the time from the first byte of the request to the last byte of the response;
- the peak RSS of the server (``VmHWM``, Linux only) over its RSS before the first upload. Each
  mode runs in a new server process.

It also checks that the handler gets the whole file, and that a retry with the same key gets a
replay. Run it from the project folder:

    uv run --frozen python bench/fw2.py
"""

import hashlib
import http.client
import json
import os
import statistics
import subprocess
import sys
import time
import uuid
from pathlib import Path
from typing import Any

MIB = 1024 * 1024
TOTAL = 10 * MIB
"""The size of the whole body. It is max_body_bytes, so the default limit protects it."""
BOUNDARY = "fw2-boundary-5f1e0c"
ROUNDS = 15
PORTS = {"django": 4321, "django-no-upload-limit": 4321, "fastapi": 4322, "flask": 4323}

urlpatterns: list[Any] = []
"""The routes of the Django server."""


def multipart(total: int) -> tuple[bytes, bytes]:
    """A body of ``total`` bytes: a field ``sku`` and a field ``file``. Returns the body and
    the file."""
    head = (
        f"--{BOUNDARY}\r\n"
        'Content-Disposition: form-data; name="sku"\r\n\r\n'
        "TBL-OAK-180\r\n"
        f"--{BOUNDARY}\r\n"
        'Content-Disposition: form-data; name="file"; filename="plan.bin"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n"
    ).encode()
    tail = f"\r\n--{BOUNDARY}--\r\n".encode()
    data = os.urandom(total - len(head) - len(tail))
    return head + data + tail, data


# The servers. Each one has GET /health and POST /upload, which reads the file in chunks.


def _digest(chunks: Any) -> dict[str, Any]:
    digest = hashlib.sha256()
    size = 0
    for chunk in chunks:
        digest.update(chunk)
        size += len(chunk)
    return {"size": size, "sha256": digest.hexdigest()}


def serve_django(port: int, upload_limit: bool) -> None:
    import django
    from django.conf import settings
    from django.core.servers.basehttp import run
    from django.core.wsgi import get_wsgi_application
    from django.http import HttpRequest, HttpResponse, JsonResponse
    from django.urls import path
    from django.views.decorators.csrf import csrf_exempt

    from formwright_idempotency.stores import MemoryStore

    @csrf_exempt
    def upload(request: HttpRequest) -> HttpResponse:
        return JsonResponse(_digest(request.FILES["file"].chunks()))

    def health(request: HttpRequest) -> HttpResponse:
        return HttpResponse("ok")

    urlpatterns.extend([path("upload", upload), path("health", health)])
    extra = {} if upload_limit else {"DATA_UPLOAD_MAX_MEMORY_SIZE": None}
    settings.configure(
        DEBUG=False,
        SECRET_KEY="fw2",
        ALLOWED_HOSTS=["127.0.0.1"],
        ROOT_URLCONF=__name__,
        MIDDLEWARE=["formwright_idempotency.django.IdempotencyMiddleware"],
        FORMWRIGHT_IDEMPOTENCY={"STORE": MemoryStore(), "ON_EVENT": lambda event: None},
        LOGGING={
            "version": 1,
            "disable_existing_loggers": False,
            "loggers": {"django.server": {"level": "CRITICAL"}},
        },
        **extra,
    )
    django.setup()
    run("127.0.0.1", port, get_wsgi_application(), threading=True)


def serve_fastapi(port: int) -> None:
    import uvicorn
    from fastapi import FastAPI, Request
    from starlette.datastructures import UploadFile

    from formwright_idempotency.asgi import IdempotencyMiddleware
    from formwright_idempotency.stores import AsyncMemoryStore

    app = FastAPI()
    app.add_middleware(IdempotencyMiddleware, store=AsyncMemoryStore(), on_event=lambda event: None)

    @app.get("/health")
    async def health() -> str:
        return "ok"

    @app.post("/upload")
    async def upload(request: Request) -> dict[str, Any]:
        form = await request.form()
        file = form["file"]
        assert isinstance(file, UploadFile)
        chunks = []
        while chunk := await file.read(MIB):
            chunks.append(chunk)
        return _digest(chunks)

    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


def serve_flask(port: int) -> None:
    import logging

    from flask import Flask, request

    from formwright_idempotency.flask import Idempotency
    from formwright_idempotency.stores import MemoryStore

    app = Flask(__name__)
    Idempotency(app, store=MemoryStore(), on_event=lambda event: None)

    @app.get("/health")
    def health() -> str:
        return "ok"

    @app.post("/upload")
    def upload() -> dict[str, Any]:
        stream = request.files["file"].stream
        return _digest(iter(lambda: stream.read(MIB), b""))

    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    app.run(host="127.0.0.1", port=port, threaded=True)


# The driver.


def _kib(pid: int, field: str) -> int:
    for line in Path(f"/proc/{pid}/status").read_text().splitlines():
        if line.startswith(field + ":"):
            return int(line.split()[1])
    raise RuntimeError(f"no {field} in /proc/{pid}/status")


def _send(port: int, body: bytes, key: str | None) -> dict[str, Any]:
    headers = {
        "Content-Type": f"multipart/form-data; boundary={BOUNDARY}",
        "Content-Length": str(len(body)),
    }
    if key is not None:
        headers["Idempotency-Key"] = f'"{key}"'
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
    start = time.perf_counter()
    connection.request("POST", "/upload", body, headers)
    response = connection.getresponse()
    data = response.read()
    elapsed = time.perf_counter() - start
    connection.close()
    return {
        "ms": elapsed * 1000,
        "status": response.status,
        "replayed": response.getheader("Idempotent-Replayed") == "true",
        "json": json.loads(data) if response.status == 200 else None,
    }


def _wait(port: int) -> None:
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        try:
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=1)
            connection.request("GET", "/health")
            if connection.getresponse().status == 200:
                return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError(f"no server on port {port}")


def run_server(name: str, body: bytes, expected: dict[str, Any], keyed: bool) -> dict[str, Any]:
    """Start a new server, send the upload ``ROUNDS`` times, and read the peak RSS.

    Each mode has a new process, because the allocator keeps freed memory: the peak RSS of the
    process (``VmHWM``) over its RSS before the first upload is the memory of the uploads.
    """
    port = PORTS[name]
    server = subprocess.Popen([sys.executable, __file__, "serve", name, str(port)])
    try:
        _wait(port)
        rss = _kib(server.pid, "VmRSS")
        times: list[float] = []
        for round_ in range(ROUNDS + 2):
            result = _send(port, body, uuid.uuid4().hex if keyed else None)
            assert result["status"] == 200 and result["json"] == expected, result
            if round_ >= 2:
                times.append(result["ms"])
        peak = _kib(server.pid, "VmHWM")
        replayed = False
        if keyed:
            key = uuid.uuid4().hex
            _send(port, body, key)
            replayed = _send(port, body, key)["replayed"]
    finally:
        server.terminate()
        server.wait()
    return {"ms": statistics.median(times), "peak_mib": (peak - rss) / 1024, "replayed": replayed}


def measure(name: str, body: bytes, data: bytes) -> dict[str, Any]:
    expected = {"size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    plain = run_server(name, body, expected, keyed=False)
    keyed = run_server(name, body, expected, keyed=True)
    return {
        "framework": name,
        "ms_no_key": plain["ms"],
        "ms_key": keyed["ms"],
        "added_ms": keyed["ms"] - plain["ms"],
        "peak_mib_no_key": plain["peak_mib"],
        "peak_mib_key": keyed["peak_mib"],
        "added_peak_mib": keyed["peak_mib"] - plain["peak_mib"],
        "retry_is_a_replay": keyed["replayed"],
    }


def main() -> None:
    if len(sys.argv) > 1 and sys.argv[1] == "serve":
        name, port = sys.argv[2], int(sys.argv[3])
        if name.startswith("django"):
            serve_django(port, upload_limit=name == "django")
        elif name == "fastapi":
            serve_fastapi(port)
        else:
            serve_flask(port)
        return
    body, data = multipart(TOTAL)
    names = sys.argv[1:] or list(PORTS)
    print(f"One multipart POST of {len(body)} bytes. Time: the median of {ROUNDS} requests.")
    print("Peak: the peak RSS of the server over its RSS before the first upload.")
    print(
        f"{'framework':24} {'no key':>9} {'key':>9} {'added':>9}"
        f" {'peak no key':>12} {'peak key':>9} {'added':>9}  replay"
    )
    for name in names:
        r = measure(name, body, data)
        print(
            f"{name:24} {r['ms_no_key']:7.1f}ms {r['ms_key']:7.1f}ms {r['added_ms']:7.1f}ms"
            f" {r['peak_mib_no_key']:9.1f}MiB {r['peak_mib_key']:6.1f}MiB"
            f" {r['added_peak_mib']:6.1f}MiB  {'yes' if r['retry_is_a_replay'] else 'no'}"
        )


if __name__ == "__main__":
    main()
