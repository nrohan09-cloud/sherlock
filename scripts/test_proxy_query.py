"""Authenticate with Supabase and stream a query through the local proxy."""

from __future__ import annotations

import argparse
import asyncio
import getpass
import json
import os
import sys
from pathlib import Path
from typing import Any

import httpx
from langgraph_sdk import get_client

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from settings import settings  # noqa: E402

DEFAULT_DATABASE_ID = "rms_dev"
DEFAULT_MESSAGE = "which all branches do I own"
DEFAULT_PROXY_URL = "http://127.0.0.1:8000"
DEFAULT_ASSISTANT_ID = "my_agent"


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Sign in with Supabase and stream a query through the authenticated proxy.",
    )
    parser.add_argument(
        "--email",
        default=os.getenv("TEST_USER_EMAIL"),
        help="Supabase user email. Defaults to TEST_USER_EMAIL or an interactive prompt.",
    )
    parser.add_argument(
        "--database-id",
        default=os.getenv("TEST_DATABASE_ID", DEFAULT_DATABASE_ID),
        help=f"Configured database ID (default: {DEFAULT_DATABASE_ID}).",
    )
    parser.add_argument(
        "--message",
        default=os.getenv("TEST_QUERY", DEFAULT_MESSAGE),
        help="User query sent to the agent.",
    )
    parser.add_argument(
        "--proxy-url",
        default=os.getenv("TEST_PROXY_URL", DEFAULT_PROXY_URL),
        help=f"Authenticated LangGraph proxy URL (default: {DEFAULT_PROXY_URL}).",
    )
    parser.add_argument(
        "--assistant-id",
        default=os.getenv("TEST_ASSISTANT_ID", DEFAULT_ASSISTANT_ID),
        help=f"LangGraph assistant/graph ID (default: {DEFAULT_ASSISTANT_ID}).",
    )
    parser.add_argument(
        "--tool-display-mode",
        choices=("hidden", "summary", "raw"),
        default=os.getenv("TEST_TOOL_DISPLAY_MODE", "summary"),
        help="Tool detail exposed by the proxy (default: summary).",
    )
    return parser.parse_args()


def _resolve_supabase_credentials(database_id: str) -> tuple[str, str]:
    database_config = settings.supabase_auth_configs.get(database_id, {})
    supabase_url = database_config.get("supabase_url") or settings.supabase_url
    api_key = (
        database_config.get("supabase_publishable_key")
        or database_config.get("supabase_anon_key")
        or settings.supabase_publishable_key
        or settings.supabase_anon_key
    )

    if not supabase_url:
        raise RuntimeError(
            f"No Supabase URL is configured for database_id={database_id!r}.",
        )
    if not api_key:
        raise RuntimeError(
            f"No Supabase publishable/anon key is configured for database_id={database_id!r}.",
        )

    return supabase_url.rstrip("/"), api_key


def _auth_error_detail(response: httpx.Response) -> str:
    try:
        payload = response.json()
    except ValueError:
        return response.reason_phrase

    if isinstance(payload, dict):
        for key in ("msg", "message", "error_description", "error"):
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
    return response.reason_phrase


async def _sign_in(
    *,
    supabase_url: str,
    api_key: str,
    email: str,
    password: str,
) -> str:
    async with httpx.AsyncClient(timeout=20) as http:
        response = await http.post(
            f"{supabase_url}/auth/v1/token",
            params={"grant_type": "password"},
            headers={"apikey": api_key},
            json={"email": email, "password": password},
        )

    if response.status_code != 200:
        detail = _auth_error_detail(response)
        raise RuntimeError(f"Supabase sign-in failed ({response.status_code}): {detail}")

    payload = response.json()
    access_token = payload.get("access_token") if isinstance(payload, dict) else None
    if not isinstance(access_token, str) or not access_token:
        raise RuntimeError("Supabase sign-in succeeded without returning an access token.")
    return access_token


def _print_stream_chunk(event: str, data: Any) -> None:
    print(f"\n[{event}]")
    print(json.dumps(data, indent=2, ensure_ascii=False, default=str))


async def _run(args: argparse.Namespace) -> None:
    email = (args.email or input("Supabase email: ")).strip()
    if not email:
        raise RuntimeError("A Supabase user email is required.")

    password = os.getenv("TEST_USER_PASSWORD") or getpass.getpass("Supabase password: ")
    if not password:
        raise RuntimeError("A Supabase user password is required.")

    supabase_url, api_key = _resolve_supabase_credentials(args.database_id)
    access_token = await _sign_in(
        supabase_url=supabase_url,
        api_key=api_key,
        email=email,
        password=password,
    )
    print("Supabase authentication succeeded.")

    async with get_client(
        url=args.proxy_url.rstrip("/"),
        api_key=None,
        headers={
            "Authorization": f"Bearer {access_token}",
            "x-database-id": args.database_id,
        },
    ) as client:
        thread = await client.threads.create()
        thread_id = thread["thread_id"]
        print(f"Created thread: {thread_id}")
        print(f"Query: {args.message}")

        async for chunk in client.runs.stream(
            thread_id,
            args.assistant_id,
            input={
                "messages": [
                    {
                        "role": "user",
                        "content": args.message,
                    }
                ]
            },
            context={
                "database_id": args.database_id,
                "tool_display_mode": args.tool_display_mode,
            },
            stream_mode="updates",
        ):
            _print_stream_chunk(chunk.event, chunk.data)


def main() -> None:
    args = _parse_args()
    try:
        asyncio.run(_run(args))
    except (httpx.HTTPError, RuntimeError, KeyError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc


if __name__ == "__main__":
    main()
