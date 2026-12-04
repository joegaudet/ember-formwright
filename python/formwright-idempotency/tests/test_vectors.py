"""Each pure part of the engine against the shared vectors in protocol/vectors.

The engines of the other languages load the same files, from the repository, with no copy.
"""

from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any

import pytest

from formwright_idempotency import (
    DEFAULTS,
    NEVER_SAVED_HEADERS,
    PROTOCOL_VERSION,
    REPLAYED_HEADER,
    SAVED_HEADERS,
    boundary_of,
    default_scope,
    fingerprint,
    fits_response_limit,
    multipart_parts,
    parse_key,
    problem_response,
    save_decision,
    saved_headers,
    sha256_hex,
    store_key,
)

PROTOCOL = Path(__file__).resolve().parents[3] / "protocol"


def load(name: str) -> Any:
    return json.loads((PROTOCOL / "vectors" / f"{name}.json").read_text("utf-8"))


def ids(cases: list[dict[str, Any]]) -> list[str]:
    return [str(case["name"]) for case in cases]


def body_of(case: dict[str, Any]) -> bytes:
    if "bodyBase64" in case:
        return base64.b64decode(case["bodyBase64"])
    return str(case.get("body") or "").encode("utf-8")


def test_the_protocol_version() -> None:
    assert (PROTOCOL / "VERSION").read_text("utf-8").strip() == str(PROTOCOL_VERSION)


KEYS = load("keys")["cases"]


@pytest.mark.parametrize("case", KEYS, ids=ids(KEYS))
def test_keys(case: dict[str, Any]) -> None:
    result = parse_key(case["header"])
    expected = case["expected"]
    assert result.result == expected["result"]
    assert result.key == expected.get("key")


STORE_KEYS = load("store-key")


@pytest.mark.parametrize("case", STORE_KEYS["scopes"], ids=ids(STORE_KEYS["scopes"]))
def test_scopes(case: dict[str, Any]) -> None:
    assert default_scope(case["user"], case["authorization"]) == case["expected"]


@pytest.mark.parametrize("case", STORE_KEYS["storeKeys"], ids=ids(STORE_KEYS["storeKeys"]))
def test_store_keys(case: dict[str, Any]) -> None:
    assert store_key(case["scope"], case["method"], case["path"], case["key"]) == case["expected"]
    assert sha256_hex(case["input"]) == case["expected"]


FINGERPRINTS = load("fingerprint")["cases"]


@pytest.mark.parametrize("case", FINGERPRINTS, ids=ids(FINGERPRINTS))
def test_fingerprints(case: dict[str, Any]) -> None:
    body = body_of(case)
    actual = fingerprint(case["method"], case["target"], case.get("contentType"), body)
    assert actual == case["expected"]["fingerprint"]
    boundary = boundary_of(case.get("contentType"))
    parts = None if boundary is None else multipart_parts(body, boundary)
    assert ("raw" if parts is None else "multipart") == case["expected"]["canonical"]
    if parts is not None:
        assert [sha256_hex(part) for part in parts] == case["expected"]["partDigests"]


RESPONSE = load("response")


def test_the_replay_header() -> None:
    assert list(REPLAYED_HEADER) == RESPONSE["replayHeader"]


def test_the_defaults() -> None:
    defaults = RESPONSE["defaults"]
    assert list(DEFAULTS.methods) == defaults["methods"]
    assert defaults["ttlSeconds"] == DEFAULTS.ttl
    assert defaults["lockTimeoutSeconds"] == DEFAULTS.lock_timeout
    assert defaults["maxBodyBytes"] == DEFAULTS.max_body_bytes
    assert defaults["maxResponseBytes"] == DEFAULTS.max_response_bytes
    assert list(SAVED_HEADERS) == RESPONSE["savedHeaders"]
    assert list(NEVER_SAVED_HEADERS) == RESPONSE["neverSaved"]


@pytest.mark.parametrize(
    "case",
    RESPONSE["statuses"],
    ids=[
        f"{c['status']}, save_server_errors {c['saveServerErrors']}" for c in RESPONSE["statuses"]
    ],
)
def test_statuses(case: dict[str, Any]) -> None:
    assert save_decision(case["status"], case["saveServerErrors"]) == case["expected"]


@pytest.mark.parametrize("case", RESPONSE["headers"], ids=ids(RESPONSE["headers"]))
def test_saved_headers(case: dict[str, Any]) -> None:
    headers = [(name, value) for name, value in case["headers"]]
    expected = [(name, value) for name, value in case["expected"]]
    assert saved_headers(headers, case["saveHeaders"]) == expected


@pytest.mark.parametrize("case", RESPONSE["bodies"], ids=ids(RESPONSE["bodies"]))
def test_bodies(case: dict[str, Any]) -> None:
    kept = fits_response_limit(case["bodyBytes"], case["maxResponseBytes"])
    assert ("kept" if kept else "empty") == case["expected"]


PROBLEMS = load("problems")


@pytest.mark.parametrize("problem", PROBLEMS["problems"], ids=ids(PROBLEMS["problems"]))
def test_problems(problem: dict[str, Any]) -> None:
    response = problem_response(problem["name"])
    assert response.status == problem["status"]
    expected = {**PROBLEMS["headers"], **problem["headers"]}
    assert dict(response.headers) == {name.lower(): value for name, value in expected.items()}
    assert json.loads(response.body) == problem["body"]
