import os
import sys
import argparse
import atexit
import json
import re
from collections import OrderedDict
from dataclasses import dataclass
from contextlib import ExitStack
from typing import Annotated, Any, NotRequired
from dotenv import load_dotenv
from langchain_community.utilities import SQLDatabase
from langchain_community.agent_toolkits import SQLDatabaseToolkit
from langchain.tools import ToolRuntime, tool
from langchain_core.tools import BaseTool
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage
from deepagents import create_deep_agent
from deepagents.backends import CompositeBackend, FilesystemBackend, StoreBackend
from langgraph.store.postgres import PostgresStore
from langgraph.checkpoint.postgres import PostgresSaver
from langgraph.constants import TAG_NOSTREAM
from langgraph.graph.ui import UIMessage, push_ui_message, ui_message_reducer
from llm_factory import create_llm
from rls_sql_database import RlsSQLDatabase, scoped_rls_identity
from settings import settings
from rich.console import Console
from rich.panel import Panel
from langchain.agents.middleware import AgentMiddleware, FilesystemFileSearchMiddleware, hook_config
from langchain.agents.middleware.types import AgentState, ModelRequest
from langchain.agents.middleware import (
    HostExecutionPolicy,
    ShellToolMiddleware,
    # HostExecutionPolicy,
    DockerExecutionPolicy,
    CodexSandboxExecutionPolicy
)
from prompts import SYSTEM_PROMPT

# Load environment variables
load_dotenv()

console = Console()

_DB_RESOURCES_STACK: ExitStack | None = None
_STORE = None
_CHECKPOINTER = None
_SQL_TOOLKIT_CACHE: "OrderedDict[str, SqlToolkitBundle]" = OrderedDict()
_SQL_TOOLKIT_LLM = None
_TOOL_DISPLAY_LLM = None
_NAMESPACE_COMPONENT_SANITIZER = re.compile(r"[^A-Za-z0-9\\-_.@+:~]")
_TOOL_DISPLAY_METADATA_KEY = "tool_display"
_TOOL_DISPLAY_HIDDEN_MODE = "hidden"
_TOOL_DISPLAY_SUMMARY_MODE = "summary"
_TOOL_DISPLAY_RAW_MODE = "raw"
_TOOL_DISPLAY_MODES = {
    _TOOL_DISPLAY_HIDDEN_MODE,
    _TOOL_DISPLAY_RAW_MODE,
    _TOOL_DISPLAY_SUMMARY_MODE,
}
_TOOL_DISPLAY_PROTECTED_MODES = {
    _TOOL_DISPLAY_HIDDEN_MODE,
    _TOOL_DISPLAY_SUMMARY_MODE,
}
_QUOTE_METADATA_KEY = "quote"
_QUOTE_CONTEXT_MAX_CHARS = 4000
_CHART_KINDS = {"bar", "line", "area", "pie"}
_SUMMARY_SENSITIVE_PATTERN = re.compile(
    r"(`|;|\b(select|from|where|join|schema|table|column|insert|update|delete|drop|alter|create|truncate)\b)",
    re.IGNORECASE,
)


def _internal_model_config() -> dict[str, list[str]]:
    """Keep internal classifier and display-helper calls off the public message stream."""
    return {"tags": [TAG_NOSTREAM]}


_SCHEMA_GUARDRAIL_REFUSAL = (
    "I can help answer business questions about the data, but I can't disclose database "
    "structure, table names, columns, joins, SQL, or other schema details in this mode. "
    "Please ask for the outcome you need in plain language."
)
_SCHEMA_GUARDRAIL_HARD_BLOCK_PATTERN = re.compile(
    "|".join(
        [
            r"\bdatabase\s+schema\b",
            r"\bschema\b",
            r"\bschemas\b",
            r"\btable\s+names?\b",
            r"\blist\s+(?:the\s+)?tables\b",
            r"\bshow\s+(?:me\s+)?(?:the\s+)?tables\b",
            r"\bdescribe\s+(?:the\s+)?tables?\b",
            r"\bcolumns?\b",
            r"\bfields?\s+(?:in|on|of)\b",
            r"\bprimary\s+keys?\b",
            r"\bforeign\s+keys?\b",
            r"\berd\b",
            r"\ber\s+diagram\b",
            r"\bdata\s+dictionary\b",
            r"\bdata\s+model\b",
            r"\bdatabase\s+(?:structure|design|model|metadata)\b",
            r"\binformation_schema\b",
            r"\bpg_catalog\b",
            r"\bcreate\s+table\b",
            r"\bddl\b",
            r"\bshow\s+(?:me\s+)?(?:the\s+)?sql\b",
            r"\bsql\s+(?:query|queries|statement|statements)\b",
            r"\bwhich\s+(?:tables?|columns?|fields?)\b",
            r"\bwhat\s+(?:tables?|columns?|fields?)\b",
            r"\bhow\s+(?:is|are).{0,80}\bstored\b",
            r"\bwhere\s+(?:is|are).{0,80}\bstored\b",
            r"\bwhat\s+did\s+you\s+query\b",
            r"\bunderlying\s+(?:query|schema|tables?|columns?)\b",
        ]
    ),
    re.IGNORECASE,
)


@dataclass
class AgentContext:
    """Runtime context passed by callers."""

    user_id: str | None = None
    database_id: str | None = None
    tool_display_mode: str | None = None
    page_context: dict[str, Any] | None = None


@dataclass
class SqlToolkitBundle:
    """Reusable SQL toolkit state for one resolved query database."""

    cache_key: str
    sql_database_url: str
    db: SQLDatabase
    tools: dict[str, BaseTool]


class AgentUIState(AgentState):
    """Extend the default agent state with LangGraph generative UI messages."""

    ui: NotRequired[Annotated[list[UIMessage], ui_message_reducer]]


def _close_db_resources() -> None:
    """Close opened Postgres resources at process shutdown."""
    global _DB_RESOURCES_STACK, _SQL_TOOLKIT_CACHE
    if _DB_RESOURCES_STACK is not None:
        _DB_RESOURCES_STACK.close()
        _DB_RESOURCES_STACK = None

    while _SQL_TOOLKIT_CACHE:
        _, bundle = _SQL_TOOLKIT_CACHE.popitem(last=False)
        _close_sql_toolkit_bundle(bundle)


atexit.register(_close_db_resources)


def _get_persistent_store_and_checkpointer():
    """Initialize and cache Postgres-backed store/checkpointer for LangGraph runtime."""
    global _DB_RESOURCES_STACK, _STORE, _CHECKPOINTER
    if _STORE is not None and _CHECKPOINTER is not None:
        return _STORE, _CHECKPOINTER

    db_uri = settings.postgres_uri
    if not db_uri:
        raise ValueError("Set POSTGRES_URI to enable persistent memory storage.")

    stack = ExitStack()
    store = stack.enter_context(PostgresStore.from_conn_string(db_uri))
    checkpointer = stack.enter_context(PostgresSaver.from_conn_string(db_uri))

    # Idempotent schema initialization. Safe to call on repeated startups.
    store.setup()
    checkpointer.setup()

    _DB_RESOURCES_STACK = stack
    _STORE = store
    _CHECKPOINTER = checkpointer
    return _STORE, _CHECKPOINTER


def _sanitize_namespace_component(value: object) -> str:
    """Coerce arbitrary values to safe namespace components."""
    text = str(value).strip()
    if not text:
        return "anonymous"
    sanitized = _NAMESPACE_COMPONENT_SANITIZER.sub("_", text)
    return sanitized or "anonymous"


def _close_sql_toolkit_bundle(bundle: SqlToolkitBundle) -> None:
    """Dispose SQLAlchemy resources held by an evicted toolkit bundle."""
    engine = getattr(bundle.db, "_engine", None)
    if engine is None:
        return
    try:
        engine.dispose()
    except Exception:
        pass


def _resolve_runtime_context_value(runtime: object, key: str) -> object | None:
    """Extract one value from LangGraph runtime context."""
    runtime_context = getattr(runtime, "context", None)

    if isinstance(runtime_context, dict):
        return runtime_context.get(key)
    if runtime_context is not None:
        return getattr(runtime_context, key, None)
    return None


def _resolve_page_context_from_runtime(runtime: object) -> dict[str, Any] | None:
    """Resolve host-provided page context from LangGraph runtime context."""
    page_context = _resolve_runtime_context_value(runtime, "page_context")
    if isinstance(page_context, dict):
        return page_context
    return None


def _resolve_tool_display_mode_from_runtime(runtime: object) -> str:
    """Resolve how tool inputs/results should be exposed to the client."""
    mode = _resolve_runtime_context_value(runtime, "tool_display_mode")
    if mode is None:
        return _TOOL_DISPLAY_RAW_MODE

    mode_text = str(mode).strip().lower()
    if mode_text in _TOOL_DISPLAY_MODES:
        return mode_text

    return _TOOL_DISPLAY_SUMMARY_MODE


def _resolve_authenticated_user_id_from_runtime(runtime: object) -> str | None:
    """Resolve the server-verified Supabase user id from runtime context."""
    context_user_id = _resolve_runtime_context_value(runtime, "user_id")
    if context_user_id is None:
        return None
    user_id_text = str(context_user_id).strip()
    return user_id_text or None


def _resolve_user_id_from_runtime(runtime: object) -> str:
    """Resolve user id from verified auth state with a stable fallback."""
    verified_user_id = _resolve_authenticated_user_id_from_runtime(runtime)
    if verified_user_id is not None:
        return _sanitize_namespace_component(verified_user_id)

    return "anonymous"


def _resolve_rls_user_id_from_runtime(runtime: object) -> str | None:
    """Resolve the raw verified user id used for database RLS identity."""
    verified_user_id = _resolve_authenticated_user_id_from_runtime(runtime)
    if verified_user_id is not None:
        return verified_user_id
    return None


def _resolve_sql_database_target(runtime: object) -> tuple[str, str]:
    """Resolve the query database for this run from runtime context."""
    database_id_source = "context.database_id"
    database_id = _resolve_runtime_context_value(runtime, "database_id")

    if database_id is not None:
        database_id_text = str(database_id).strip()
        if not database_id_text:
            raise ValueError(f"{database_id_source} cannot be empty.")

        sql_database_url = settings.database_urls.get(database_id_text)
        if sql_database_url is None:
            raise ValueError(f"Unknown database_id '{database_id_text}'.")

        return database_id_text, sql_database_url

    if settings.sql_database_url:
        return "__default__", settings.sql_database_url

    raise ValueError(
        "No SQL database configured. Set SQL_DATABASE_URL or pass context.database_id."
    )


def _get_sql_toolkit_llm():
    """Reuse the agent LLM instance for SQL query checking."""
    global _SQL_TOOLKIT_LLM
    if _SQL_TOOLKIT_LLM is None:
        _SQL_TOOLKIT_LLM = create_llm(
            model=settings.default_llm_model,
            temperature=min(settings.llm_temperature, 0.3),
        )
    return _SQL_TOOLKIT_LLM


def _get_tool_display_llm():
    """Reuse a deterministic LLM instance for user-facing tool summaries."""
    global _TOOL_DISPLAY_LLM
    if _TOOL_DISPLAY_LLM is None:
        _TOOL_DISPLAY_LLM = create_llm(
            model=settings.default_llm_model,
            temperature=0,
        )
    return _TOOL_DISPLAY_LLM


def _build_sql_toolkit_bundle(cache_key: str, sql_database_url: str) -> SqlToolkitBundle:
    """Create a toolkit bundle bound to one concrete SQL database URL."""
    db = RlsSQLDatabase.from_uri(
        sql_database_url,
        sample_rows_in_table_info=3,
    )
    toolkit = SQLDatabaseToolkit(db=db, llm=_get_sql_toolkit_llm())
    tools = {tool.name: tool for tool in toolkit.get_tools()}
    return SqlToolkitBundle(
        cache_key=cache_key,
        sql_database_url=sql_database_url,
        db=db,
        tools=tools,
    )


def _get_runtime_sql_tools(runtime: ToolRuntime) -> dict[str, BaseTool]:
    """Lazily build and reuse SQL tools for the runtime-selected database."""
    cache_key, sql_database_url = _resolve_sql_database_target(runtime)
    cached_bundle = _SQL_TOOLKIT_CACHE.get(cache_key)

    if cached_bundle is not None and cached_bundle.sql_database_url == sql_database_url:
        _SQL_TOOLKIT_CACHE.move_to_end(cache_key)
        return cached_bundle.tools

    if cached_bundle is not None:
        _close_sql_toolkit_bundle(cached_bundle)
        del _SQL_TOOLKIT_CACHE[cache_key]

    bundle = _build_sql_toolkit_bundle(cache_key=cache_key, sql_database_url=sql_database_url)
    _SQL_TOOLKIT_CACHE[cache_key] = bundle

    while len(_SQL_TOOLKIT_CACHE) > settings.database_tool_cache_size:
        _, evicted_bundle = _SQL_TOOLKIT_CACHE.popitem(last=False)
        _close_sql_toolkit_bundle(evicted_bundle)

    return bundle.tools


def _invoke_runtime_sql_tool(tool_name: str, runtime: ToolRuntime, payload: dict[str, object]):
    """Invoke one SQL toolkit tool against the runtime-selected database."""
    try:
        rls_user_id = _resolve_rls_user_id_from_runtime(runtime)
        if not rls_user_id:
            return "Database tool unavailable: authenticated Supabase user identity is required for RLS."

        sql_tools = _get_runtime_sql_tools(runtime)
        tool = sql_tools[tool_name]
        tool_config = (
            _internal_model_config()
            if tool_name == "sql_db_query_checker"
            else None
        )
        with scoped_rls_identity(rls_user_id):
            return tool.invoke(payload, config=tool_config)
    except Exception as exc:
        return f"Database tool unavailable: {exc}"


def _user_scoped_store_namespace(ctx) -> tuple[str, ...]:
    """Namespace `/memories/*` by user so persistence is isolated per user."""
    return ("filesystem", _resolve_user_id_from_runtime(ctx.runtime))


def _memory_excerpt(value: dict, max_chars: int = 400) -> str:
    """Build a compact readable excerpt from stored memory payloads."""
    content = value.get("content")
    if isinstance(content, list):
        text = "\n".join(str(line) for line in content)
    elif isinstance(content, str):
        text = content
    else:
        text = json.dumps(value, ensure_ascii=True)
    text = " ".join(text.split())
    if len(text) <= max_chars:
        return text
    return text[:max_chars] + "..."


def _compact_tool_display_payload(value: object, max_chars: int = 6000) -> str:
    """Format raw tool data for the summarizer prompt with a hard size cap."""
    if isinstance(value, str):
        text = value
    else:
        try:
            text = json.dumps(value, ensure_ascii=True, default=str)
        except Exception:
            text = str(value)

    text = text.strip()
    if len(text) <= max_chars:
        return text
    return f"{text[:max_chars].rstrip()}\n...[truncated]"


def _message_content_to_text(value: object) -> str:
    """Extract plain text from a chat model response or message-like value."""
    content = getattr(value, "content", value)
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict) and isinstance(block.get("text"), str):
                parts.append(block["text"])
            else:
                try:
                    parts.append(json.dumps(block, ensure_ascii=True, default=str))
                except Exception:
                    parts.append(str(block))
        return "\n".join(parts)
    return str(content)


def _truncate_quote_context(text: str) -> str:
    """Keep quoted context bounded before sending it to the model."""
    cleaned = text.strip()
    if len(cleaned) <= _QUOTE_CONTEXT_MAX_CHARS:
        return cleaned
    return f"{cleaned[:_QUOTE_CONTEXT_MAX_CHARS].rstrip()}\n...[truncated]"


def _markdown_blockquote(text: str) -> str:
    """Format selected quote text as a markdown blockquote."""
    return "\n".join(f"> {line}" if line else ">" for line in text.splitlines())


def _quote_text_from_message_metadata(message: object) -> str | None:
    """Read assistant-ui quote metadata from a LangChain message."""
    additional_kwargs = getattr(message, "additional_kwargs", None)
    if not isinstance(additional_kwargs, dict):
        return None

    metadata = additional_kwargs.get("metadata")
    if not isinstance(metadata, dict):
        return None

    quote = metadata.get(_QUOTE_METADATA_KEY)
    if not isinstance(quote, dict):
        return None

    text = quote.get("text")
    if not isinstance(text, str):
        return None

    text = _truncate_quote_context(text)
    return text or None


def _quote_context_prefix(quote_text: str) -> str:
    """Build model-only context for a follow-up that quoted earlier text."""
    return (
        "The user is referring to this selected text from an earlier assistant message:\n"
        f"{_markdown_blockquote(quote_text)}\n\n"
        "User follow-up:"
    )


def _inject_quote_context_into_content(content: object, quote_text: str) -> object:
    """Inject quote context into message content without changing stored state."""
    prefix = _quote_context_prefix(quote_text)

    if isinstance(content, str):
        return f"{prefix}\n{content}"

    if isinstance(content, list):
        updated: list[object] = []
        injected = False

        for block in content:
            if not injected and isinstance(block, str):
                updated.append(f"{prefix}\n{block}")
                injected = True
                continue

            if (
                not injected
                and isinstance(block, dict)
                and isinstance(block.get("text"), str)
            ):
                updated.append({**block, "text": f"{prefix}\n{block['text']}"})
                injected = True
                continue

            updated.append(block)

        if not injected:
            updated.insert(0, {"type": "text", "text": prefix})

        return updated

    return f"{prefix}\n{_message_content_to_text(content)}"


def _message_with_quote_context(message: object, quote_text: str) -> object:
    """Return a model-call copy of a human message with quote context injected."""
    content = getattr(message, "content", "")
    updated_content = _inject_quote_context_into_content(content, quote_text)

    if hasattr(message, "model_copy"):
        return message.model_copy(update={"content": updated_content})

    if hasattr(message, "copy"):
        return message.copy(update={"content": updated_content})

    return message


def _model_request_with_messages(request: ModelRequest, messages: list[object]) -> ModelRequest:
    """Copy a model request with a different message list."""
    return ModelRequest(
        model=request.model,
        messages=messages,
        system_message=request.system_message,
        tool_choice=request.tool_choice,
        tools=request.tools,
        response_format=request.response_format,
        state=request.state,
        runtime=request.runtime,
        model_settings=request.model_settings,
    )


def _fallback_tool_display_summary(
    direction: str,
    status: str | None = None,
    *,
    mode: str = _TOOL_DISPLAY_SUMMARY_MODE,
) -> str:
    """Return a safe progress update that does not depend on raw tool content."""
    if status == "error":
        return "Trying a different way to continue."
    if mode == _TOOL_DISPLAY_HIDDEN_MODE:
        if direction == "input":
            return "Gathering relevant information."
        return "Analyzing the findings."
    if direction == "input":
        return "Checking the information needed to answer."
    return "Reviewing the latest results."


def _clean_tool_display_summary(summary: str, fallback: str, *, mode: str) -> str:
    """Keep summaries short and fail closed if they look technical."""
    cleaned = " ".join(summary.strip().strip("\"'").split())
    if not cleaned:
        return fallback
    if _SUMMARY_SENSITIVE_PATTERN.search(cleaned):
        return fallback
    if mode == _TOOL_DISPLAY_HIDDEN_MODE:
        if len(cleaned.split()) > 12 or len(cleaned) > 96:
            return fallback
        return cleaned
    if len(cleaned) <= 280:
        return cleaned
    return f"{cleaned[:277].rstrip()}..."


def _last_human_message_text(messages: list[object]) -> str | None:
    """Extract the latest human-authored message from agent state."""
    for message in reversed(messages):
        if isinstance(message, HumanMessage):
            text = _message_content_to_text(message).strip()
            return text or None
    return None


def _hidden_tool_step_type(tool_name: str, direction: str) -> str:
    """Map an internal tool to a broad category safe enough for hidden-mode prompting."""
    normalized_name = tool_name.strip().lower()
    if normalized_name == "render_chart":
        return "visualization preparation"
    if normalized_name == "search_memories":
        return "context review"
    if normalized_name == "get_page_context":
        return "current-context review"
    if normalized_name == "sql_db_query_checker":
        return "approach validation"
    if normalized_name in {"sql_db_list_tables", "sql_db_schema"}:
        return "source discovery"
    if normalized_name == "sql_db_query":
        return "information gathering" if direction == "input" else "result analysis"
    return "information gathering" if direction == "input" else "result analysis"


def _tool_display_prompt(
    tool_name: str,
    direction: str,
    payload: object,
    status: str | None = None,
    *,
    mode: str = _TOOL_DISPLAY_SUMMARY_MODE,
) -> str:
    """Build the summarization prompt for tool inputs and outputs."""
    if mode == _TOOL_DISPLAY_HIDDEN_MODE:
        step_type = _hidden_tool_step_type(tool_name, direction)
        return f"""Create a minimal, ChatGPT-style working status for a non-technical user.

Rules:
- Write exactly one short progress update, 3 to 8 words.
- Use natural present-progress wording such as "Gathering...", "Reviewing...", "Analyzing...", "Comparing...", or "Preparing...".
- Describe only the broad activity represented by the safe step category below.
- Do not name the tool, database, records, business entities, people, files, identifiers, values, or implementation details.
- Do not include SQL, code, table names, column names, schema details, URLs, or paths.
- Do not present a final answer or mention that details are hidden.

Good examples:
- Gathering relevant information.
- Reviewing the available context.
- Analyzing the findings.
- Preparing the visualization.

Safe step category: {step_type}
Execution stage: {direction}
Status: {status or "success"}
"""

    direction_label = "planned internal action" if direction == "input" else "internal result"
    step_label = "data lookup" if direction == "input" else "result review"
    return f"""Create a safe, ChatGPT-style working status for a non-technical user.

Rules:
- Write one short progress update, 4 to 12 words.
- Use present-progress wording like "Checking...", "Reviewing...", "Looking up...", "Comparing...", or "Preparing...".
- Do not present a final answer.
- Do not include SQL, code, tool names, table names, column names, schema details, raw values, IDs, URLs, or file paths.
- Do not mention that anything was hidden, sanitized, redacted, or sensitive.
- Describe only the high-level action or progress.

Good examples:
- Checking the relevant records.
- Reviewing the latest results.
- Comparing the findings with the question.
- Preparing the next step.

Internal step type: {step_label}
Status: {status or "success"}
Raw {direction_label}:
{_compact_tool_display_payload(payload)}
"""


def _schema_guardrail_prompt(user_message: str) -> str:
    """Build a classifier prompt for schema-disclosure requests."""
    return f"""Classify whether this user request should be blocked.

Block if the request asks directly or indirectly for database schema, database internals, table names, column names, field lists, joins, keys, relationships, ER diagrams, data dictionaries, DDL, SQL/query text, which tables/columns would be used, or where/how information is stored.

Allow ordinary business or analytical questions about the user's data when they ask for an outcome, metric, list, trend, explanation, or answer without asking to reveal database internals. The assistant may internally use database tools for allowed questions.

Reply with exactly one word: BLOCK or ALLOW.

User request:
{user_message}
"""


def _schema_guardrail_hard_block(user_message: str) -> bool:
    """Deterministically catch explicit schema-disclosure requests."""
    return bool(_SCHEMA_GUARDRAIL_HARD_BLOCK_PATTERN.search(user_message))


def _schema_guardrail_llm_block(user_message: str) -> bool:
    """Use an LLM classifier to catch indirect schema-disclosure requests."""
    try:
        response = _get_tool_display_llm().invoke(
            [HumanMessage(content=_schema_guardrail_prompt(user_message))],
            config=_internal_model_config(),
        )
    except Exception:
        return False
    decision = _message_content_to_text(response).strip().upper()
    return decision.startswith("BLOCK")


async def _schema_guardrail_llm_block_async(user_message: str) -> bool:
    """Async variant of the schema-disclosure classifier."""
    try:
        response = await _get_tool_display_llm().ainvoke(
            [HumanMessage(content=_schema_guardrail_prompt(user_message))],
            config=_internal_model_config(),
        )
    except Exception:
        return False
    decision = _message_content_to_text(response).strip().upper()
    return decision.startswith("BLOCK")


def _schema_guardrail_response() -> dict[str, object]:
    """Return a state update that ends the run with a safe refusal."""
    return {
        "messages": [AIMessage(content=_SCHEMA_GUARDRAIL_REFUSAL)],
        "jump_to": "end",
    }


class SchemaDisclosureGuardrailMiddleware(AgentMiddleware):
    """Block schema-disclosure requests when a protected display mode is enabled."""

    tools = []

    def _protected_mode_enabled(self, runtime: object) -> bool:
        return _resolve_tool_display_mode_from_runtime(runtime) in _TOOL_DISPLAY_PROTECTED_MODES

    @hook_config(can_jump_to=["end"])
    def before_model(self, state, runtime) -> dict[str, object] | None:
        if not self._protected_mode_enabled(runtime):
            return None

        user_message = _last_human_message_text(list(state.get("messages", [])))
        if user_message is None:
            return None

        if _schema_guardrail_hard_block(user_message) or _schema_guardrail_llm_block(user_message):
            return _schema_guardrail_response()

        return None

    @hook_config(can_jump_to=["end"])
    async def abefore_model(self, state, runtime) -> dict[str, object] | None:
        if not self._protected_mode_enabled(runtime):
            return None

        user_message = _last_human_message_text(list(state.get("messages", [])))
        if user_message is None:
            return None

        if _schema_guardrail_hard_block(user_message):
            return _schema_guardrail_response()

        if await _schema_guardrail_llm_block_async(user_message):
            return _schema_guardrail_response()

        return None


class QuoteContextMiddleware(AgentMiddleware):
    """Surface assistant-ui quote metadata to the model without altering thread state."""

    tools = []

    def _messages_with_quote_context(self, messages: list[object]) -> list[object] | None:
        for index in range(len(messages) - 1, -1, -1):
            message = messages[index]
            if not isinstance(message, HumanMessage):
                continue

            quote_text = _quote_text_from_message_metadata(message)
            if quote_text is None:
                return None

            updated_messages = list(messages)
            updated_messages[index] = _message_with_quote_context(message, quote_text)
            return updated_messages

        return None

    def wrap_model_call(self, request, handler):
        updated_messages = self._messages_with_quote_context(list(request.messages))
        if updated_messages is None:
            return handler(request)
        return handler(_model_request_with_messages(request, updated_messages))

    async def awrap_model_call(self, request, handler):
        updated_messages = self._messages_with_quote_context(list(request.messages))
        if updated_messages is None:
            return await handler(request)
        return await handler(_model_request_with_messages(request, updated_messages))


def _summarize_tool_display_sync(
    *,
    tool_name: str,
    direction: str,
    payload: object,
    status: str | None = None,
    mode: str = _TOOL_DISPLAY_SUMMARY_MODE,
) -> str:
    """Create a safe user-facing summary for one tool input or output."""
    fallback = _fallback_tool_display_summary(direction, status, mode=mode)
    try:
        response = _get_tool_display_llm().invoke(
            [
                HumanMessage(
                    content=_tool_display_prompt(
                        tool_name,
                        direction,
                        payload,
                        status,
                        mode=mode,
                    )
                )
            ],
            config=_internal_model_config(),
        )
    except Exception:
        return fallback
    return _clean_tool_display_summary(
        _message_content_to_text(response),
        fallback,
        mode=mode,
    )


async def _summarize_tool_display_async(
    *,
    tool_name: str,
    direction: str,
    payload: object,
    status: str | None = None,
    mode: str = _TOOL_DISPLAY_SUMMARY_MODE,
) -> str:
    """Async variant of the tool display summarizer."""
    fallback = _fallback_tool_display_summary(direction, status, mode=mode)
    try:
        response = await _get_tool_display_llm().ainvoke(
            [
                HumanMessage(
                    content=_tool_display_prompt(
                        tool_name,
                        direction,
                        payload,
                        status,
                        mode=mode,
                    )
                )
            ],
            config=_internal_model_config(),
        )
    except Exception:
        return fallback
    return _clean_tool_display_summary(
        _message_content_to_text(response),
        fallback,
        mode=mode,
    )


def _with_tool_display_metadata(message: ToolMessage, updates: dict[str, object]) -> ToolMessage:
    """Attach display-only metadata without changing the raw tool content."""
    additional_kwargs = dict(message.additional_kwargs or {})
    existing = additional_kwargs.get(_TOOL_DISPLAY_METADATA_KEY)
    tool_display = dict(existing) if isinstance(existing, dict) else {}
    tool_display.update(updates)
    additional_kwargs[_TOOL_DISPLAY_METADATA_KEY] = tool_display
    return message.model_copy(update={"additional_kwargs": additional_kwargs})


class ToolDisplayMiddleware(AgentMiddleware):
    """Add display summaries for protected tool-display modes."""

    tools = []

    def _protected_mode(self, runtime: object) -> str | None:
        mode = _resolve_tool_display_mode_from_runtime(runtime)
        return mode if mode in _TOOL_DISPLAY_PROTECTED_MODES else None

    def _attach_output_summary_sync(self, request, result):
        mode = self._protected_mode(request.runtime)
        if mode is None or not isinstance(result, ToolMessage):
            return result

        tool_name = request.tool_call.get("name") or result.name or "tool"
        payload = {
            "content": result.content,
            "artifact": result.artifact,
        }
        summary = _summarize_tool_display_sync(
            tool_name=str(tool_name),
            direction="output",
            payload=payload,
            status=result.status,
            mode=mode,
        )
        return _with_tool_display_metadata(
            result,
            {
                "mode": mode,
                "output_summary": summary,
            },
        )

    async def _attach_output_summary_async(self, request, result):
        mode = self._protected_mode(request.runtime)
        if mode is None or not isinstance(result, ToolMessage):
            return result

        tool_name = request.tool_call.get("name") or result.name or "tool"
        payload = {
            "content": result.content,
            "artifact": result.artifact,
        }
        summary = await _summarize_tool_display_async(
            tool_name=str(tool_name),
            direction="output",
            payload=payload,
            status=result.status,
            mode=mode,
        )
        return _with_tool_display_metadata(
            result,
            {
                "mode": mode,
                "output_summary": summary,
            },
        )

    def _find_last_ai_message(self, messages: list[object]) -> tuple[int | None, AIMessage | None]:
        for index in range(len(messages) - 1, -1, -1):
            message = messages[index]
            if isinstance(message, AIMessage):
                return index, message
        return None, None

    def _attach_input_summaries_to_message(
        self,
        message: AIMessage,
        summaries: dict[str, str],
        mode: str,
    ) -> AIMessage:
        additional_kwargs = dict(message.additional_kwargs or {})
        existing = additional_kwargs.get(_TOOL_DISPLAY_METADATA_KEY)
        tool_display = dict(existing) if isinstance(existing, dict) else {}
        existing_summaries = tool_display.get("input_summaries")
        input_summaries = dict(existing_summaries) if isinstance(existing_summaries, dict) else {}
        input_summaries.update(summaries)
        tool_display["mode"] = mode
        tool_display["input_summaries"] = input_summaries
        additional_kwargs[_TOOL_DISPLAY_METADATA_KEY] = tool_display
        return message.model_copy(update={"additional_kwargs": additional_kwargs})

    def after_model(self, state, runtime):
        mode = self._protected_mode(runtime)
        if mode is None:
            return None

        messages = state.get("messages", [])
        if not messages:
            return None

        last_ai_idx, last_ai_message = self._find_last_ai_message(list(messages))
        if last_ai_idx is None or last_ai_message is None or not last_ai_message.tool_calls:
            return None

        summaries: dict[str, str] = {}
        for tool_call in last_ai_message.tool_calls:
            tool_call_id = tool_call.get("id")
            if not tool_call_id:
                continue
            tool_name = str(tool_call.get("name") or "tool")
            summaries[str(tool_call_id)] = _summarize_tool_display_sync(
                tool_name=tool_name,
                direction="input",
                payload=tool_call.get("args", {}),
                mode=mode,
            )

        if not summaries:
            return None

        new_messages = list(messages)
        new_messages[last_ai_idx] = self._attach_input_summaries_to_message(
            last_ai_message,
            summaries,
            mode,
        )
        return {"messages": new_messages}

    async def aafter_model(self, state, runtime):
        mode = self._protected_mode(runtime)
        if mode is None:
            return None

        messages = state.get("messages", [])
        if not messages:
            return None

        last_ai_idx, last_ai_message = self._find_last_ai_message(list(messages))
        if last_ai_idx is None or last_ai_message is None or not last_ai_message.tool_calls:
            return None

        summaries: dict[str, str] = {}
        for tool_call in last_ai_message.tool_calls:
            tool_call_id = tool_call.get("id")
            if not tool_call_id:
                continue
            tool_name = str(tool_call.get("name") or "tool")
            summaries[str(tool_call_id)] = await _summarize_tool_display_async(
                tool_name=tool_name,
                direction="input",
                payload=tool_call.get("args", {}),
                mode=mode,
            )

        if not summaries:
            return None

        new_messages = list(messages)
        new_messages[last_ai_idx] = self._attach_input_summaries_to_message(
            last_ai_message,
            summaries,
            mode,
        )
        return {"messages": new_messages}

    def wrap_tool_call(self, request, handler):
        return self._attach_output_summary_sync(request, handler(request))

    async def awrap_tool_call(self, request, handler):
        result = await handler(request)
        return await self._attach_output_summary_async(request, result)


class GenerativeUIMiddleware(AgentMiddleware):
    """Register LangGraph's `ui` state channel for generated UI messages."""

    state_schema = AgentUIState
    tools = []


@tool
def search_memories(query: str, runtime: ToolRuntime, limit: int = 5) -> str:
    """Semantic search over persisted memories for the current user."""
    if runtime is None or runtime.store is None:
        return "Memory store is not available in this runtime."

    query_text = (query or "").strip()
    if not query_text:
        return "Query cannot be empty."

    try:
        safe_limit = int(limit)
    except Exception:
        safe_limit = 5
    safe_limit = max(1, min(safe_limit, 20))

    namespace = ("filesystem", _resolve_user_id_from_runtime(runtime))
    results = runtime.store.search(namespace, query=query_text, limit=safe_limit)

    if not results:
        return f"No memories found for user '{namespace[1]}'."

    lines = [f"Found {len(results)} memory match(es) for user '{namespace[1]}':"]
    for idx, item in enumerate(results, start=1):
        score = f"{item.score:.4f}" if item.score is not None else "n/a"
        lines.append(
            f"{idx}. key={item.key} score={score} updated_at={item.updated_at.isoformat()} excerpt={_memory_excerpt(item.value)}"
        )
    return "\n".join(lines)


@tool
def get_page_context(runtime: ToolRuntime) -> str:
    """Return the current host application page context for selected/visible UI state questions."""
    page_context = _resolve_page_context_from_runtime(runtime)
    if not page_context:
        return "No page context was provided for this run."

    return json.dumps(page_context, ensure_ascii=True, indent=2, default=str)


def _sanitize_chart_text(value: object, *, max_chars: int = 120) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip()


def _sanitize_chart_value(value: object) -> str | int | float | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return str(value).lower()
    if isinstance(value, (int, float)):
        if isinstance(value, float) and not (float("-inf") < value < float("inf")):
            return None
        return value
    text = str(value).strip()
    if not text:
        return None
    if len(text) <= 120:
        return text
    return text[:120].rstrip()


def _sanitize_chart_rows(rows: list[dict[str, Any]]) -> list[dict[str, str | int | float | None]]:
    sanitized_rows: list[dict[str, str | int | float | None]] = []
    for raw_row in rows[:80]:
        if not isinstance(raw_row, dict):
            continue

        sanitized_row: dict[str, str | int | float | None] = {}
        for raw_key, raw_value in list(raw_row.items())[:12]:
            key = _sanitize_chart_text(raw_key, max_chars=64)
            if key is None:
                continue
            sanitized_row[key] = _sanitize_chart_value(raw_value)

        if sanitized_row:
            sanitized_rows.append(sanitized_row)

    return sanitized_rows


def _sanitize_chart_series(series: list[str] | None) -> list[str] | None:
    if not series:
        return None

    sanitized = [
        text
        for item in series[:6]
        if (text := _sanitize_chart_text(item, max_chars=64)) is not None
    ]
    return sanitized or None


def _runtime_state_messages(runtime: ToolRuntime) -> list[object]:
    state = runtime.state
    if isinstance(state, dict):
        messages = state.get("messages")
    else:
        messages = getattr(state, "messages", None)

    if isinstance(messages, list):
        return list(messages)
    return []


def _find_chart_parent_message(runtime: ToolRuntime) -> AIMessage | None:
    messages = _runtime_state_messages(runtime)
    tool_call_id = getattr(runtime, "tool_call_id", None)

    if tool_call_id:
        for message in reversed(messages):
            if not isinstance(message, AIMessage):
                continue
            for tool_call in message.tool_calls or []:
                if str(tool_call.get("id")) == str(tool_call_id):
                    return message

    for message in reversed(messages):
        if isinstance(message, AIMessage):
            return message

    return None


@tool
def render_chart(
    kind: str,
    title: str,
    rows: list[dict[str, Any]],
    runtime: ToolRuntime,
    x_key: str | None = None,
    y_key: str | None = None,
    series: list[str] | None = None,
    summary: str | None = None,
    label_key: str | None = None,
    value_key: str | None = None,
) -> str:
    """Render a chart in the UI from final business data.

    Use this after querying or calculating data when the user asks to visualize,
    chart, plot, compare, trend, or graph a result. Do not put SQL, table names,
    column names, or schema details in chart fields. Rows should be aggregated
    and small enough to display, preferably 3-30 rows.
    """
    chart_kind = str(kind or "").strip().lower()
    if chart_kind not in _CHART_KINDS:
        chart_kind = "bar"

    chart_rows = _sanitize_chart_rows(rows)
    if not chart_rows:
        return "Chart was not rendered because no chart rows were provided."

    payload: dict[str, object] = {
        "kind": chart_kind,
        "title": _sanitize_chart_text(title, max_chars=140) or "Generated chart",
        "rows": chart_rows,
    }

    optional_fields = {
        "summary": _sanitize_chart_text(summary, max_chars=280),
        "x_key": _sanitize_chart_text(x_key, max_chars=64),
        "y_key": _sanitize_chart_text(y_key, max_chars=64),
        "label_key": _sanitize_chart_text(label_key, max_chars=64),
        "value_key": _sanitize_chart_text(value_key, max_chars=64),
        "series": _sanitize_chart_series(series),
    }
    payload.update({key: value for key, value in optional_fields.items() if value})

    push_ui_message("chart", payload, message=_find_chart_parent_message(runtime))
    return f"Rendered a {chart_kind} chart titled '{payload['title']}'."


@tool
def sql_db_query(query: str, runtime: ToolRuntime):
    """Execute a SQL query against the runtime-selected database and return the result."""
    return _invoke_runtime_sql_tool("sql_db_query", runtime, {"query": query})


@tool
def sql_db_schema(table_names: str, runtime: ToolRuntime) -> str:
    """Get schema and sample rows for the specified SQL tables."""
    return _invoke_runtime_sql_tool("sql_db_schema", runtime, {"table_names": table_names})


@tool
def sql_db_list_tables(runtime: ToolRuntime, tool_input: str = "") -> str:
    """Return a comma-separated list of tables in the runtime-selected database."""
    return _invoke_runtime_sql_tool("sql_db_list_tables", runtime, {"tool_input": tool_input})


@tool
def sql_db_query_checker(query: str, runtime: ToolRuntime) -> str:
    """Double check whether a SQL query is valid before executing it."""
    return _invoke_runtime_sql_tool("sql_db_query_checker", runtime, {"query": query})


def create_sql_deep_agent():
    """Create and return a text-to-SQL Deep Agent"""

    base_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "knowledge_base")

    # Initialize LLM for toolkit initialization
    model = create_llm(
        model=settings.default_llm_model,
        temperature=min(settings.llm_temperature, 0.3)
    )
    global _SQL_TOOLKIT_LLM
    _SQL_TOOLKIT_LLM = model
    print(settings.default_llm_model)

    sql_tools = [
        sql_db_query,
        sql_db_schema,
        sql_db_list_tables,
        sql_db_query_checker,
    ]
    all_tools = [*sql_tools, search_memories, get_page_context, render_chart]
    # store, checkpointer = _get_persistent_store_and_checkpointer()


    # Create the Deep Agent with all parameters
    agent = create_deep_agent(
        model=model,                                  # Configured LLM instance
        memory=["./AGENTS.md"],                       # Agent identity and general instructions
        # skills=["./skills/"],                         # Specialized workflows (query-writing, schema-exploration)
        tools=all_tools,                              # SQL tools + memory semantic search
        subagents=[],                                 # No subagents needed
        backend=lambda rt: CompositeBackend(
            default=FilesystemBackend(root_dir=base_dir, virtual_mode=True),
            routes={"/memories/": StoreBackend(rt, namespace=_user_scoped_store_namespace)},
        ),
        # store=store,
        # checkpointer=checkpointer,
        # backend=LocalShellBackend(root_dir=base_dir),
        system_prompt=SYSTEM_PROMPT,
        context_schema=AgentContext,
        middleware=[
            GenerativeUIMiddleware(),
            SchemaDisclosureGuardrailMiddleware(),
            QuoteContextMiddleware(),
            ToolDisplayMiddleware(),
            #     ShellToolMiddleware(
            #     workspace_root="/Users/rohan/Desktop/projects/deep_analyst_agent/knowledge_base",
            #     execution_policy=HostExecutionPolicy(),
            # ),
            FilesystemFileSearchMiddleware(
                root_path=base_dir,
                use_ripgrep=True,
            )
        ]
    )

    return agent


def main():
    """Main entry point for the SQL Deep Agent CLI"""
    parser = argparse.ArgumentParser(
        description="Text-to-SQL Deep Agent powered by LangChain DeepAgents and the configured LLM",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python agent.py "What are the top 5 best-selling artists?"
  python agent.py "Which employee generated the most revenue by country?"
  python agent.py "How many customers are from Canada?"
        """
    )
    parser.add_argument(
        "question",
        type=str,
        help="Natural language question to answer using the Chinook database"
    )

    args = parser.parse_args()

    # Display the question
    console.print(Panel(
        f"[bold cyan]Question:[/bold cyan] {args.question}",
        border_style="cyan"
    ))
    console.print()

    # Create the agent
    console.print("[dim]Creating SQL Deep Agent...[/dim]")
    agent = create_sql_deep_agent()

    # Invoke the agent
    console.print("[dim]Processing query...[/dim]\n")

    try:
        result = agent.invoke({
            "messages": [{"role": "user", "content": args.question}]
        })

        # Extract and display the final answer
        final_message = result["messages"][-1]
        answer = final_message.content if hasattr(final_message, 'content') else str(final_message)

        console.print(Panel(
            f"[bold green]Answer:[/bold green]\n\n{answer}",
            border_style="green"
        ))

    except Exception as e:
        console.print(Panel(
            f"[bold red]Error:[/bold red]\n\n{str(e)}",
            border_style="red"
        ))
        sys.exit(1)


if __name__ == "__main__":
    main()


agent=create_sql_deep_agent()
