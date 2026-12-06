"""The Django middleware: settings, the default scope, the body limit, exceptions and streams."""

from __future__ import annotations

import asyncio
import hashlib
import threading
import time
from collections.abc import Callable, Iterator
from types import SimpleNamespace
from typing import Any

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.core.files.uploadedfile import SimpleUploadedFile
from django.http import HttpRequest, HttpResponse
from django.test import AsyncClient, Client, override_settings

from formwright_idempotency import IdempotencyEvent, SavedResponse, store_key
from formwright_idempotency.django import IdempotencyMiddleware, user_scope
from formwright_idempotency.stores import AsyncMemoryStore, MemoryStore

from . import django_urls

KEY = "8e03978e-40d5-43e8-bc93-6894a57f9324"
HEADERS = {"Idempotency-Key": f'"{KEY}"'}
ORDER = {"sku": "TBL-OAK-180", "qty": 1}
MIDDLEWARE = "formwright_idempotency.django.IdempotencyMiddleware"


class Site:
    """The settings of one test: the middleware list and FORMWRIGHT_IDEMPOTENCY."""

    def __init__(self, middleware: list[str], extra: dict[str, Any], options: dict[str, Any]):
        self.events: list[IdempotencyEvent] = []
        options.setdefault("STORE", MemoryStore())
        options.setdefault("ON_EVENT", self.events.append)
        self.store = options["STORE"]
        self.override = override_settings(
            MIDDLEWARE=middleware, FORMWRIGHT_IDEMPOTENCY=options, **extra
        )

    @property
    def types(self) -> list[str]:
        return [event.type for event in self.events]

    def client(self) -> Client:
        return Client(raise_request_exception=False)

    def post(self, path: str, data: Any = None, **extra: Any) -> Any:
        extra.setdefault("headers", HEADERS)
        if not isinstance(data, dict):
            extra.setdefault("content_type", "text/plain")
        elif not any(isinstance(value, SimpleUploadedFile) for value in data.values()):
            extra.setdefault("content_type", "application/json")
        return self.client().post(path, data if data is not None else b"", **extra)


@pytest.fixture(autouse=True)
def _state() -> Iterator[None]:
    django_urls.STATE.update(count=0, status=201, delay=0.0)
    yield


@pytest.fixture
def make_site() -> Iterator[Callable[..., Site]]:
    sites: list[Site] = []

    def make(
        *,
        middleware: list[str] | None = None,
        settings: dict[str, Any] | None = None,
        **options: Any,
    ) -> Site:
        site = Site(middleware or [MIDDLEWARE], settings or {}, options)
        site.override.enable()
        sites.append(site)
        return site

    yield make
    for site in reversed(sites):
        site.override.disable()


def count() -> int:
    return int(django_urls.STATE["count"])


def test_a_retry_gets_the_saved_response(make_site: Callable[..., Site]) -> None:
    site = make_site()
    first = site.post("/orders", ORDER)
    retry = site.post("/orders", ORDER)
    assert first.status_code == 201
    assert "Idempotent-Replayed" not in first.headers
    assert retry.status_code == 201
    assert retry.headers["Idempotent-Replayed"] == "true"
    assert retry.content == first.content
    assert retry.headers["Location"] == "/orders/41"
    assert retry.headers["Content-Type"] == "application/json"
    assert retry.headers["Content-Length"] == str(len(first.content))
    assert "Set-Cookie" not in retry.headers
    assert not retry.cookies
    assert "X-Request-Id" not in retry.headers
    assert count() == 1
    assert site.types == ["claimed", "saved", "replayed"]


def test_the_handler_gets_a_url_encoded_form(make_site: Callable[..., Site]) -> None:
    site = make_site()
    data = "sku=TBL-OAK-180&qty=1"
    form = "application/x-www-form-urlencoded"
    first = site.post("/form", data, content_type=form)
    assert first.json() == {"form": {"sku": "TBL-OAK-180", "qty": "1"}, "size": None}
    retry = site.post("/form", data, content_type=form)
    assert retry.headers["Idempotent-Replayed"] == "true"


def test_the_handler_gets_a_multipart_upload(make_site: Callable[..., Site]) -> None:
    site = make_site()
    upload = SimpleUploadedFile("plan.txt", b"x" * 5000)
    first = site.post("/form", {"sku": "TBL-OAK-180", "file": upload})
    assert first.json() == {"form": {"sku": "TBL-OAK-180"}, "size": 5000}
    assert site.types == ["claimed", "saved"]


def test_a_parsed_multipart_request_does_not_keep_the_body(
    make_site: Callable[..., Site],
) -> None:
    # Django keeps a request with a parsed multipart body in a reference cycle with its upload
    # handlers. A copy of the body on the request would stay until the garbage collector runs.
    site = make_site()
    upload = SimpleUploadedFile("plan.txt", b"x" * 5000)
    response = site.post("/form", {"sku": "TBL-OAK-180", "file": upload})
    assert "_body" not in vars(response.wsgi_request)
    assert response.wsgi_request.read() == b""
    assert response.wsgi_request.FILES["file"].size == 5000


def test_a_json_request_keeps_the_body(make_site: Callable[..., Site]) -> None:
    site = make_site()
    response = site.post("/raw", '{"note":"a"}', content_type="application/json")
    assert response.wsgi_request.body == b'{"note":"a"}'


def test_a_key_with_another_body_gets_422(make_site: Callable[..., Site]) -> None:
    site = make_site()
    site.post("/orders", ORDER)
    reused = site.post("/orders", {**ORDER, "qty": 2})
    assert reused.status_code == 422
    assert reused.headers["Content-Type"] == "application/problem+json"
    assert reused.headers["Content-Language"] == "en"
    assert reused.json()["title"]
    assert count() == 1


def test_an_invalid_key_gets_400(make_site: Callable[..., Site]) -> None:
    site = make_site()
    response = site.post("/orders", ORDER, headers={"Idempotency-Key": "short"})
    assert response.status_code == 400
    assert response.headers["Content-Type"] == "application/problem+json"
    assert count() == 0


def test_a_get_and_a_post_with_no_key_pass(make_site: Callable[..., Site]) -> None:
    site = make_site()
    assert site.client().get("/anything").status_code == 200
    assert site.post("/orders", ORDER, headers={}).status_code == 201
    assert site.post("/orders", ORDER, headers={}).status_code == 201
    assert count() == 3
    assert site.events == []


def test_a_required_path_refuses_a_request_with_no_key(make_site: Callable[..., Site]) -> None:
    site = make_site(REQUIRED=["/orders"])
    response = site.post("/orders", ORDER, headers={})
    assert response.status_code == 400
    assert response.headers["Content-Type"] == "application/problem+json"
    assert site.post("/form", "a=1", headers={}, content_type="text/plain").status_code == 200
    assert count() == 1


def test_idempotent_marks_a_django_view_as_required(make_site: Callable[..., Site]) -> None:
    site = make_site()
    assert site.post("/payments", ORDER, headers={}).status_code == 400
    assert site.post("/payments-view", ORDER, headers={}).status_code == 400
    assert site.post("/payments", ORDER).status_code == 200
    assert site.post("/missing/route", ORDER, headers={}).status_code == 200
    assert count() == 2


def test_a_retry_during_the_first_request_gets_409(make_site: Callable[..., Site]) -> None:
    site = make_site()
    django_urls.STATE["delay"] = 0.3
    results: list[Any] = []
    first = threading.Thread(target=lambda: results.append(site.post("/orders", ORDER)))
    first.start()
    time.sleep(0.1)
    second = site.post("/orders", ORDER)
    first.join()
    assert results[0].status_code == 201
    assert second.status_code == 409
    assert second.headers["Retry-After"] == "1"
    assert count() == 1


def test_an_exception_in_a_view_releases_the_key(make_site: Callable[..., Site]) -> None:
    site = make_site(SAVE_SERVER_ERRORS=True)
    assert site.post("/fail", ORDER).status_code == 500
    assert site.post("/fail", ORDER).status_code == 500
    assert count() == 2
    assert site.types == ["claimed", "released", "claimed", "released"]


def test_an_exception_that_django_raises_releases_the_key(make_site: Callable[..., Site]) -> None:
    site = make_site(settings={"DEBUG_PROPAGATE_EXCEPTIONS": True})
    with pytest.raises(RuntimeError):
        Client().post("/fail", ORDER, content_type="application/json", headers=HEADERS)
    assert site.types == ["claimed", "released"]


def test_a_500_response_is_released(make_site: Callable[..., Site]) -> None:
    site = make_site()
    django_urls.STATE["status"] = 500
    site.post("/orders", ORDER)
    assert site.post("/orders", ORDER).status_code == 500
    assert count() == 2


def test_a_500_response_is_saved_with_save_server_errors(make_site: Callable[..., Site]) -> None:
    site = make_site(SAVE_SERVER_ERRORS=True)
    django_urls.STATE["status"] = 500
    site.post("/orders", ORDER)
    retry = site.post("/orders", ORDER)
    assert retry.status_code == 500
    assert retry.headers["Idempotent-Replayed"] == "true"
    assert count() == 1


def test_a_streamed_response_is_saved_whole(make_site: Callable[..., Site]) -> None:
    site = make_site()
    first = site.post("/stream")
    assert b"".join(first.streaming_content) == b"one,two,three"
    retry = site.post("/stream")
    assert retry.content == b"one,two,three"
    assert retry.headers["Content-Type"] == "text/plain"
    assert retry.headers["Idempotent-Replayed"] == "true"
    assert count() == 1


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


def test_the_record_is_complete_before_the_last_chunk(make_site: Callable[..., Site]) -> None:
    log: list[str] = []
    site = make_site(STORE=Recording(log))
    for chunk in site.post("/stream").streaming_content:
        log.append(bytes(chunk).decode())
    assert log == ["one,", "two,", "complete", "three"]


def test_a_stream_that_the_server_closes_first_releases_the_key(
    make_site: Callable[..., Site],
) -> None:
    log: list[str] = []
    site = make_site(STORE=Recording(log))
    site.post("/stream").close()
    assert log == ["release"]
    assert site.post("/stream").headers.get("Idempotent-Replayed") is None
    assert count() == 2


def test_a_stream_that_stops_in_the_middle_releases_the_key(
    make_site: Callable[..., Site],
) -> None:
    log: list[str] = []
    site = make_site(STORE=Recording(log))
    response = site.post("/stream")
    chunks = iter(response.streaming_content)
    next(chunks)
    response.close()
    assert log == ["release"]


async def _read(response: Any) -> bytes:
    return b"".join([bytes(chunk) async for chunk in response.streaming_content])


def test_an_async_streamed_response_is_saved_whole(make_site: Callable[..., Site]) -> None:
    site = make_site()
    first = site.post("/async-stream")
    assert asyncio.run(_read(first)) == b"one,two,three"
    retry = site.post("/async-stream")
    assert retry.content == b"one,two,three"
    assert retry.headers["Idempotent-Replayed"] == "true"
    assert site.types == ["claimed", "saved", "replayed"]


def test_a_204_replay_has_no_body(make_site: Callable[..., Site]) -> None:
    site = make_site()
    first = site.post("/empty")
    retry = site.post("/empty")
    assert retry.status_code == 204
    assert retry.content == b""
    assert "Content-Length" not in retry.headers
    assert retry.headers["Content-Type"] == first.headers["Content-Type"]
    assert retry.headers["Idempotent-Replayed"] == "true"


def test_the_middleware_runs_under_asgi(make_site: Callable[..., Site]) -> None:
    make_site()

    async def run() -> tuple[Any, Any]:
        client = AsyncClient()
        first = await client.post(
            "/orders", ORDER, content_type="application/json", headers=HEADERS
        )
        retry = await client.post(
            "/orders", ORDER, content_type="application/json", headers=HEADERS
        )
        return first, retry

    first, retry = asyncio.run(run())
    assert first.status_code == 201
    assert retry.headers["Idempotent-Replayed"] == "true"
    assert retry.content == first.content
    assert count() == 1


def test_the_path_is_the_raw_path(make_site: Callable[..., Site]) -> None:
    site = make_site()
    site.post("/caf%C3%A9", "x", content_type="text/plain")
    assert site.events[0].path == "/caf%C3%A9"
    assert site.events[0].store_key == store_key("anonymous", "POST", "/caf%C3%A9", KEY)


class SignedIn:
    """A middleware that signs in the user 7."""

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponse]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        signed_in: Any = request
        signed_in.user = SimpleNamespace(is_authenticated=True, pk=7)
        return self.get_response(request)


def test_the_default_scope_is_the_signed_in_user(make_site: Callable[..., Site]) -> None:
    site = make_site(middleware=["tests.test_django.SignedIn", MIDDLEWARE])
    site.post("/orders", ORDER)
    assert site.events[0].store_key == store_key("user:7", "POST", "/orders", KEY)


def test_with_no_user_the_authorization_header_is_the_scope(
    make_site: Callable[..., Site],
) -> None:
    site = make_site()
    site.post("/orders", ORDER, headers={**HEADERS, "Authorization": "Bearer t"})
    scope = "authorization:" + hashlib.sha256(b"Bearer t").hexdigest()
    assert site.events[0].store_key == store_key(scope, "POST", "/orders", KEY)


def x_user(request: HttpRequest) -> str | None:
    return request.headers.get("X-User")


def test_the_scope_setting_takes_a_dotted_path(make_site: Callable[..., Site]) -> None:
    site = make_site(SCOPE="tests.test_django.x_user")
    site.post("/orders", ORDER, headers={**HEADERS, "X-User": "alice"})
    assert site.events[0].store_key == store_key("user:alice", "POST", "/orders", KEY)


def test_user_scope_reads_the_user_of_the_request() -> None:
    request: Any = HttpRequest()
    assert user_scope(request) is None
    request.user = SimpleNamespace(is_authenticated=False, pk=None)
    assert user_scope(request) is None
    request.user = SimpleNamespace(is_authenticated=True, pk=12)
    assert user_scope(request) == "12"


def test_a_body_over_the_django_upload_limit_has_no_protection(
    make_site: Callable[..., Site],
) -> None:
    site = make_site(settings={"DATA_UPLOAD_MAX_MEMORY_SIZE": 1000})
    data = {"sku": "TBL-OAK-180", "file": SimpleUploadedFile("plan.txt", b"x" * 5000)}
    first = site.post("/form", data)
    assert first.json() == {"form": {"sku": "TBL-OAK-180"}, "size": 5000}
    data = {"sku": "TBL-OAK-180", "file": SimpleUploadedFile("plan.txt", b"x" * 5000)}
    site.post("/form", data)
    assert count() == 2
    assert site.types == ["too-large", "too-large"]


def test_with_no_django_upload_limit_a_large_body_is_protected(
    make_site: Callable[..., Site],
) -> None:
    site = make_site(settings={"DATA_UPLOAD_MAX_MEMORY_SIZE": None}, MAX_BODY_BYTES=20000)
    for _ in range(2):
        data = {"sku": "TBL-OAK-180", "file": SimpleUploadedFile("plan.txt", b"x" * 15000)}
        site.post("/form", data)
    assert count() == 1
    assert site.types == ["claimed", "saved", "replayed"]


def test_max_body_bytes_applies_under_the_django_limit(make_site: Callable[..., Site]) -> None:
    site = make_site(MAX_BODY_BYTES=10)
    site.post("/raw", '{"note":"a long body"}', content_type="application/json")
    assert site.types == ["too-large"]


def read_post(get_response: Callable[[HttpRequest], HttpResponse]) -> Callable[..., HttpResponse]:
    def middleware(request: HttpRequest) -> HttpResponse:
        request.POST.dict()
        return get_response(request)

    return middleware


def test_a_middleware_that_reads_the_form_first_is_a_configuration_error(
    make_site: Callable[..., Site],
) -> None:
    make_site(middleware=["tests.test_django.read_post", MIDDLEWARE])
    data = {"sku": "TBL-OAK-180", "file": SimpleUploadedFile("plan.txt", b"x")}
    with pytest.raises(ImproperlyConfigured, match="above"):
        Client().post("/form", data, headers=HEADERS)


def test_the_store_setting_takes_a_dotted_path_and_options(
    make_site: Callable[..., Site],
) -> None:
    make_site(
        STORE="formwright_idempotency.stores.MemoryStore",
        STORE_OPTIONS={"now": time.monotonic},
    )
    middleware = IdempotencyMiddleware(lambda request: HttpResponse())
    assert isinstance(middleware.engine.store, MemoryStore)


def test_the_settings_take_lower_case_names(make_site: Callable[..., Site]) -> None:
    make_site(methods=["PUT"], ttl=5)
    middleware = IdempotencyMiddleware(lambda request: HttpResponse())
    assert middleware.engine.methods == frozenset({"PUT"})
    assert middleware.engine.ttl == 5


def test_the_store_setting_is_required() -> None:
    with (
        override_settings(FORMWRIGHT_IDEMPOTENCY={}),
        pytest.raises(ImproperlyConfigured, match="STORE"),
    ):
        IdempotencyMiddleware(lambda request: HttpResponse())


def test_an_unknown_setting_is_an_error(make_site: Callable[..., Site]) -> None:
    make_site(TTL_SECONDS=5)
    with pytest.raises(ImproperlyConfigured, match="TTL_SECONDS"):
        IdempotencyMiddleware(lambda request: HttpResponse())


def test_an_async_store_is_an_error(make_site: Callable[..., Site]) -> None:
    make_site(STORE=AsyncMemoryStore())
    with pytest.raises(TypeError, match="blocking store"):
        IdempotencyMiddleware(lambda request: HttpResponse())


def test_the_django_store_works_in_the_middleware(
    make_site: Callable[..., Site], django_databases: list[str]
) -> None:
    from formwright_idempotency.django.models import IdempotencyRecord

    site = make_site(STORE="formwright_idempotency.stores.DjangoStore")
    site.post("/orders", ORDER)
    retry = site.post("/orders", ORDER)
    assert retry.headers["Idempotent-Replayed"] == "true"
    assert count() == 1
    IdempotencyRecord.objects.all().delete()
