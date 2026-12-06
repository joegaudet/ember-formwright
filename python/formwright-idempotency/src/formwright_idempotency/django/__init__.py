"""Django: the middleware, the ``@idempotent`` decorator and the Django store.

Add ``"formwright_idempotency.django"`` to ``INSTALLED_APPS`` only for
:class:`formwright_idempotency.stores.DjangoStore`: it has the model and the migration.
"""

from __future__ import annotations

from .._marks import idempotent
from .middleware import SETTING, IdempotencyMiddleware, respond, user_scope

__all__ = ["SETTING", "IdempotencyMiddleware", "idempotent", "respond", "user_scope"]
