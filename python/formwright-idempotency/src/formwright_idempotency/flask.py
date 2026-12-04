"""Flask: the WSGI middleware, with ``@idempotent`` and the release after an exception.

.. code-block:: python

    app = Flask(__name__)
    Idempotency(app, store=MemoryStore())

    @app.post("/payments")
    @idempotent
    def pay(): ...
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ._marks import MARK, idempotent, is_marked
from .wsgi import EXCEPTION_KEY, IdempotencyMiddleware, WSGIEnvironment

if TYPE_CHECKING:
    from flask import Flask

__all__ = ["MARK", "Idempotency", "idempotent"]


def _marked(app: Flask, environ: WSGIEnvironment) -> bool:
    from werkzeug.exceptions import HTTPException
    from werkzeug.routing import RequestRedirect

    try:
        endpoint, _ = app.url_map.bind_to_environ(environ).match()
    except (HTTPException, RequestRedirect):
        return False
    return is_marked(app.view_functions.get(str(endpoint)))


def _mark_exception(sender: Flask, exception: BaseException, **extra: Any) -> None:
    from flask import request

    request.environ[EXCEPTION_KEY] = True


class Idempotency:
    """Add the middleware to a Flask app: ``Idempotency(app, store=MemoryStore())``.

    It wraps ``app.wsgi_app`` with :class:`formwright_idempotency.wsgi.IdempotencyMiddleware`.
    A view marked with :func:`idempotent` needs a key. An exception of a view releases the
    record, also with ``save_server_errors``. The options are the options of the middleware.

    :param app: The app, or ``None`` to call :meth:`init_app` later.
    """

    def __init__(self, app: Flask | None = None, **options: Any) -> None:
        self.options = options
        self.middleware: IdempotencyMiddleware | None = None
        if app is not None:
            self.init_app(app)

    def init_app(self, app: Flask) -> None:
        """Add the middleware to ``app``."""
        from flask import got_request_exception

        self.middleware = IdempotencyMiddleware(
            app.wsgi_app, required_hook=lambda environ: _marked(app, environ), **self.options
        )
        # Flask documents this assignment; the type of app does not allow it on a method.
        wrapped: Any = app
        wrapped.wsgi_app = self.middleware
        got_request_exception.connect(_mark_exception, app, weak=False)
        app.extensions["formwright_idempotency"] = self
