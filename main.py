import os
import sys
import argparse
import atexit
import hashlib
import json
import re
from collections import OrderedDict
from dataclasses import dataclass
from contextlib import ExitStack
from dotenv import load_dotenv
from langchain_community.utilities import SQLDatabase
from langchain_community.agent_toolkits import SQLDatabaseToolkit
from langchain.tools import ToolRuntime, tool
from langchain_core.tools import BaseTool
from deepagents import create_deep_agent
from deepagents.backends import CompositeBackend, FilesystemBackend, StoreBackend
from langgraph.store.postgres import PostgresStore
from langgraph.checkpoint.postgres import PostgresSaver
from llm_factory import create_llm
from rls_sql_database import RlsSQLDatabase, scoped_rls_identity
from settings import normalize_sql_database_url, settings
from rich.console import Console
from rich.panel import Panel
from langchain.agents.middleware import FilesystemFileSearchMiddleware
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
_NAMESPACE_COMPONENT_SANITIZER = re.compile(r"[^A-Za-z0-9\\-_.@+:~]")


@dataclass
class AgentContext:
    """Runtime context passed by callers."""

    user_id: str | None = None
    database_id: str | None = None


@dataclass
class SqlToolkitBundle:
    """Reusable SQL toolkit state for one resolved query database."""

    cache_key: str
    sql_database_url: str
    db: SQLDatabase
    tools: dict[str, BaseTool]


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


def _resolve_runtime_configurable(runtime: object) -> dict[str, object]:
    """Extract LangGraph configurable values from runtime config."""
    runtime_config = getattr(runtime, "config", None)
    if not isinstance(runtime_config, dict):
        return {}

    configurable = runtime_config.get("configurable", {})
    if not isinstance(configurable, dict):
        return {}
    return configurable


def _resolve_runtime_context_value(runtime: object, key: str) -> object | None:
    """Extract one value from LangGraph runtime context."""
    runtime_context = getattr(runtime, "context", None)

    if isinstance(runtime_context, dict):
        return runtime_context.get(key)
    if runtime_context is not None:
        return getattr(runtime_context, key, None)
    return None


def _resolve_authenticated_user_id_from_runtime(runtime: object) -> str | None:
    """Resolve the server-verified Supabase user id from runtime context."""
    context_user_id = _resolve_runtime_context_value(runtime, "user_id")
    if context_user_id is not None:
        user_id_text = str(context_user_id).strip()
        return user_id_text or None

    configurable = _resolve_runtime_configurable(runtime)
    permissions = configurable.get("langgraph_auth_permissions")
    if not isinstance(permissions, (list, tuple, set)) or "supabase:authenticated" not in permissions:
        return None

    user_id = configurable.get("langgraph_auth_user_id")
    if user_id is None:
        return None

    user_id_text = str(user_id).strip()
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

    if database_id is None:
        configurable = _resolve_runtime_configurable(runtime)
        database_id = configurable.get("database_id")
        database_id_source = "configurable.database_id"

    if database_id is not None:
        database_id_text = str(database_id).strip()
        if not database_id_text:
            raise ValueError(f"{database_id_source} cannot be empty.")

        sql_database_url = settings.database_urls.get(database_id_text)
        if sql_database_url is None:
            raise ValueError(f"Unknown database_id '{database_id_text}'.")

        return database_id_text, sql_database_url

    configurable = _resolve_runtime_configurable(runtime)
    raw_sql_database_url = configurable.get("sql_database_url")
    normalized_sql_database_url = normalize_sql_database_url(raw_sql_database_url)
    if normalized_sql_database_url:
        hashed = hashlib.sha256(normalized_sql_database_url.encode("utf-8")).hexdigest()[:12]
        return f"url:{hashed}", normalized_sql_database_url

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
        with scoped_rls_identity(rls_user_id):
            return tool.invoke(payload)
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
    all_tools = [*sql_tools, search_memories]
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
