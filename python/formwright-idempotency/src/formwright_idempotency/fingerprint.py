"""The fingerprint of a request (protocol FR-3 and FR-3a, vectors: fingerprint.json)."""

from __future__ import annotations

import hashlib

_CRLF = b"\r\n"
_DASHES = b"--"


def boundary_of(content_type: str | None) -> str | None:
    """Return the boundary of a ``multipart/form-data`` content type.

    The compare of the media type and of the parameter name ignores case. A boundary in quotes
    loses its quotes.

    :param content_type: The value of the Content-Type header.
    :returns: The boundary, or ``None`` for another media type or no boundary parameter.
    """
    if not content_type:
        return None
    media_type, *parameters = content_type.split(";")
    if media_type.strip().lower() != "multipart/form-data":
        return None
    for parameter in parameters:
        name, equals, value = parameter.partition("=")
        if not equals or name.strip().lower() != "boundary":
            continue
        value = value.strip()
        if len(value) >= 2 and value.startswith('"') and value.endswith('"'):
            value = value[1:-1]
        return value or None
    return None


def multipart_parts(body: bytes | bytearray, boundary: str) -> list[bytes] | None:
    """Split a ``multipart/form-data`` body into its parts, without the boundary lines.

    A browser makes a new boundary for each send, so the fingerprint uses the parts only.

    :param body: The raw body.
    :param boundary: The boundary from :func:`boundary_of`.
    :returns: The bytes of each part (headers and content), or ``None`` when the body has no
        delimiter or no closing delimiter.
    """
    spans = _part_spans(body, boundary)
    return None if spans is None else [bytes(body[start:end]) for start, end in spans]


def _part_spans(body: bytes | bytearray, boundary: str) -> list[tuple[int, int]] | None:
    delimiter = _DASHES + boundary.encode("utf-8")
    following = _CRLF + delimiter
    if body.startswith(delimiter):
        position = 0
    else:
        found = body.find(following)
        if found < 0:
            return None
        position = found + 2
    parts: list[tuple[int, int]] = []
    while True:
        position += len(delimiter)
        if body[position : position + 2] == _DASHES:
            return parts
        line_end = body.find(_CRLF, position)
        if line_end < 0:
            return None
        start = line_end + 2
        end = body.find(following, start)
        if end < 0:
            return None
        parts.append((start, end))
        position = end + 2


def fingerprint(method: str, target: str, content_type: str | None, body: bytes | bytearray) -> str:
    """Return the fingerprint of a request.

    It is the hex SHA-256 of the method in upper case, the target and the body, with a line feed
    after the method and after the target. For ``multipart/form-data``, the body is
    ``multipart/form-data`` LF, then the hex SHA-256 of each part and LF.

    :param method: The request method.
    :param target: The request target as received: the path and the query string.
    :param content_type: The Content-Type header, if any.
    :param body: The raw body bytes.
    """
    boundary = boundary_of(content_type)
    spans = None if boundary is None else _part_spans(body, boundary)
    if spans is not None:
        # A memoryview slice is not a copy: a large upload is hashed in place.
        with memoryview(body) as view:
            lines = "".join(
                f"{hashlib.sha256(view[start:end]).hexdigest()}\n" for start, end in spans
            )
        body = f"multipart/form-data\n{lines}".encode()
    digest = hashlib.sha256(f"{method.upper()}\n{target}\n".encode())
    digest.update(body)
    return digest.hexdigest()
