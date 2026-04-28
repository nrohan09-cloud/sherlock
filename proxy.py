"""Authenticated proxy in front of the self-hosted LangGraph server."""

from __future__ import annotations

import json
import re
from contextlib import asynccontextmanager
from typing import Any

import httpx
from starlette.applications import Starlette
from starlette.background import BackgroundTask
from starlette.exceptions import HTTPException
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response, StreamingResponse
from starlette.routing import Route

from auth import verify_supabase_authorization
from settings import settings

_THREAD_PATH_RE = re.compile(r"^/threads/([^/]+)(?:/|$)")
_HOP_BY_HOP_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
}
_REQUEST_HEADERS_TO_DROP = _HOP_BY_HOP_HEADERS | {
    "host",
    "content-length",
    "authorization",
}
_RESPONSE_HEADERS_TO_DROP = _HOP_BY_HOP_HEADERS
_PUBLIC_GET_PATHS = frozenset({"/", "/ok"})
_BLOCKED_PATH_PREFIXES = (
    "/store",
    "/runs/crons",
)
_BLOCKED_EXACT_PATHS = {
    "/threads/prune",
    "/runs/cancel",
}


class ProxyHTTPException(Exception):
    """Expected proxy rejection that should be returned as a JSON response."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


@asynccontextmanager
async def lifespan(app: Starlette):
    timeout = httpx.Timeout(
        settings.proxy_upstream_timeout_seconds,
        connect=settings.proxy_health_timeout_seconds,
        read=None,
    )
    app.state.upstream = httpx.AsyncClient(
        base_url=settings.langgraph_upstream_url,
        timeout=timeout,
        follow_redirects=False,
    )
    try:
        yield
    finally:
        await app.state.upstream.aclose()


def _json_error(status_code: int, detail: str, headers: dict[str, str] | None = None) -> JSONResponse:
    return JSONResponse({"detail": detail}, status_code=status_code, headers=headers)


def _auth_error_response(exc: Exception) -> JSONResponse:
    status_code = int(getattr(exc, "status_code", 401) or 401)
    detail = str(getattr(exc, "detail", "Unauthorized") or "Unauthorized")
    headers = getattr(exc, "headers", None)
    return _json_error(status_code, detail, headers=headers if isinstance(headers, dict) else None)


def _copy_request_headers(request: Request) -> dict[str, str]:
    return {
        key: value
        for key, value in request.headers.items()
        if key.lower() not in _REQUEST_HEADERS_TO_DROP
    }


def _copy_response_headers(response: httpx.Response) -> dict[str, str]:
    return {
        key: value
        for key, value in response.headers.items()
        if key.lower() not in _RESPONSE_HEADERS_TO_DROP
    }


def _json_body_from_request(body: bytes) -> Any:
    if not body:
        return {}
    try:
        return json.loads(body)
    except json.JSONDecodeError as exc:
        raise ProxyHTTPException(400, "Expected a JSON request body.") from exc


def _require_object(value: Any, label: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ProxyHTTPException(400, f"{label} must be a JSON object.")
    return value


def _merge_user_metadata(payload: dict[str, Any], user_id: str) -> None:
    metadata = payload.get("metadata")
    if metadata is None:
        metadata = {}
        payload["metadata"] = metadata
    metadata = _require_object(metadata, "metadata")
    metadata["user_id"] = user_id


def _inject_verified_run_context(payload: dict[str, Any], user_id: str) -> None:
    config = payload.get("config")
    if isinstance(config, dict) and isinstance(config.get("configurable"), dict):
        raise ProxyHTTPException(
            400,
            "Run payloads must use context, not config.configurable.",
        )

    context = payload.get("context")
    if context is None:
        context = {}
        payload["context"] = context
    context = _require_object(context, "context")
    context["user_id"] = user_id


def _is_thread_collection_write(method: str, path: str) -> bool:
    return method == "POST" and path == "/threads"


def _is_thread_search(method: str, path: str) -> bool:
    return method == "POST" and path in {"/threads/search", "/threads/count"}


def _is_run_create(method: str, path: str) -> bool:
    if method != "POST":
        return False
    if path in {"/runs", "/runs/stream", "/runs/wait"}:
        return True
    return bool(re.match(r"^/threads/[^/]+/runs(?:/stream|/wait)?$", path))


def _is_run_batch(method: str, path: str) -> bool:
    return method == "POST" and path == "/runs/batch"


def _thread_id_from_path(path: str) -> str | None:
    match = _THREAD_PATH_RE.match(path)
    if not match:
        return None
    value = match.group(1)
    if value in {"search", "count", "prune"}:
        return None
    return value


async def _fetch_thread(client: httpx.AsyncClient, thread_id: str) -> dict[str, Any] | None:
    response = await client.get(f"/threads/{thread_id}")
    if response.status_code == 404:
        return None
    if response.status_code >= 400:
        raise ProxyHTTPException(response.status_code, "Unable to verify thread ownership.")
    data = response.json()
    return data if isinstance(data, dict) else None


async def _assert_thread_owner(client: httpx.AsyncClient, thread_id: str, user_id: str) -> None:
    thread = await _fetch_thread(client, thread_id)
    metadata = thread.get("metadata") if thread else None
    owner = metadata.get("user_id") if isinstance(metadata, dict) else None
    if owner != user_id:
        raise ProxyHTTPException(404, "Thread not found.")


def _is_blocked_path(path: str) -> bool:
    return path in _BLOCKED_EXACT_PATHS or any(
        path == prefix or path.startswith(f"{prefix}/") for prefix in _BLOCKED_PATH_PREFIXES
    )


async def _prepare_json_body(
    request: Request,
    user_id: str,
    body: bytes,
) -> bytes:
    method = request.method.upper()
    path = request.url.path

    if _is_thread_collection_write(method, path):
        payload = _require_object(_json_body_from_request(body), "thread create payload")
        _merge_user_metadata(payload, user_id)
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    if _is_thread_search(method, path):
        payload = _require_object(_json_body_from_request(body), "thread search payload")
        _merge_user_metadata(payload, user_id)
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    if _is_run_create(method, path):
        payload = _require_object(_json_body_from_request(body), "run payload")
        _inject_verified_run_context(payload, user_id)
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    if _is_run_batch(method, path):
        payload = _json_body_from_request(body)
        if not isinstance(payload, list):
            raise ProxyHTTPException(400, "run batch payload must be a JSON array.")
        for item in payload:
            _inject_verified_run_context(_require_object(item, "run batch item"), user_id)
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    if request.method.upper() == "PATCH" and _thread_id_from_path(path):
        payload = _require_object(_json_body_from_request(body), "thread patch payload")
        if "metadata" in payload:
            _merge_user_metadata(payload, user_id)
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    return body


async def _authorize_request(request: Request) -> str | JSONResponse:
    try:
        user = await verify_supabase_authorization(request.headers.get("authorization"))
    except HTTPException as exc:
        return _auth_error_response(exc)
    except Exception:
        return _json_error(500, "Unable to verify Supabase access token.")
    return str(user["identity"])


async def _health(request: Request) -> Response:
    if request.url.path == "/":
        return JSONResponse({"ok": True})

    client: httpx.AsyncClient = request.app.state.upstream
    try:
        response = await client.get("/ok", timeout=settings.proxy_health_timeout_seconds)
    except httpx.HTTPError as exc:
        return _json_error(503, f"LangGraph upstream unavailable: {exc}")

    if response.status_code >= 400:
        return _json_error(503, "LangGraph upstream health check failed.")
    return JSONResponse({"ok": True})


async def proxy_request(request: Request) -> Response:
    path = request.url.path
    method = request.method.upper()

    if method == "OPTIONS":
        return Response(status_code=204)
    if method == "GET" and path in _PUBLIC_GET_PATHS:
        return await _health(request)
    if _is_blocked_path(path):
        return _json_error(403, "This endpoint is not exposed through the authenticated proxy.")

    user_id = await _authorize_request(request)
    if isinstance(user_id, JSONResponse):
        return user_id

    client: httpx.AsyncClient = request.app.state.upstream

    thread_id = _thread_id_from_path(path)
    if thread_id:
        try:
            await _assert_thread_owner(client, thread_id, user_id)
        except ProxyHTTPException as exc:
            return _json_error(exc.status_code, exc.detail)

    body = await request.body()
    try:
        body = await _prepare_json_body(request, user_id, body)
    except ProxyHTTPException as exc:
        return _json_error(exc.status_code, exc.detail)

    target = path
    if request.url.query:
        target = f"{target}?{request.url.query}"

    upstream_request = client.build_request(
        method,
        target,
        headers=_copy_request_headers(request),
        content=body if body else None,
    )
    try:
        upstream_response = await client.send(upstream_request, stream=True)
    except httpx.HTTPError as exc:
        return _json_error(502, f"LangGraph upstream request failed: {exc}")

    return StreamingResponse(
        upstream_response.aiter_raw(),
        status_code=upstream_response.status_code,
        headers=_copy_response_headers(upstream_response),
        background=BackgroundTask(upstream_response.aclose),
    )


routes = [
    Route("/", proxy_request, methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]),
    Route("/{path:path}", proxy_request, methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]),
]

app = Starlette(lifespan=lifespan, routes=routes)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["x-pagination-total", "x-pagination-next", "content-location"],
)
