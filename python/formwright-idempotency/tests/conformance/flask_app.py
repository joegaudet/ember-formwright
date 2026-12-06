"""The conformance app on Flask, served by the threaded development server of Werkzeug.

FW_IDEM_PROFILE=default uv run --frozen python -m tests.conformance.flask_app 4323
"""

from __future__ import annotations

import logging
import time

from flask import Flask, Response, request

from formwright_idempotency.flask import Idempotency
from formwright_idempotency.stores import MemoryStore
from formwright_idempotency.wsgi import WSGIEnvironment, request_target

from .common import METHODS, Handler, Reply, no_event, port, profile


def x_user(environ: WSGIEnvironment) -> str | None:
    """The scope hook: the ``X-User`` header is the user."""
    return environ.get("HTTP_X_USER")


def to_response(reply: Reply) -> Response:
    response = Response(reply.body, status=reply.status)
    response.headers.clear()
    for name, value in reply.headers:
        response.headers.add(name, value)
    return response


def create_app() -> Flask:
    handler = Handler()
    app = Flask(__name__)
    Idempotency(app, store=MemoryStore(), scope=x_user, on_event=no_event, **profile())

    @app.route("/", defaults={"rest": ""}, methods=METHODS)
    @app.route("/<path:rest>", methods=METHODS)
    def conformance(rest: str) -> Response:
        path, _ = request_target(request.environ)
        routed = handler.route(path, request.query_string.decode("latin-1"))
        if routed is not None:
            return to_response(routed)
        count = handler.start(path)
        body = request.get_data()
        delay = handler.delay(request.headers.get)
        if delay:
            time.sleep(delay)
        return to_response(handler.reply(count, request.method, path, request.headers.get, body))

    return app


if __name__ == "__main__":
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    create_app().run(host="127.0.0.1", port=port(4323), threaded=True)
