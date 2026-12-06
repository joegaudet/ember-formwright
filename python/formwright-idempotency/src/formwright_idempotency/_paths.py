"""The path of a request as the client sent it, when the server gives only a decoded path."""

from __future__ import annotations

from urllib.parse import quote

PATH_SAFE = "/:@!$&'()*+,;=-._~"
"""The characters that a client sends in a path with no percent-encoding (RFC 3986 pchar)."""


def quote_path(path: str | bytes) -> str:
    """Percent-encode a decoded path. A string is encoded as UTF-8 first."""
    return quote(path, safe=PATH_SAFE)
