"""The conformance apps of FR-10, for ``pnpm conformance``.

Each app reads ``FW_IDEM_PROFILE`` and takes its port as the first argument::

    FW_IDEM_PROFILE=default uv run --frozen python -m tests.conformance.fastapi_app 4322
"""
