"""The views of the Django middleware tests."""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from typing import Any

from django.http import HttpRequest, HttpResponse, JsonResponse, StreamingHttpResponse
from django.urls import path
from django.views import View

from formwright_idempotency.django import idempotent

STATE: dict[str, Any] = {"count": 0, "status": 201, "delay": 0.0}


def orders(request: HttpRequest) -> HttpResponse:
    STATE["count"] += 1
    order = json.loads(request.body)
    if STATE["delay"]:
        time.sleep(STATE["delay"])
    response = JsonResponse({"id": 40 + STATE["count"], **order}, status=STATE["status"])
    response["Location"] = f"/orders/{40 + STATE['count']}"
    response["X-Request-Id"] = "r1"
    response.set_cookie("session", "abc")
    return response


def form(request: HttpRequest) -> HttpResponse:
    STATE["count"] += 1
    upload = request.FILES.get("file")
    return JsonResponse(
        {"form": request.POST.dict(), "size": len(upload.read()) if upload else None}
    )


def raw(request: HttpRequest, rest: str = "") -> HttpResponse:
    STATE["count"] += 1
    return JsonResponse({"body": request.body.decode(), "path": request.path})


def fail(request: HttpRequest) -> HttpResponse:
    STATE["count"] += 1
    raise RuntimeError("boom")


def stream(request: HttpRequest) -> HttpResponse:
    STATE["count"] += 1

    def chunks() -> Iterator[bytes]:
        yield from (b"one,", b"two,", b"three")

    return StreamingHttpResponse(chunks(), content_type="text/plain")


def async_stream(request: HttpRequest) -> HttpResponse:
    STATE["count"] += 1

    async def chunks() -> Any:
        for chunk in (b"one,", b"two,", b"three"):
            yield chunk

    return StreamingHttpResponse(chunks(), content_type="text/plain")


def empty(request: HttpRequest) -> HttpResponse:
    STATE["count"] += 1
    return HttpResponse(status=204)


@idempotent
def payments(request: HttpRequest) -> HttpResponse:
    STATE["count"] += 1
    return JsonResponse({"paid": True})


@idempotent
class PaymentsView(View):
    def post(self, request: HttpRequest) -> HttpResponse:
        STATE["count"] += 1
        return JsonResponse({"paid": True})


urlpatterns = [
    path("orders", orders),
    path("form", form),
    path("fail", fail),
    path("stream", stream),
    path("async-stream", async_stream),
    path("empty", empty),
    path("payments", payments),
    path("payments-view", PaymentsView.as_view()),
    path("<path:rest>", raw),
]
