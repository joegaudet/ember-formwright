"""The WSGI middleware, on Flask and on plain WSGI apps, and the Flask helper."""

from __future__ import annotations

import io
import threading
import time
from collections.abc import Callable, Iterable, Iterator
from typing import Any

import pytest
from flask import Flask, Response, jsonify, request

from formwright_idempotency import IdempotencyEvent, SavedResponse, store_key
from formwright_idempotency.flask import Idempotency, idempotent
from formwright_idempotency.stores import MemoryStore
from formwright_idempotency.wsgi import IdempotencyMiddleware

KEY = "8e03978e-40d5-43e8-bc93-6894a57f9324"
HEADERS = {"Idempotency-Key": f'"{KEY}"'}
DOCS = "https://joegaudet.com/ember-formwright/guide/going-further/idempotency.md"
ORDER = {"sku": "TBL-OAK-180", "qty": 1}


class App:
    """A Flask app with the middleware, and the calls of its routes."""

    def __init__(self, *, extension: bool = True, **options: Any) -> None:
        self.events: list[IdempotencyEvent] = []
        self.count = 0
        self.status = 201
        self.delay = 0.0
        options.setdefault("store", MemoryStore())
        options.setdefault("on_event", self.events.append)
        app = Flask(__name__)

        @app.post("/orders")
        def create() -> Response:
            self.count += 1
            order = request.get_json()
            if self.delay:
                time.sleep(self.delay)
            response = jsonify({"id": 40 + self.count, **order})
            response.status_code = self.status
            response.headers["Location"] = f"/orders/{40 + self.count}"
            response.headers["X-Request-Id"] = "r1"
            response.set_cookie("session", "abc")
            return response

        @app.post("/form")
        def form() -> Response:
            self.count += 1
            upload = request.files.get("file")
            return jsonify(
                {"form": request.form.to_dict(), "size": len(upload.read()) if upload else None}
            )

        @app.post("/raw")
        def raw() -> Response:
            self.count += 1
            return jsonify({"body": request.get_data(as_text=True)})

        @app.post("/fail")
        def fail() -> Response:
            self.count += 1
            raise RuntimeError("boom")

        @app.post("/stream")
        def stream() -> Response:
            self.count += 1
            return Response(iter([b"one,", b"two,", b"three"]), mimetype="text/plain")

        @app.post("/payments")
        @idempotent
        def payments() -> Response:
            self.count += 1
            return jsonify({"paid": True})

        if extension:
            Idempotency(app, **options)
        else:
            app.wsgi_app = IdempotencyMiddleware(app.wsgi_app, **options)
        self.app = app

    @property
    def types(self) -> list[str]:
        return [event.type for event in self.events]

    def client(self) -> Any:
        return self.app.test_client()


def test_a_retry_gets_the_saved_response() -> None:
    a = App()
    client = a.client()
    first = client.post("/orders", json=ORDER, headers=HEADERS)
    retry = client.post("/orders", json=ORDER, headers=HEADERS)
    assert first.status_code == 201
    assert "Idempotent-Replayed" not in first.headers
    assert retry.status_code == 201
    assert retry.headers["Idempotent-Replayed"] == "true"
    assert retry.data == first.data
    assert retry.headers["Location"] == "/orders/41"
    assert retry.headers["Content-Length"] == str(len(first.data))
    assert "Set-Cookie" not in retry.headers
    assert "X-Request-Id" not in retry.headers
    assert a.count == 1
    assert a.types == ["claimed", "saved", "replayed"]


def test_the_handler_gets_a_url_encoded_form() -> None:
    a = App()
    client = a.client()
    first = client.post("/form", data={"sku": "TBL-OAK-180", "qty": "1"}, headers=HEADERS)
    assert first.get_json() == {"form": {"sku": "TBL-OAK-180", "qty": "1"}, "size": None}
    retry = client.post("/form", data={"sku": "TBL-OAK-180", "qty": "1"}, headers=HEADERS)
    assert retry.headers["Idempotent-Replayed"] == "true"


def test_the_handler_gets_a_multipart_upload() -> None:
    a = App()
    client = a.client()

    def data() -> dict[str, Any]:
        return {"name": "n", "file": (io.BytesIO(b"x" * 100_000), "note.txt")}

    first = client.post("/form", data=data(), headers=HEADERS)
    assert first.get_json() == {"form": {"name": "n"}, "size": 100_000}
    retry = client.post("/form", data=data(), headers=HEADERS)
    assert retry.headers["Idempotent-Replayed"] == "true"
    assert a.count == 1


def test_a_key_with_another_body_gets_422() -> None:
    a = App()
    client = a.client()
    client.post("/orders", json=ORDER, headers=HEADERS)
    reused = client.post("/orders", json={**ORDER, "qty": 2}, headers=HEADERS)
    assert reused.status_code == 422
    assert reused.headers["Content-Type"] == "application/problem+json"
    assert reused.headers["Content-Language"] == "en"
    assert reused.get_json()["type"] == f"{DOCS}#key-reused"


def test_a_required_route_refuses_a_request_with_no_key() -> None:
    a = App(required=["/orders"])
    response = a.client().post("/orders", json=ORDER)
    assert response.status_code == 400
    assert response.status == "400 Bad Request"
    assert response.get_json()["type"] == f"{DOCS}#missing-key"
    assert a.count == 0


def test_idempotent_marks_a_flask_view_as_required() -> None:
    a = App()
    client = a.client()
    response = client.post("/payments", json=ORDER)
    assert response.status_code == 400
    assert response.get_json()["type"] == f"{DOCS}#missing-key"
    assert client.post("/orders", json=ORDER).status_code == 201
    assert client.post("/payments", json=ORDER, headers=HEADERS).status_code == 200
    assert client.post("/missing", json=ORDER).status_code == 404


def test_a_retry_during_the_first_request_gets_409() -> None:
    a = App()
    a.delay = 0.3
    results: list[Any] = []
    first = threading.Thread(
        target=lambda: results.append(a.client().post("/orders", json=ORDER, headers=HEADERS))
    )
    first.start()
    time.sleep(0.1)
    second = a.client().post("/orders", json=ORDER, headers=HEADERS)
    first.join()
    assert results[0].status_code == 201
    assert second.status_code == 409
    assert second.headers["Retry-After"] == "1"
    assert a.count == 1


def test_an_exception_in_a_flask_view_releases_the_key() -> None:
    a = App(save_server_errors=True)
    client = a.client()
    assert client.post("/fail", json=ORDER, headers=HEADERS).status_code == 500
    assert client.post("/fail", json=ORDER, headers=HEADERS).status_code == 500
    assert a.count == 2
    assert a.types == ["claimed", "released", "claimed", "released"]


def test_with_no_flask_helper_a_flask_500_releases_the_key() -> None:
    a = App(extension=False)
    client = a.client()
    client.post("/fail", json=ORDER, headers=HEADERS)
    client.post("/fail", json=ORDER, headers=HEADERS)
    assert a.count == 2


def test_a_500_response_is_saved_with_save_server_errors() -> None:
    a = App(save_server_errors=True)
    a.status = 500
    client = a.client()
    client.post("/orders", json=ORDER, headers=HEADERS)
    retry = client.post("/orders", json=ORDER, headers=HEADERS)
    assert retry.status_code == 500
    assert retry.headers["Idempotent-Replayed"] == "true"
    assert a.count == 1


def test_a_streamed_response_is_saved_whole() -> None:
    a = App()
    client = a.client()
    assert client.post("/stream", data=b"", headers=HEADERS).data == b"one,two,three"
    retry = client.post("/stream", data=b"", headers=HEADERS)
    assert retry.data == b"one,two,three"
    assert retry.headers["Idempotent-Replayed"] == "true"


def test_a_response_over_max_response_bytes_replays_an_empty_body() -> None:
    a = App(max_response_bytes=8)
    client = a.client()
    assert client.post("/stream", data=b"", headers=HEADERS).data == b"one,two,three"
    retry = client.post("/stream", data=b"", headers=HEADERS)
    assert retry.status_code == 200
    assert retry.data == b""
    assert retry.headers["Content-Type"] == "text/plain; charset=utf-8"


def test_a_body_over_max_body_bytes_has_no_protection() -> None:
    a = App(max_body_bytes=10)
    client = a.client()
    body = b'{"note":"a long body"}'
    assert client.post("/raw", data=body, headers=HEADERS).get_json() == {"body": body.decode()}
    client.post("/raw", data=body, headers=HEADERS)
    assert a.count == 2
    assert a.types == ["too-large", "too-large"]


def test_the_scope_hook_gets_the_environ() -> None:
    a = App(scope=lambda environ: environ.get("HTTP_X_USER"))
    client = a.client()
    client.post("/orders", json=ORDER, headers={**HEADERS, "X-User": "alice"})
    bob = client.post("/orders", json=ORDER, headers={**HEADERS, "X-User": "bob"})
    assert "Idempotent-Replayed" not in bob.headers
    assert a.events[0].store_key == store_key("user:alice", "POST", "/orders", KEY)


def test_with_no_hook_the_authorization_header_is_the_scope() -> None:
    a = App()
    client = a.client()
    client.post("/orders", json=ORDER, headers={**HEADERS, "Authorization": "Bearer a"})
    client.post("/orders", json=ORDER, headers={**HEADERS, "Authorization": "Bearer b"})
    replay = client.post("/orders", json=ORDER, headers={**HEADERS, "Authorization": "Bearer a"})
    assert replay.headers["Idempotent-Replayed"] == "true"
    assert a.count == 2


# Plain WSGI.

Environ = dict[str, Any]
StartResponse = Callable[..., Any]


def environ(
    body: bytes = b"{}",
    *,
    path: str = "/orders",
    query: str = "",
    headers: dict[str, str] | None = None,
    length: bool = True,
) -> Environ:
    env: Environ = {
        "REQUEST_METHOD": "POST",
        "SCRIPT_NAME": "",
        "PATH_INFO": path,
        "QUERY_STRING": query,
        "SERVER_NAME": "test",
        "SERVER_PORT": "80",
        "SERVER_PROTOCOL": "HTTP/1.1",
        "CONTENT_TYPE": "application/json",
        "wsgi.input": io.BytesIO(body),
        "wsgi.url_scheme": "http",
        "HTTP_IDEMPOTENCY_KEY": KEY,
    }
    if length:
        env["CONTENT_LENGTH"] = str(len(body))
    else:
        env["wsgi.input_terminated"] = True
    for name, value in (headers or {}).items():
        env[name] = value
    return env


def call(app: Any, env: Environ) -> tuple[str, list[tuple[str, str]], bytes]:
    started: dict[str, Any] = {}

    def start_response(status: str, headers: list[tuple[str, str]], exc_info: Any = None) -> Any:
        started["status"] = status
        started["headers"] = headers
        return lambda data: None

    result = app(env, start_response)
    try:
        body = b"".join(result)
    finally:
        close = getattr(result, "close", None)
        if close:
            close()
    return started["status"], started["headers"], body


class Recording(MemoryStore):
    def __init__(self, log: list[str]) -> None:
        super().__init__()
        self.log = log

    def complete(self, store_key: str, token: str, response: SavedResponse, ttl: float) -> None:
        self.log.append("complete")
        super().complete(store_key, token, response, ttl)

    def release(self, store_key: str, token: str) -> None:
        self.log.append("release")
        super().release(store_key, token)


def test_the_record_is_complete_before_the_last_chunk() -> None:
    log: list[str] = []

    def app(env: Environ, start_response: StartResponse) -> Iterator[bytes]:
        env["wsgi.input"].read()
        start_response("201 Created", [("Content-Type", "text/plain")])
        yield b"a"
        yield b"b"

    middleware = IdempotencyMiddleware(app, store=Recording(log), on_event=lambda e: None)
    result = middleware(environ(), lambda status, headers, exc_info=None: None)
    for chunk in result:
        log.append(chunk.decode())
    assert log == ["a", "complete", "b"]


def test_an_exception_of_a_wsgi_app_releases_the_key() -> None:
    log: list[str] = []

    def app(env: Environ, start_response: StartResponse) -> Iterable[bytes]:
        raise RuntimeError("boom")

    middleware = IdempotencyMiddleware(app, store=Recording(log), on_event=lambda e: None)
    with pytest.raises(RuntimeError):
        middleware(environ(), lambda status, headers, exc_info=None: None)
    assert log == ["release"]


def test_an_exception_during_the_body_releases_the_key() -> None:
    log: list[str] = []

    def app(env: Environ, start_response: StartResponse) -> Iterator[bytes]:
        start_response("201 Created", [])
        yield b"a"
        raise RuntimeError("boom")

    middleware = IdempotencyMiddleware(app, store=Recording(log), on_event=lambda e: None)
    with pytest.raises(RuntimeError):
        call(middleware, environ())
    assert log == ["release"]


def test_a_client_that_leaves_during_the_body_releases_the_key() -> None:
    log: list[str] = []
    closed: list[bool] = []

    class Body:
        def __iter__(self) -> Iterator[bytes]:
            yield b"a"
            yield b"b"
            yield b"c"

        def close(self) -> None:
            closed.append(True)

    def app(env: Environ, start_response: StartResponse) -> Body:
        start_response("201 Created", [])
        return Body()

    middleware = IdempotencyMiddleware(app, store=Recording(log), on_event=lambda e: None)
    result = middleware(environ(), lambda status, headers, exc_info=None: None)
    iterator = iter(result)
    next(iterator)
    result.close()
    assert log == ["release"]
    assert closed == [True]


def test_the_handler_gets_a_body_with_no_content_length() -> None:
    seen: list[bytes] = []

    def app(env: Environ, start_response: StartResponse) -> list[bytes]:
        seen.append(env["wsgi.input"].read())
        start_response("201 Created", [])
        return [b"ok"]

    middleware = IdempotencyMiddleware(app, store=MemoryStore(), on_event=lambda e: None)
    call(middleware, environ(b'{"qty":1}', length=False))
    assert seen == [b'{"qty":1}']


def test_a_long_body_with_no_content_length_reaches_the_handler_whole() -> None:
    seen: list[bytes] = []
    events: list[IdempotencyEvent] = []

    def app(env: Environ, start_response: StartResponse) -> list[bytes]:
        seen.append(env["wsgi.input"].readline())
        seen.append(env["wsgi.input"].read())
        start_response("201 Created", [])
        return [b"ok"]

    middleware = IdempotencyMiddleware(
        app, store=MemoryStore(), max_body_bytes=4, on_event=events.append
    )
    call(middleware, environ(b"line one\nline two", length=False))
    assert seen == [b"line one\n", b"line two"]
    assert [e.type for e in events] == ["too-large"]


def test_the_raw_uri_and_the_path_info_give_one_store_key() -> None:
    events: list[IdempotencyEvent] = []

    def app(env: Environ, start_response: StartResponse) -> list[bytes]:
        start_response("201 Created", [])
        return [b"ok"]

    middleware = IdempotencyMiddleware(app, store=MemoryStore(), on_event=events.append)
    call(middleware, environ(path="/caf\xc3\xa9", headers={"REQUEST_URI": "/caf%C3%A9?d=1"}))
    call(middleware, environ(path="/caf\xc3\xa9", query="d=1"))
    assert [e.type for e in events] == ["claimed", "saved", "replayed"]
    assert {e.path for e in events} == {"/caf%C3%A9"}


def test_a_sync_store_is_required() -> None:
    from formwright_idempotency.stores import AsyncMemoryStore

    store: Any = AsyncMemoryStore()
    with pytest.raises(TypeError, match="async"):
        IdempotencyMiddleware(lambda env, start: [], store=store)
