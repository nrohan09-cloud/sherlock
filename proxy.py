"""Authenticated proxy in front of the self-hosted LangGraph server."""

from __future__ import annotations

import json
import re
from contextlib import asynccontextmanager
from dataclasses import dataclass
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
_RESPONSE_HEADERS_TO_DROP = _HOP_BY_HOP_HEADERS | {"content-length"}
_PUBLIC_GET_PATHS = frozenset({"/", "/ok"})
_BLOCKED_PATH_PREFIXES = (
    "/store",
    "/runs/crons",
)
_BLOCKED_EXACT_PATHS = {
    "/threads/prune",
    "/runs/cancel",
}
_TOOL_DISPLAY_MODE_HEADER = "x-tool-display-mode"
_TOOL_DISPLAY_METADATA_KEY = "tool_display"
_TOOL_DISPLAY_HIDDEN_MODE = "hidden"
_TOOL_DISPLAY_SUMMARY_MODE = "summary"
_TOOL_DISPLAY_RAW_MODE = "raw"
_TOOL_DISPLAY_PROTECTED_MODES = {
    _TOOL_DISPLAY_HIDDEN_MODE,
    _TOOL_DISPLAY_SUMMARY_MODE,
}
_SUMMARY_UNAVAILABLE = "Checking the information needed to continue."
_AI_MESSAGE_TYPES = {"ai", "aimessage", "aimessagechunk", "assistant"}
_TOOL_MESSAGE_TYPES = {"tool", "toolmessage", "toolmessagechunk"}
_REASONING_METADATA_KEYS = {
    "analysis",
    "encrypted_content",
    "reasoning",
    "reasoning_content",
    "thinking",
}


class ProxyHTTPException(Exception):
    """Expected proxy rejection that should be returned as a JSON response."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


@dataclass(frozen=True)
class AuthState:
    """Verified request identity and target database."""

    user_id: str
    database_id: str | None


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


def _as_object(value: Any) -> dict[str, Any] | None:
    return value if isinstance(value, dict) else None


def _tool_display_metadata(message: dict[str, Any]) -> dict[str, Any]:
    additional_kwargs = _as_object(message.get("additional_kwargs")) or {}
    metadata = _as_object(additional_kwargs.get(_TOOL_DISPLAY_METADATA_KEY))
    return metadata or {}


def _tool_input_summary(
    message: dict[str, Any],
    tool_call_id: object,
    tool_display_mode: str,
) -> str | None:
    metadata = _tool_display_metadata(message)
    input_summaries = _as_object(metadata.get("input_summaries")) or {}
    summary = input_summaries.get(str(tool_call_id))
    if isinstance(summary, str) and summary.strip():
        return summary
    if tool_display_mode == _TOOL_DISPLAY_HIDDEN_MODE:
        return None
    return _SUMMARY_UNAVAILABLE


def _tool_output_summary(message: dict[str, Any], tool_display_mode: str) -> str | None:
    summary = _tool_display_metadata(message).get("output_summary")
    if isinstance(summary, str) and summary.strip():
        return summary
    if tool_display_mode == _TOOL_DISPLAY_HIDDEN_MODE:
        return None
    return _SUMMARY_UNAVAILABLE


def _normalized_message_kind(message: dict[str, Any]) -> str | None:
    """Normalize complete and streaming LangChain message representations."""
    for raw_value in (message.get("type"), message.get("role")):
        if not isinstance(raw_value, str):
            continue
        normalized = re.sub(r"[^a-z]", "", raw_value.lower())
        if normalized in _AI_MESSAGE_TYPES:
            return "ai"
        if normalized in _TOOL_MESSAGE_TYPES:
            return "tool"
    return None


def _safe_tool_call(
    tool_call: dict[str, Any],
    summary: str,
    *,
    arguments_as_json: bool = False,
) -> dict[str, Any]:
    """Rebuild a tool call from non-sensitive identity fields and a safe summary."""
    safe = {
        key: tool_call[key]
        for key in ("id", "index", "status", "type")
        if key in tool_call
    }
    safe["name"] = "internal_step"
    safe["args"] = (
        json.dumps({"summary": summary}, separators=(",", ":"))
        if arguments_as_json
        else {"summary": summary}
    )
    return safe


def _safe_raw_tool_call(tool_call: dict[str, Any], summary: str) -> dict[str, Any]:
    """Rebuild an OpenAI-style function call without retaining raw arguments."""
    safe = {
        key: tool_call[key]
        for key in ("id", "index", "status", "type")
        if key in tool_call
    }
    safe["function"] = {
        "name": "internal_step",
        "arguments": json.dumps({"summary": summary}, separators=(",", ":")),
    }
    return safe


def _sanitize_ai_tool_calls(message: dict[str, Any], tool_display_mode: str) -> None:
    tool_calls = message.get("tool_calls")
    if isinstance(tool_calls, list):
        sanitized_tool_calls: list[dict[str, Any]] = []
        for tool_call in tool_calls:
            if not isinstance(tool_call, dict):
                continue
            summary = _tool_input_summary(
                message,
                tool_call.get("id"),
                tool_display_mode,
            )
            if summary is None:
                continue
            sanitized_tool_calls.append(_safe_tool_call(tool_call, summary))
        message["tool_calls"] = sanitized_tool_calls

    tool_call_chunks = message.get("tool_call_chunks")
    if isinstance(tool_call_chunks, list):
        sanitized_tool_call_chunks: list[dict[str, Any]] = []
        for tool_call_chunk in tool_call_chunks:
            if not isinstance(tool_call_chunk, dict):
                continue
            summary = _tool_input_summary(
                message,
                tool_call_chunk.get("id"),
                tool_display_mode,
            )
            if summary is None:
                continue
            sanitized_tool_call_chunks.append(
                _safe_tool_call(
                    tool_call_chunk,
                    summary,
                    arguments_as_json=True,
                )
            )
        message["tool_call_chunks"] = sanitized_tool_call_chunks

    additional_kwargs = _as_object(message.get("additional_kwargs"))
    if additional_kwargs:
        for key in _REASONING_METADATA_KEYS:
            additional_kwargs.pop(key, None)

    raw_tool_calls = additional_kwargs.get("tool_calls") if additional_kwargs else None
    if isinstance(raw_tool_calls, list):
        sanitized_raw_tool_calls: list[dict[str, Any]] = []
        for tool_call in raw_tool_calls:
            if not isinstance(tool_call, dict):
                continue
            summary = _tool_input_summary(
                message,
                tool_call.get("id"),
                tool_display_mode,
            )
            if summary is None:
                continue
            sanitized_raw_tool_calls.append(_safe_raw_tool_call(tool_call, summary))
        additional_kwargs["tool_calls"] = sanitized_raw_tool_calls

    raw_function_call = additional_kwargs.get("function_call") if additional_kwargs else None
    if isinstance(raw_function_call, dict):
        tool_call_id = None
        if isinstance(tool_calls, list) and tool_calls and isinstance(tool_calls[0], dict):
            tool_call_id = tool_calls[0].get("id")
        summary = _tool_input_summary(message, tool_call_id, tool_display_mode)
        if summary is None:
            additional_kwargs.pop("function_call", None)
        else:
            additional_kwargs["function_call"] = {
                "name": "internal_step",
                "arguments": json.dumps(
                    {"summary": summary},
                    separators=(",", ":"),
                ),
            }

    invalid_tool_calls = message.get("invalid_tool_calls")
    if isinstance(invalid_tool_calls, list):
        if tool_display_mode == _TOOL_DISPLAY_HIDDEN_MODE:
            message["invalid_tool_calls"] = []
        else:
            message["invalid_tool_calls"] = [
                _safe_tool_call(tool_call, _SUMMARY_UNAVAILABLE)
                for tool_call in invalid_tool_calls
                if isinstance(tool_call, dict)
            ]

    content = message.get("content")
    if isinstance(content, list):
        sanitized_content: list[dict[str, Any]] = []
        for block in content:
            if not isinstance(block, dict):
                continue

            block_type = block.get("type")
            if block_type in {"reasoning", "thinking"}:
                continue

            if block_type == "function_call":
                summary = _tool_input_summary(
                    message,
                    block.get("call_id") or block.get("id"),
                    tool_display_mode,
                )
                if summary is None:
                    continue
                safe_block = {
                    key: block[key]
                    for key in ("type", "id", "call_id", "status")
                    if key in block
                }
                safe_block["name"] = "internal_step"
                safe_block["arguments"] = json.dumps({"summary": summary}, separators=(",", ":"))
                sanitized_content.append(safe_block)
                continue

            if block_type == "tool_use":
                summary = _tool_input_summary(
                    message,
                    block.get("id"),
                    tool_display_mode,
                )
                if summary is None:
                    continue
                safe_block = {
                    key: block[key]
                    for key in ("type", "id", "status")
                    if key in block
                }
                safe_block["name"] = "internal_step"
                safe_block["input"] = {"summary": summary}
                sanitized_content.append(safe_block)
                continue

            if block_type in {
                "computer_call",
                "input_json_delta",
                "server_tool_use",
                "tool_call",
                "tool_call_chunk",
            }:
                continue

            if block_type in {"text", "output_text", "refusal"}:
                sanitized_content.append(block)

        message["content"] = sanitized_content


def _sanitize_message_for_tool_display(
    message: dict[str, Any],
    tool_display_mode: str,
) -> dict[str, Any]:
    message_kind = _normalized_message_kind(message)
    if message_kind == "tool":
        message["name"] = "internal_step"
        message["content"] = _tool_output_summary(message, tool_display_mode) or ""
        if "artifact" in message:
            message["artifact"] = None
        additional_kwargs = _as_object(message.get("additional_kwargs"))
        if additional_kwargs is not None:
            tool_display = additional_kwargs.get(_TOOL_DISPLAY_METADATA_KEY)
            message["additional_kwargs"] = (
                {_TOOL_DISPLAY_METADATA_KEY: tool_display}
                if isinstance(tool_display, dict)
                else {}
            )
    elif message_kind == "ai":
        _sanitize_ai_tool_calls(message, tool_display_mode)
    return message


def _sanitize_tool_display_payload(
    value: Any,
    tool_display_mode: str = _TOOL_DISPLAY_SUMMARY_MODE,
) -> Any:
    if isinstance(value, list):
        return [_sanitize_tool_display_payload(item, tool_display_mode) for item in value]

    if not isinstance(value, dict):
        return value

    sanitized = {
        key: _sanitize_tool_display_payload(item, tool_display_mode)
        for key, item in value.items()
    }
    if _normalized_message_kind(sanitized) is not None:
        return _sanitize_message_for_tool_display(sanitized, tool_display_mode)
    return sanitized


async def _sanitize_json_response(
    response: httpx.Response,
    tool_display_mode: str,
) -> Response:
    headers = _copy_response_headers(response)
    content = await response.aread()
    try:
        payload = json.loads(content)
    except json.JSONDecodeError:
        return Response(
            b"{}",
            status_code=response.status_code,
            headers=headers,
            media_type="application/json",
        )
    finally:
        await response.aclose()

    sanitized = json.dumps(
        _sanitize_tool_display_payload(payload, tool_display_mode),
        separators=(",", ":"),
    ).encode("utf-8")
    return Response(
        sanitized,
        status_code=response.status_code,
        headers=headers,
        media_type="application/json",
    )


async def _sanitize_sse_stream(response: httpx.Response, tool_display_mode: str):
    buffer = ""
    try:
        async for chunk in response.aiter_text():
            buffer += chunk
            while "\n" in buffer:
                line, buffer = buffer.split("\n", 1)
                yield _sanitize_sse_line(line, tool_display_mode).encode("utf-8") + b"\n"

        if buffer:
            yield _sanitize_sse_line(buffer, tool_display_mode).encode("utf-8")
    finally:
        await response.aclose()


def _sanitize_sse_line(line: str, tool_display_mode: str) -> str:
    if not line.startswith("data:"):
        return line

    payload = line[5:].strip()
    if not payload or payload == "[DONE]":
        return line

    try:
        parsed = json.loads(payload)
    except json.JSONDecodeError:
        return "data: {}"

    return f"data: {json.dumps(_sanitize_tool_display_payload(parsed, tool_display_mode), separators=(',', ':'))}"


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


def _normalize_database_id(value: object) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _normalize_tool_display_mode(value: object) -> str | None:
    if value is None:
        return None
    text = str(value).strip().lower()
    if text in {
        _TOOL_DISPLAY_HIDDEN_MODE,
        _TOOL_DISPLAY_RAW_MODE,
        _TOOL_DISPLAY_SUMMARY_MODE,
    }:
        return text
    return _TOOL_DISPLAY_SUMMARY_MODE


def _most_restrictive_tool_display_mode(modes: set[str]) -> str:
    """Resolve mixed batch modes without weakening the most private request."""
    if _TOOL_DISPLAY_HIDDEN_MODE in modes:
        return _TOOL_DISPLAY_HIDDEN_MODE
    if _TOOL_DISPLAY_SUMMARY_MODE in modes:
        return _TOOL_DISPLAY_SUMMARY_MODE
    return _TOOL_DISPLAY_RAW_MODE


def _database_id_from_payload(payload: Any) -> str | None:
    if isinstance(payload, dict):
        context = payload.get("context")
        if isinstance(context, dict):
            database_id = _normalize_database_id(context.get("database_id"))
            if database_id:
                return database_id

        metadata = payload.get("metadata")
        if isinstance(metadata, dict):
            database_id = _normalize_database_id(metadata.get("database_id"))
            if database_id:
                return database_id

        return _normalize_database_id(payload.get("database_id"))

    if isinstance(payload, list):
        database_ids = {
            database_id
            for item in payload
            if (database_id := _database_id_from_payload(item))
        }
        if len(database_ids) == 1:
            return next(iter(database_ids))
        if len(database_ids) > 1:
            raise ProxyHTTPException(400, "A batch request cannot mix database_id values.")

    return None


def _tool_display_mode_from_payload(payload: Any) -> str | None:
    if isinstance(payload, dict):
        context = payload.get("context")
        if isinstance(context, dict):
            mode = _normalize_tool_display_mode(context.get("tool_display_mode"))
            if mode:
                return mode
        return _normalize_tool_display_mode(payload.get("tool_display_mode"))

    if isinstance(payload, list):
        modes = {
            mode
            for item in payload
            if (mode := _tool_display_mode_from_payload(item))
        }
        if len(modes) == 1:
            return next(iter(modes))
        if len(modes) > 1:
            return _most_restrictive_tool_display_mode(modes)

    return None


def _database_id_from_request(request: Request, body: bytes) -> str | None:
    header_database_id = _normalize_database_id(request.headers.get("x-database-id"))
    if header_database_id:
        return header_database_id

    if not body:
        return None

    try:
        payload = json.loads(body)
    except json.JSONDecodeError:
        return None
    return _database_id_from_payload(payload)


def _tool_display_mode_from_request(request: Request, body: bytes) -> str:
    header_mode = _normalize_tool_display_mode(request.headers.get(_TOOL_DISPLAY_MODE_HEADER))
    if header_mode:
        return header_mode

    if body:
        try:
            payload = json.loads(body)
        except json.JSONDecodeError:
            payload = None
        mode = _tool_display_mode_from_payload(payload)
        if mode:
            return mode

    return _TOOL_DISPLAY_RAW_MODE


def _merge_user_metadata(payload: dict[str, Any], auth_state: AuthState) -> None:
    metadata = payload.get("metadata")
    if metadata is None:
        metadata = {}
        payload["metadata"] = metadata
    metadata = _require_object(metadata, "metadata")
    metadata["user_id"] = auth_state.user_id
    if auth_state.database_id:
        metadata["database_id"] = auth_state.database_id


def _inject_verified_run_context(
    payload: dict[str, Any],
    auth_state: AuthState,
    tool_display_mode: str,
) -> None:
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
    context["tool_display_mode"] = tool_display_mode
    context["user_id"] = auth_state.user_id
    if auth_state.database_id:
        existing_database_id = _normalize_database_id(context.get("database_id"))
        if existing_database_id and existing_database_id != auth_state.database_id:
            raise ProxyHTTPException(403, "Authenticated token does not match context.database_id.")
        context["database_id"] = auth_state.database_id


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


async def _assert_thread_owner(client: httpx.AsyncClient, thread_id: str, auth_state: AuthState) -> None:
    thread = await _fetch_thread(client, thread_id)
    metadata = thread.get("metadata") if thread else None
    owner = metadata.get("user_id") if isinstance(metadata, dict) else None
    database_id = metadata.get("database_id") if isinstance(metadata, dict) else None
    if owner != auth_state.user_id:
        raise ProxyHTTPException(404, "Thread not found.")
    if auth_state.database_id and database_id != auth_state.database_id:
        raise ProxyHTTPException(404, "Thread not found.")


def _is_blocked_path(path: str) -> bool:
    return path in _BLOCKED_EXACT_PATHS or any(
        path == prefix or path.startswith(f"{prefix}/") for prefix in _BLOCKED_PATH_PREFIXES
    )


async def _prepare_json_body(
    request: Request,
    auth_state: AuthState,
    body: bytes,
    tool_display_mode: str,
) -> bytes:
    method = request.method.upper()
    path = request.url.path

    if _is_thread_collection_write(method, path):
        payload = _require_object(_json_body_from_request(body), "thread create payload")
        _merge_user_metadata(payload, auth_state)
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    if _is_thread_search(method, path):
        payload = _require_object(_json_body_from_request(body), "thread search payload")
        _merge_user_metadata(payload, auth_state)
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    if _is_run_create(method, path):
        payload = _require_object(_json_body_from_request(body), "run payload")
        _inject_verified_run_context(payload, auth_state, tool_display_mode)
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    if _is_run_batch(method, path):
        payload = _json_body_from_request(body)
        if not isinstance(payload, list):
            raise ProxyHTTPException(400, "run batch payload must be a JSON array.")
        for item in payload:
            _inject_verified_run_context(
                _require_object(item, "run batch item"),
                auth_state,
                tool_display_mode,
            )
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    if request.method.upper() == "PATCH" and _thread_id_from_path(path):
        payload = _require_object(_json_body_from_request(body), "thread patch payload")
        if "metadata" in payload:
            _merge_user_metadata(payload, auth_state)
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    return body


async def _authorize_request(request: Request, database_id: str | None) -> AuthState | JSONResponse:
    try:
        user = await verify_supabase_authorization(request.headers.get("authorization"), database_id)
    except HTTPException as exc:
        return _auth_error_response(exc)
    except Exception:
        return _json_error(500, "Unable to verify Supabase access token.")
    return AuthState(
        user_id=str(user["identity"]),
        database_id=_normalize_database_id(user.get("database_id")),
    )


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

    body = await request.body()
    tool_display_mode = _tool_display_mode_from_request(request, body)
    try:
        database_id = _database_id_from_request(request, body)
    except ProxyHTTPException as exc:
        return _json_error(exc.status_code, exc.detail)

    auth_state = await _authorize_request(request, database_id)
    if isinstance(auth_state, JSONResponse):
        return auth_state

    client: httpx.AsyncClient = request.app.state.upstream

    thread_id = _thread_id_from_path(path)
    if thread_id:
        try:
            await _assert_thread_owner(client, thread_id, auth_state)
        except ProxyHTTPException as exc:
            return _json_error(exc.status_code, exc.detail)

    try:
        body = await _prepare_json_body(
            request,
            auth_state,
            body,
            tool_display_mode,
        )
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

    if tool_display_mode in _TOOL_DISPLAY_PROTECTED_MODES:
        content_type = upstream_response.headers.get("content-type", "").lower()
        if "text/event-stream" in content_type:
            return StreamingResponse(
                _sanitize_sse_stream(upstream_response, tool_display_mode),
                status_code=upstream_response.status_code,
                headers=_copy_response_headers(upstream_response),
            )
        if "application/json" in content_type:
            return await _sanitize_json_response(upstream_response, tool_display_mode)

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
