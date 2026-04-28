"""Container entrypoint for the authenticated LangGraph proxy."""

from __future__ import annotations

import os
import signal
import subprocess
import threading
from collections.abc import Sequence


def _int_env(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return int(raw)


def _terminate(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    except Exception:
        process.terminate()
    try:
        process.wait(timeout=20)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except Exception:
            process.kill()
        process.wait(timeout=10)


def _watch_upstream(process: subprocess.Popen[bytes]) -> None:
    return_code = process.wait()
    if return_code == 0:
        return
    os.kill(os.getpid(), signal.SIGTERM)


def _upstream_command() -> Sequence[str]:
    if os.path.exists("/storage/entrypoint.sh"):
        return ("/storage/entrypoint.sh",)

    return (
        "langgraph",
        "dev",
        "--no-browser",
        "--no-reload",
        "--host",
        os.getenv("LANGGRAPH_INTERNAL_HOST", "127.0.0.1"),
        "--port",
        os.getenv("LANGGRAPH_INTERNAL_PORT", "8123"),
    )


def main() -> None:
    internal_host = os.getenv("LANGGRAPH_INTERNAL_HOST", "127.0.0.1")
    internal_port = _int_env("LANGGRAPH_INTERNAL_PORT", 8123)
    proxy_host = os.getenv("PROXY_HOST", "0.0.0.0")
    proxy_port = _int_env("PORT", _int_env("PROXY_PORT", 8000))

    os.environ.pop("LANGGRAPH_AUTH", None)
    os.environ.setdefault(
        "LANGGRAPH_UPSTREAM_URL",
        f"http://{internal_host}:{internal_port}",
    )

    upstream_env = os.environ.copy()
    upstream_env.pop("LANGGRAPH_AUTH", None)
    upstream_env["PORT"] = str(internal_port)
    upstream_env["LANGGRAPH_SERVER_PORT"] = str(internal_port)
    upstream_env["LANGGRAPH_SERVER_HOST"] = internal_host

    upstream = subprocess.Popen(
        _upstream_command(),
        env=upstream_env,
        start_new_session=True,
    )
    watcher = threading.Thread(target=_watch_upstream, args=(upstream,), daemon=True)
    watcher.start()

    try:
        import uvicorn

        uvicorn.run(
            "proxy:app",
            host=proxy_host,
            port=proxy_port,
            proxy_headers=True,
            access_log=False,
        )
    finally:
        _terminate(upstream)


if __name__ == "__main__":
    main()
