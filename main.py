import os
import sys
import argparse
import atexit
import json
import re
from dataclasses import dataclass
from contextlib import ExitStack
from dotenv import load_dotenv
from langchain_community.utilities import SQLDatabase
from langchain_community.agent_toolkits import SQLDatabaseToolkit
from langchain.tools import ToolRuntime, tool
from deepagents import create_deep_agent
from deepagents.backends import CompositeBackend, FilesystemBackend, StoreBackend
from langgraph.store.postgres import PostgresStore
from langgraph.checkpoint.postgres import PostgresSaver
from llm_factory import create_llm
from settings import settings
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
_NAMESPACE_COMPONENT_SANITIZER = re.compile(r"[^A-Za-z0-9\\-_.@+:~]")


@dataclass
class AgentContext:
    """Runtime context passed by callers; user_id controls memory namespace."""

    user_id: str | None = None


def _close_db_resources() -> None:
    """Close opened Postgres store/checkpointer contexts at process shutdown."""
    global _DB_RESOURCES_STACK
    if _DB_RESOURCES_STACK is not None:
        _DB_RESOURCES_STACK.close()
        _DB_RESOURCES_STACK = None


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


def _resolve_user_id_from_runtime(runtime: object) -> str:
    """Resolve user id from runtime context/config with a stable fallback."""
    runtime_context = getattr(runtime, "context", None)

    if isinstance(runtime_context, dict):
        user_id = runtime_context.get("user_id")
        if user_id is not None:
            return _sanitize_namespace_component(user_id)
    elif runtime_context is not None:
        user_id = getattr(runtime_context, "user_id", None)
        if user_id is not None:
            return _sanitize_namespace_component(user_id)

    runtime_config = getattr(runtime, "config", None)
    if isinstance(runtime_config, dict):
        configurable = runtime_config.get("configurable", {})
        if isinstance(configurable, dict):
            user_id = configurable.get("user_id")
            if user_id is not None:
                return _sanitize_namespace_component(user_id)

    return "anonymous"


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


def create_sql_deep_agent():
    """Create and return a text-to-SQL Deep Agent"""

    # Get base directory
    base_dir = "/Users/rohan/Desktop/projects/deep_analyst_agent/knowledge_base"#os.path.dirname(os.path.abspath(__file__))

    # Connect to Chinook database
    # db_path = os.path.join(base_dir, "chinook.db")
    db = SQLDatabase.from_uri(
        # f"sqlite:///{db_path}",
        "postgresql+psycopg://postgres.wuryzsyfytlbrysfnwtj:euV0DtD458k48xhM@aws-0-ap-south-1.pooler.supabase.com:6543/postgres",
        sample_rows_in_table_info=3
    )

    # Initialize LLM for toolkit initialization
    model = create_llm(
        model=settings.default_llm_model,
        temperature=min(settings.llm_temperature, 0.3)
    )
    print(settings.default_llm_model)

    # Create SQL toolkit and get tools
    toolkit = SQLDatabaseToolkit(db=db, llm=model)
    sql_tools = toolkit.get_tools()
    all_tools = [*sql_tools, search_memories]

    research_subagent = {
    "name": "data-analyst-agent",
    "description": "",
    "system_prompt": """You are a Lead Data Analyst. You have various tools to read and run queries against my database, 
    there's also a dump of the schema in
the supabase_backup.sql file. Check if the data required to answer the question is present first, only if yes, then use the tools
to run quries and return the answer.""",
    "tools": [sql_tools],
    }
    subagents = [research_subagent]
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
