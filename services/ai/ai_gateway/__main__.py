"""`python -m ai_gateway` - how the service is run, in the image and locally.

Rather than the bare `uvicorn` command for two reasons. Uvicorn's own lines
go through this service's JSON handler, so CloudWatch gets one format from
the process instead of two. And psycopg's async mode cannot run on the
Proactor event loop that asyncio uses by default on Windows, so a laptop gets
the selector loop - Linux is unaffected either way.

AI_HOST defaults to loopback: an internal service binds wider only when told
to (the image sets 0.0.0.0, because inside a container loopback is useless).
"""

from __future__ import annotations

import asyncio
import os
import sys

import uvicorn

from .config import ConfigError


def main() -> int:
    host = os.environ.get("AI_HOST", "127.0.0.1")
    port = int(os.environ.get("AI_PORT", "8000"))
    config = uvicorn.Config(
        "ai_gateway.main:build",
        factory=True,
        host=host,
        port=port,
        # The service writes its own access line (main.py); uvicorn's would
        # be a second, unstructured one per request.
        access_log=False,
        log_config=None,
        loop="none",
        proxy_headers=False,
        server_header=False,
    )
    server = uvicorn.Server(config)
    try:
        if sys.platform == "win32":
            asyncio.run(server.serve(), loop_factory=asyncio.SelectorEventLoop)
        else:
            asyncio.run(server.serve())
    except ConfigError as e:
        sys.stderr.write(f"\n  {e}\n\n")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
