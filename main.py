import os
import sys
import argparse
from dotenv import load_dotenv
from langchain_community.utilities import SQLDatabase
from langchain_community.agent_toolkits import SQLDatabaseToolkit
from deepagents import create_deep_agent
from deepagents.backends import FilesystemBackend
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


def create_sql_deep_agent():
    """Create and return a text-to-SQL Deep Agent"""

    # Get base directory
    base_dir = "/Users/rohan/Desktop/projects/deep_analyst_agent/knowledge_base"#os.path.dirname(os.path.abspath(__file__))

    # Connect to Chinook database
    # db_path = os.path.join(base_dir, "chinook.db")
    db = SQLDatabase.from_uri(
        # f"sqlite:///{db_path}",
        "postgresql://postgres.wuryzsyfytlbrysfnwtj:euV0DtD458k48xhM@aws-0-ap-south-1.pooler.supabase.com:6543/postgres",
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


    # Create the Deep Agent with all parameters
    agent = create_deep_agent(
        model=model,                                  # Configured LLM instance
        memory=["./AGENTS.md"],                       # Agent identity and general instructions
        # skills=["./skills/"],                         # Specialized workflows (query-writing, schema-exploration)
        tools=sql_tools,                              # SQL database tools
        subagents=[],                                 # No subagents needed
        backend=FilesystemBackend(root_dir=base_dir, virtual_mode=True),  # Persistent file storage
        # backend=LocalShellBackend(root_dir=base_dir),
        system_prompt=SYSTEM_PROMPT,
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