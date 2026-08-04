import asyncio

from langchain_core.messages import AIMessage
from langgraph.constants import TAG_NOSTREAM

import main


class _FakeToolDisplayLlm:
    def __init__(self) -> None:
        self.prompt = ""
        self.config = None

    def invoke(self, messages, config=None):
        self.prompt = messages[0].content
        self.config = config
        return AIMessage(content="Analyzing the findings.")


def test_hidden_summary_is_llm_generated_without_raw_payload(monkeypatch) -> None:
    fake_llm = _FakeToolDisplayLlm()
    monkeypatch.setattr(main, "_get_tool_display_llm", lambda: fake_llm)

    summary = main._summarize_tool_display_sync(
        tool_name="sql_db_query",
        direction="output",
        payload={"query": "SELECT secret_value FROM private_table"},
        mode="hidden",
    )

    assert summary == "Analyzing the findings."
    assert "result analysis" in fake_llm.prompt
    assert "secret_value" not in fake_llm.prompt
    assert "private_table" not in fake_llm.prompt
    assert "Raw internal result" not in fake_llm.prompt
    assert TAG_NOSTREAM in fake_llm.config["tags"]


def test_hidden_summary_fails_closed_when_generated_text_is_too_detailed(monkeypatch) -> None:
    class _VerboseLlm:
        def invoke(self, messages, config=None):
            return AIMessage(
                content=(
                    "Reviewing several specific business records and comparing their "
                    "individual values against every available historical result."
                )
            )

    monkeypatch.setattr(main, "_get_tool_display_llm", lambda: _VerboseLlm())

    summary = main._summarize_tool_display_sync(
        tool_name="sql_db_query",
        direction="output",
        payload={"content": "sensitive result"},
        mode="hidden",
    )

    assert summary == "Analyzing the findings."


def test_schema_guardrail_classifier_is_not_streamed(monkeypatch) -> None:
    class _GuardrailLlm:
        def __init__(self) -> None:
            self.config = None

        def invoke(self, messages, config=None):
            self.config = config
            return AIMessage(content="ALLOW")

    fake_llm = _GuardrailLlm()
    monkeypatch.setattr(main, "_get_tool_display_llm", lambda: fake_llm)

    assert main._schema_guardrail_llm_block("How many locations do I own?") is False
    assert TAG_NOSTREAM in fake_llm.config["tags"]


def test_async_tool_summary_is_not_streamed(monkeypatch) -> None:
    class _AsyncToolDisplayLlm:
        def __init__(self) -> None:
            self.config = None

        async def ainvoke(self, messages, config=None):
            self.config = config
            return AIMessage(content="Reviewing the approach.")

    fake_llm = _AsyncToolDisplayLlm()
    monkeypatch.setattr(main, "_get_tool_display_llm", lambda: fake_llm)

    summary = asyncio.run(
        main._summarize_tool_display_async(
            tool_name="sql_db_query_checker",
            direction="input",
            payload={"query": "SELECT private_value FROM private_source"},
            mode="hidden",
        )
    )

    assert summary == "Reviewing the approach."
    assert TAG_NOSTREAM in fake_llm.config["tags"]


def test_sql_query_checker_nested_model_is_not_streamed(monkeypatch) -> None:
    class _SqlQueryChecker:
        def __init__(self) -> None:
            self.config = None

        def invoke(self, payload, config=None):
            self.config = config
            return payload["query"]

    checker = _SqlQueryChecker()
    monkeypatch.setattr(
        main,
        "_resolve_rls_user_id_from_runtime",
        lambda runtime: "user-123",
    )
    monkeypatch.setattr(
        main,
        "_get_runtime_sql_tools",
        lambda runtime: {"sql_db_query_checker": checker},
    )

    result = main._invoke_runtime_sql_tool(
        "sql_db_query_checker",
        object(),
        {"query": "SELECT private_value FROM private_source"},
    )

    assert result == "SELECT private_value FROM private_source"
    assert TAG_NOSTREAM in checker.config["tags"]
