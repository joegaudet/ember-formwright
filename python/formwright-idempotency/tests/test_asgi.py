"""The ASGI middleware, on FastAPI and on plain ASGI apps."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.testclient import TestClient
from pydantic import BaseModel

from formwright_idempotency import IdempotencyEvent, SavedResponse, store_key
from formwright_idempotency.asgi import REPLAY_CHUNK, IdempotencyMiddleware
from formwright_idempotency.stores import AsyncMemoryStore

KEY = "8e03978e-40d5-43e8-bc93-6894a57f9324"
HEADERS = {"Idempotency-Key": f'"{KEY}"'}
DOCS = "https://joegaudet.com/ember-formwright/guide/going-further/idempotency.md"

Message = MutableMapping[str, Any]


class Order(BaseModel):
    sku: str
    qty: int


class App:
    """A FastAPI app with the middleware, and the calls of each route."""

    def __init__(self, **options: Any) -> None:
        self.events: list[IdempotencyEvent] = []
        self.count = 0
        self.status = 201
        self.delay = 0.0
        options.setdefault("store", AsyncMemoryStore())
        options.setdefault("on_event", self.events.append)
        app = FastAPI()

        @app.post("/orders")
        async def create(order: Order) -> JSONResponse:
            self.count += 1
            if self.delay:
                await asyncio.sleep(self.delay)
            response = JSONResponse(
                {"id": 40 + self.count, "sku": order.sku, "qty": order.qty},
                status_code=self.status,
                headers={"Location": f"/orders/{40 + self.count}", "X-Request-Id": "r1"},
            )
            response.set_cookie("session", "abc")
            return response

        @app.patch("/orders/{order_id}")
        async def update(order_id: int, request: Request) -> JSONResponse:
            self.count += 1
            return JSONResponse({"id": order_id, "body": (await request.body()).decode()})

        @app.post("/upload")
        async def upload(request: Request) -> JSONResponse:
            self.count += 1
            form = await request.form()
            upload = form["file"]
            assert not isinstance(upload, str)
            return JSONResponse({"name": form["name"], "size": len(await upload.read())})

        @app.post("/fail")
        async def fail() -> None:
            self.count += 1
            raise RuntimeError("boom")

        @app.post("/conflict")
        async def conflict() -> None:
            self.count += 1
            raise HTTPException(status_code=409, detail="The order is closed.")

        @app.post("/stream")
        async def stream() -> StreamingResponse:
            self.count += 1

            async def chunks() -> Any:
                for part in (b"one,", b"two,", b"three"):
                    yield part

            return StreamingResponse(chunks(), media_type="text/plain")

        @app.post("/empty")
        async def empty() -> Response:
            self.count += 1
            return Response(status_code=204)

        @app.post("/{path:path}")
        async def other(path: str, request: Request) -> JSONResponse:
            self.count += 1
            return JSONResponse({"path": path, "body": (await request.body()).decode()})

        app.add_middleware(IdempotencyMiddleware, **options)
        self.app = app

    @property
    def types(self) -> list[str]:
        return [event.type for event in self.events]

    def client(self) -> TestClient:
        return TestClient(self.app, raise_server_exceptions=False)


ORDER = {"sku": "TBL-OAK-180", "qty": 1}


def test_a_retry_gets_the_saved_response() -> None:
    a = App()
    client = a.client()
    first = client.post("/orders", json=ORDER, headers=HEADERS)
    retry = client.post("/orders", json=ORDER, headers=HEADERS)
    assert first.status_code == 201
    assert "idempotent-replayed" not in first.headers
    assert retry.status_code == 201
    assert retry.headers["idempotent-replayed"] == "true"
    assert retry.content == first.content
    assert retry.headers["location"] == "/orders/41"
    assert retry.headers["content-type"] == "application/json"
    assert retry.headers["content-length"] == str(len(first.content))
    assert "set-cookie" not in retry.headers
    assert "x-request-id" not in retry.headers
    assert a.count == 1
    assert a.types == ["claimed", "saved", "replayed"]


def test_the_handler_gets_the_body_after_the_middleware_read_it() -> None:
    a = App()
    response = a.client().patch("/orders/7", content=b'{"qty":3}', headers=HEADERS)
    assert response.json() == {"id": 7, "body": '{"qty":3}'}
    assert a.types == ["claimed", "saved"]


def test_a_multipart_upload_reaches_the_form_parser() -> None:
    a = App()
    client = a.client()
    files = {"file": ("note.txt", b"x" * 100_000, "text/plain")}
    first = client.post("/upload", data={"name": "n"}, files=files, headers=HEADERS)
    assert first.json() == {"name": "n", "size": 100_000}
    retry = client.post("/upload", data={"name": "n"}, files=files, headers=HEADERS)
    assert retry.headers["idempotent-replayed"] == "true"
    assert a.count == 1


def test_a_key_with_another_body_gets_422() -> None:
    a = App()
    client = a.client()
    client.post("/orders", json=ORDER, headers=HEADERS)
    reused = client.post("/orders", json={**ORDER, "qty": 2}, headers=HEADERS)
    assert reused.status_code == 422
    assert reused.headers["content-type"] == "application/problem+json"
    assert reused.headers["content-language"] == "en"
    assert reused.json()["type"] == f"{DOCS}#key-reused"
    assert a.count == 1


def test_a_required_route_refuses_a_request_with_no_key() -> None:
    a = App(required=["/orders"])
    response = a.client().post("/orders", json=ORDER)
    assert response.status_code == 400
    assert response.json()["type"] == f"{DOCS}#missing-key"
    assert response.headers["content-length"] == str(len(response.content))
    assert a.count == 0


def test_required_takes_a_function_for_a_path_with_a_parameter() -> None:
    # The function of the FastAPI part of the README.
    a = App(required=lambda path, method: path.startswith("/orders/"))
    client = a.client()
    refused = client.patch("/orders/7", content=b'{"qty":3}')
    assert refused.status_code == 400
    assert refused.json()["type"] == f"{DOCS}#missing-key"
    assert client.post("/orders", json=ORDER).status_code == 201
    assert a.count == 1


def test_an_http_exception_is_saved_as_its_response() -> None:
    a = App()
    client = a.client()
    first = client.post("/conflict", headers=HEADERS)
    retry = client.post("/conflict", headers=HEADERS)
    assert first.status_code == 409
    assert retry.status_code == 409
    assert retry.content == first.content
    assert retry.headers["idempotent-replayed"] == "true"
    assert a.count == 1


def test_a_key_out_of_the_format_gets_400() -> None:
    a = App()
    response = a.client().post("/orders", json=ORDER, headers={"Idempotency-Key": '"abc"'})
    assert response.status_code == 400
    assert response.json()["type"] == f"{DOCS}#invalid-key"


def test_two_header_lines_are_one_value_that_is_not_valid() -> None:
    a = App()
    headers = [("idempotency-key", f'"{KEY}"'), ("idempotency-key", f'"{KEY}"')]
    response = a.client().post("/orders", json=ORDER, headers=headers)
    assert response.status_code == 400


def test_a_retry_during_the_first_request_gets_409() -> None:
    a = App()
    a.delay = 0.3

    async def run() -> tuple[httpx.Response, httpx.Response]:
        transport = httpx.ASGITransport(app=a.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            first = asyncio.create_task(client.post("/orders", json=ORDER, headers=HEADERS))
            await asyncio.sleep(0.1)
            second = await client.post("/orders", json=ORDER, headers=HEADERS)
            return await first, second

    first, second = asyncio.run(run())
    assert first.status_code == 201
    assert second.status_code == 409
    assert second.headers["retry-after"] == "1"
    assert second.json()["type"] == f"{DOCS}#in-progress"
    assert a.count == 1


def test_an_exception_releases_the_key() -> None:
    a = App()
    client = a.client()
    assert client.post("/fail", json=ORDER, headers=HEADERS).status_code == 500
    assert client.post("/fail", json=ORDER, headers=HEADERS).status_code == 500
    assert a.count == 2
    assert a.types == ["claimed", "released", "claimed", "released"]


def test_save_server_errors_does_not_save_an_exception() -> None:
    a = App(save_server_errors=True)
    client = a.client()
    client.post("/fail", json=ORDER, headers=HEADERS)
    client.post("/fail", json=ORDER, headers=HEADERS)
    assert a.count == 2


def test_a_500_response_releases_the_key() -> None:
    a = App()
    a.status = 500
    client = a.client()
    client.post("/orders", json=ORDER, headers=HEADERS)
    a.status = 201
    retry = client.post("/orders", json=ORDER, headers=HEADERS)
    assert retry.status_code == 201
    assert "idempotent-replayed" not in retry.headers
    assert a.count == 2


def test_a_streamed_response_is_saved_whole() -> None:
    a = App()
    client = a.client()
    first = client.post("/stream", content=b"", headers=HEADERS)
    retry = client.post("/stream", content=b"", headers=HEADERS)
    assert first.content == b"one,two,three"
    assert retry.content == b"one,two,three"
    assert retry.headers["idempotent-replayed"] == "true"
    assert a.count == 1


def test_a_streamed_response_over_max_response_bytes_replays_an_empty_body() -> None:
    a = App(max_response_bytes=8)
    client = a.client()
    assert client.post("/stream", content=b"", headers=HEADERS).content == b"one,two,three"
    retry = client.post("/stream", content=b"", headers=HEADERS)
    assert retry.status_code == 200
    assert retry.content == b""
    assert retry.headers["content-type"] == "text/plain; charset=utf-8"


def test_a_204_is_replayed_with_no_body() -> None:
    a = App()
    client = a.client()
    client.post("/empty", content=b"", headers=HEADERS)
    retry = client.post("/empty", content=b"", headers=HEADERS)
    assert retry.status_code == 204
    assert retry.content == b""
    assert "content-length" not in retry.headers


def test_a_body_over_max_body_bytes_has_no_protection() -> None:
    a = App(max_body_bytes=10)
    client = a.client()
    body = b'{"note":"a long body"}'
    assert client.post("/x", content=body, headers=HEADERS).json()["body"] == body.decode()
    client.post("/x", content=body, headers=HEADERS)
    assert a.count == 2
    assert a.types == ["too-large", "too-large"]


def test_a_streamed_request_body_over_max_body_bytes_reaches_the_handler_whole() -> None:
    a = App(max_body_bytes=10)

    def chunks() -> Any:
        yield b'{"note":'
        yield b'"a long'
        yield b' body"}'

    response = a.client().post("/x", content=chunks(), headers=HEADERS)
    assert response.json()["body"] == '{"note":"a long body"}'
    assert a.types == ["too-large"]


def test_the_scope_hook_gets_the_asgi_scope() -> None:
    seen: list[str] = []

    def user(scope: MutableMapping[str, Any]) -> str | None:
        seen.append(scope["type"])
        return dict(scope["headers"]).get(b"x-user", b"").decode() or None

    a = App(scope=user)
    client = a.client()
    client.post("/orders", json=ORDER, headers={**HEADERS, "X-User": "alice"})
    bob = client.post("/orders", json=ORDER, headers={**HEADERS, "X-User": "bob"})
    assert "idempotent-replayed" not in bob.headers
    assert a.count == 2
    assert seen == ["http", "http"]
    assert a.events[0].store_key == store_key("user:alice", "POST", "/orders", KEY)


def test_an_async_scope_hook() -> None:
    async def user(scope: MutableMapping[str, Any]) -> str:
        return "42"

    a = App(scope=user)
    a.client().post("/orders", json=ORDER, headers=HEADERS)
    assert a.events[0].store_key == store_key("user:42", "POST", "/orders", KEY)


def test_with_no_hook_the_authorization_header_is_the_scope() -> None:
    a = App()
    client = a.client()
    client.post("/orders", json=ORDER, headers={**HEADERS, "Authorization": "Bearer a"})
    client.post("/orders", json=ORDER, headers={**HEADERS, "Authorization": "Bearer b"})
    replay = client.post("/orders", json=ORDER, headers={**HEADERS, "Authorization": "Bearer a"})
    assert replay.headers["idempotent-replayed"] == "true"
    assert a.count == 2


def test_the_path_is_the_raw_path() -> None:
    a = App()
    a.client().post("/caf%C3%A9?draft=1", content=b"{}", headers=HEADERS)
    assert a.events[0].path == "/caf%C3%A9"
    assert a.events[0].store_key == store_key("anonymous", "POST", "/caf%C3%A9", KEY)


def test_an_async_store_is_required() -> None:
    from formwright_idempotency.stores import MemoryStore

    async def app(scope: Any, receive: Any, send: Any) -> None:
        return None

    store: Any = MemoryStore()
    with pytest.raises(TypeError, match="AsyncMemoryStore"):
        IdempotencyMiddleware(app, store=store)


# Plain ASGI: the order of the messages and of the store calls.

Scope = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]


class RecordingStore(AsyncMemoryStore):
    def __init__(self, log: list[str]) -> None:
        super().__init__()
        self.log = log

    async def complete(
        self, store_key: str, token: str, response: SavedResponse, ttl: float
    ) -> None:
        self.log.append("complete")
        await super().complete(store_key, token, response, ttl)

    async def release(self, store_key: str, token: str) -> None:
        self.log.append("release")
        await super().release(store_key, token)


def http_scope(path: str = "/orders", headers: list[tuple[bytes, bytes]] | None = None) -> Scope:
    return {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": headers
        if headers is not None
        else [(b"idempotency-key", KEY.encode()), (b"content-type", b"application/json")],
        "server": ("test", 80),
        "client": ("test", 1),
    }


def run_asgi(
    app: Callable[[Scope, Receive, Send], Awaitable[None]],
    scope: Scope,
    body_messages: list[Message],
) -> list[Message]:
    sent: list[Message] = []

    async def run() -> None:
        incoming = list(body_messages)

        async def receive() -> Message:
            if incoming:
                return incoming.pop(0)
            await asyncio.sleep(3600)
            return {"type": "http.disconnect"}

        async def send(message: Message) -> None:
            sent.append(message)

        await app(scope, receive, send)

    asyncio.run(run())
    return sent


def test_the_record_is_complete_before_the_last_body_message() -> None:
    log: list[str] = []

    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        await receive()
        await send({"type": "http.response.start", "status": 201, "headers": []})
        await send({"type": "http.response.body", "body": b"a", "more_body": True})
        await send({"type": "http.response.body", "body": b"b", "more_body": True})
        await send({"type": "http.response.body", "body": b"", "more_body": False})

    middleware = IdempotencyMiddleware(app, store=RecordingStore(log), on_event=lambda e: None)

    async def recording(scope: Scope, receive: Receive, send: Send) -> None:
        async def logged(message: Message) -> None:
            log.append(f"{message['type']}:{message.get('body', b'')!r}")
            await send(message)

        await middleware(scope, receive, logged)

    run_asgi(recording, http_scope(), [{"type": "http.request", "body": b"{}"}])
    assert log == [
        "http.response.start:b''",
        "http.response.body:b'a'",
        "complete",
        "http.response.body:b'b'",
        "http.response.body:b''",
    ]


def test_an_app_that_ends_with_no_response_releases_the_key() -> None:
    log: list[str] = []

    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        await receive()

    middleware = IdempotencyMiddleware(app, store=RecordingStore(log), on_event=lambda e: None)
    run_asgi(middleware, http_scope(), [{"type": "http.request", "body": b"{}"}])
    assert log == ["release"]


def test_a_client_that_leaves_during_the_body_gets_no_record() -> None:
    log: list[str] = []
    received: list[Message] = []

    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        received.append(await receive())
        received.append(await receive())

    events: list[IdempotencyEvent] = []
    middleware = IdempotencyMiddleware(app, store=RecordingStore(log), on_event=events.append)
    run_asgi(
        middleware,
        http_scope(),
        [{"type": "http.request", "body": b"{", "more_body": True}, {"type": "http.disconnect"}],
    )
    assert events == []
    assert log == []
    assert received == [
        {"type": "http.request", "body": b"{", "more_body": True},
        {"type": "http.disconnect"},
    ]


def test_a_lifespan_scope_passes_through() -> None:
    calls: list[str] = []

    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        calls.append(scope["type"])

    middleware = IdempotencyMiddleware(app, store=AsyncMemoryStore())
    run_asgi(middleware, {"type": "lifespan"}, [])
    assert calls == ["lifespan"]


def test_a_get_passes_with_the_original_receive() -> None:
    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        message = await receive()
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": message["body"]})

    middleware = IdempotencyMiddleware(app, store=AsyncMemoryStore())
    scope = {**http_scope(), "method": "GET"}
    sent = run_asgi(middleware, scope, [{"type": "http.request", "body": b"hello"}])
    assert sent[1]["body"] == b"hello"


def test_a_replay_keeps_repeated_headers() -> None:
    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        await receive()
        headers = [(b"link", b"</a>; rel=a"), (b"link", b"</b>; rel=b")]
        await send({"type": "http.response.start", "status": 201, "headers": headers})
        await send({"type": "http.response.body", "body": b"{}"})

    store = AsyncMemoryStore()
    middleware = IdempotencyMiddleware(app, store=store, on_event=lambda e: None)
    body = [{"type": "http.request", "body": b"{}"}]
    run_asgi(middleware, http_scope(), body)
    replay = run_asgi(middleware, http_scope(), body)
    assert replay[0]["headers"] == [
        (b"link", b"</a>; rel=a"),
        (b"link", b"</b>; rel=b"),
        (b"idempotent-replayed", b"true"),
        (b"content-length", b"2"),
    ]
    assert json.loads(replay[1]["body"]) == {}


def reading_app(received: list[Message]) -> Callable[[Scope, Receive, Send], Awaitable[None]]:
    """An app that reads each body message, then answers 200."""

    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        while True:
            message = await receive()
            received.append(message)
            if not message.get("more_body", False):
                break
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    return app


def body_messages(body: bytes, size: int) -> list[Message]:
    return [
        {"type": "http.request", "body": body[i : i + size], "more_body": i + size < len(body)}
        for i in range(0, len(body), size)
    ]


def test_a_large_body_reaches_the_app_in_slices() -> None:
    received: list[Message] = []
    events: list[IdempotencyEvent] = []
    middleware = IdempotencyMiddleware(
        reading_app(received), store=AsyncMemoryStore(), on_event=events.append
    )
    body = bytes(range(256)) * 1024
    run_asgi(middleware, http_scope(), body_messages(body, 10_000))
    assert b"".join(message["body"] for message in received) == body
    assert [message["more_body"] for message in received] == [True, True, True, False]
    assert all(len(message["body"]) <= REPLAY_CHUNK for message in received)
    assert [event.type for event in events] == ["claimed", "saved"]


def test_an_empty_body_reaches_the_app_as_one_message() -> None:
    received: list[Message] = []
    middleware = IdempotencyMiddleware(
        reading_app(received), store=AsyncMemoryStore(), on_event=lambda e: None
    )
    run_asgi(middleware, http_scope(), [{"type": "http.request", "body": b""}])
    assert received == [{"type": "http.request", "body": b"", "more_body": False}]


def test_the_rest_of_a_body_over_max_body_bytes_follows_the_part_that_was_read() -> None:
    received: list[Message] = []
    events: list[IdempotencyEvent] = []
    middleware = IdempotencyMiddleware(
        reading_app(received),
        store=AsyncMemoryStore(),
        on_event=events.append,
        max_body_bytes=100_000,
    )
    body = bytes(range(256)) * 1024
    run_asgi(middleware, http_scope(), body_messages(body, 10_000))
    assert b"".join(message["body"] for message in received) == body
    assert received[-1]["more_body"] is False
    assert [event.type for event in events] == ["too-large"]
