"""The ``@idempotent`` decorator of Flask and Django."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, TypeVar

F = TypeVar("F", bound=Callable[..., Any])

MARK = "formwright_idempotent"
"""The attribute that ``@idempotent`` sets on a view function or a view class."""


def idempotent(view: F) -> F:
    """Mark a view: a request with no Idempotency-Key gets the problem missing-key."""
    setattr(view, MARK, True)
    return view


def is_marked(view: object) -> bool:
    """Return ``True`` for a view that :func:`idempotent` marked, or for a view of a marked
    Django view class."""
    return bool(
        getattr(view, MARK, False) or getattr(getattr(view, "view_class", None), MARK, False)
    )
