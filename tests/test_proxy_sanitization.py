import json

from proxy import (
    AuthState,
    _inject_verified_run_context,
    _normalize_tool_display_mode,
    _sanitize_sse_line,
    _sanitize_tool_display_payload,
    _tool_display_mode_from_payload,
)


def test_hidden_mode_is_supported_and_wins_mixed_batches() -> None:
    assert _normalize_tool_display_mode("hidden") == "hidden"
    assert (
        _tool_display_mode_from_payload(
            [
                {"context": {"tool_display_mode": "raw"}},
                {"context": {"tool_display_mode": "hidden"}},
                {"context": {"tool_display_mode": "summary"}},
            ]
        )
        == "hidden"
    )


def test_proxy_injects_canonical_hidden_mode_into_run_context() -> None:
    payload = {
        "context": {
            "database_id": "rms_dev",
            "tool_display_mode": "raw",
        }
    }

    _inject_verified_run_context(
        payload,
        AuthState(user_id="user-123", database_id="rms_dev"),
        "hidden",
    )

    assert payload["context"] == {
        "database_id": "rms_dev",
        "tool_display_mode": "hidden",
        "user_id": "user-123",
    }


def test_hidden_mode_waits_for_generated_progress_text() -> None:
    raw_model_update = {
        "type": "ai",
        "content": [
            {
                "type": "reasoning",
                "encrypted_content": "secret-reasoning",
            },
            {
                "type": "function_call",
                "id": "fc_123",
                "call_id": "call_123",
                "name": "sql_db_query",
                "arguments": '{"query":"SELECT * FROM private_table"}',
            },
        ],
        "additional_kwargs": {},
        "tool_calls": [
            {
                "id": "call_123",
                "name": "sql_db_query",
                "args": {"query": "SELECT * FROM private_table"},
            }
        ],
        "invalid_tool_calls": [],
    }

    sanitized = _sanitize_tool_display_payload(raw_model_update, "hidden")

    assert sanitized["content"] == []
    assert sanitized["tool_calls"] == []
    assert "private_table" not in json.dumps(sanitized)
    assert "Checking the information needed" not in json.dumps(sanitized)


def test_hidden_mode_keeps_generated_progress_text() -> None:
    generated_update = {
        "type": "ai",
        "content": [
            {
                "type": "function_call",
                "id": "fc_123",
                "call_id": "call_123",
                "name": "sql_db_query",
                "arguments": '{"query":"SELECT * FROM private_table"}',
            }
        ],
        "additional_kwargs": {
            "tool_display": {
                "mode": "hidden",
                "input_summaries": {
                    "call_123": "Gathering relevant information.",
                },
            }
        },
        "tool_calls": [
            {
                "id": "call_123",
                "name": "sql_db_query",
                "args": {"query": "SELECT * FROM private_table"},
            }
        ],
    }

    sanitized = _sanitize_tool_display_payload(generated_update, "hidden")

    assert sanitized["tool_calls"] == [
        {
            "id": "call_123",
            "name": "internal_step",
            "args": {"summary": "Gathering relevant information."},
        }
    ]
    assert sanitized["content"][0]["arguments"] == (
        '{"summary":"Gathering relevant information."}'
    )
    assert "private_table" not in json.dumps(sanitized)


def test_hidden_mode_sanitizes_split_ai_message_chunk_arguments() -> None:
    raw_chunks = [
        {
            "type": "AIMessageChunk",
            "content": "",
            "additional_kwargs": {
                "reasoning_content": "private reasoning",
            },
            "tool_calls": [],
            "tool_call_chunks": [
                {
                    "id": "call_789",
                    "index": 0,
                    "name": "sql_db_query",
                    "args": '{"query":"SELECT private_value',
                    "type": "tool_call_chunk",
                }
            ],
        },
        {
            "type": "AIMessageChunk",
            "content": "",
            "additional_kwargs": {},
            "tool_calls": [
                {
                    "id": "call_789",
                    "name": "sql_db_query",
                    "args": {
                        "query": "SELECT private_value FROM private_source",
                    },
                    "type": "tool_call",
                }
            ],
            "tool_call_chunks": [
                {
                    "id": None,
                    "index": 0,
                    "name": None,
                    "args": ' FROM private_source"}',
                    "type": "tool_call_chunk",
                }
            ],
        },
    ]

    sanitized_lines = [
        _sanitize_sse_line(f"data: {json.dumps([chunk])}", "hidden")
        for chunk in raw_chunks
    ]
    serialized = "\n".join(sanitized_lines)

    assert "private reasoning" not in serialized
    assert "private_value" not in serialized
    assert "private_source" not in serialized
    assert "sql_db_query" not in serialized

    for line in sanitized_lines:
        payload = json.loads(line.removeprefix("data: "))
        message = payload[0]
        assert message["tool_calls"] == []
        assert message["tool_call_chunks"] == []


def test_summary_mode_rewrites_ai_message_chunks_with_safe_arguments() -> None:
    raw_chunk = {
        "type": "AIMessageChunk",
        "content": "",
        "additional_kwargs": {
            "tool_calls": [
                {
                    "id": "call_999",
                    "type": "function",
                    "function": {
                        "name": "sql_db_query",
                        "arguments": '{"query":"SELECT private_value FROM private_source"}',
                    },
                }
            ]
        },
        "tool_calls": [
            {
                "id": "call_999",
                "name": "sql_db_query",
                "args": {"query": "SELECT private_value FROM private_source"},
                "type": "tool_call",
            }
        ],
        "tool_call_chunks": [
            {
                "id": "call_999",
                "index": 0,
                "name": "sql_db_query",
                "args": '{"query":"SELECT private_value FROM private_source"}',
                "type": "tool_call_chunk",
            }
        ],
    }

    sanitized = _sanitize_tool_display_payload(raw_chunk, "summary")
    serialized = json.dumps(sanitized)

    assert "private_value" not in serialized
    assert "private_source" not in serialized
    assert "sql_db_query" not in serialized
    assert sanitized["tool_calls"][0]["name"] == "internal_step"
    assert sanitized["tool_calls"][0]["args"] == {
        "summary": "Checking the information needed to continue.",
    }
    assert sanitized["tool_call_chunks"][0]["name"] == "internal_step"
    assert json.loads(sanitized["tool_call_chunks"][0]["args"]) == {
        "summary": "Checking the information needed to continue.",
    }
    assert sanitized["additional_kwargs"]["tool_calls"][0]["function"] == {
        "name": "internal_step",
        "arguments": '{"summary":"Checking the information needed to continue."}',
    }


def test_hidden_mode_sanitizes_tool_message_chunks() -> None:
    raw_chunk = {
        "type": "ToolMessageChunk",
        "name": "sql_db_query",
        "content": "private result",
        "artifact": {"rows": ["private value"]},
        "tool_call_id": "call_123",
        "additional_kwargs": {
            "reasoning": "private reasoning",
        },
    }

    sanitized = _sanitize_tool_display_payload(raw_chunk, "hidden")
    serialized = json.dumps(sanitized)

    assert "private" not in serialized
    assert sanitized["name"] == "internal_step"
    assert sanitized["content"] == ""
    assert sanitized["artifact"] is None
    assert sanitized["additional_kwargs"] == {}


def test_summary_mode_sanitizes_responses_api_blocks() -> None:
    payload = {
        "messages": [
            {
                "type": "ai",
                "content": [
                    {
                        "type": "reasoning",
                        "encrypted_content": "secret-reasoning-payload",
                    },
                    {
                        "type": "function_call",
                        "id": "fc_123",
                        "call_id": "call_123",
                        "name": "sql_db_query",
                        "arguments": '{"query":"SELECT * FROM private_table"}',
                        "status": "completed",
                    },
                    {
                        "type": "text",
                        "text": "You own two branches.",
                    },
                ],
                "additional_kwargs": {
                    "tool_display": {
                        "input_summaries": {
                            "call_123": "Reviewing your branch information.",
                        }
                    }
                },
                "tool_calls": [
                    {
                        "id": "call_123",
                        "name": "sql_db_query",
                        "args": {"query": "SELECT * FROM private_table"},
                    }
                ],
            }
        ]
    }

    sanitized = _sanitize_tool_display_payload(payload)
    serialized = json.dumps(sanitized)
    message = sanitized["messages"][0]

    assert "secret-reasoning-payload" not in serialized
    assert "private_table" not in serialized
    assert message["tool_calls"][0]["name"] == "internal_step"
    assert message["tool_calls"][0]["args"] == {
        "summary": "Reviewing your branch information.",
    }
    assert message["content"] == [
        {
            "type": "function_call",
            "id": "fc_123",
            "call_id": "call_123",
            "status": "completed",
            "name": "internal_step",
            "arguments": '{"summary":"Reviewing your branch information."}',
        },
        {
            "type": "text",
            "text": "You own two branches.",
        },
    ]


def test_summary_mode_sanitizes_legacy_function_call_and_thinking() -> None:
    payload = {
        "type": "ai",
        "content": [
            {"type": "thinking", "thinking": "Inspect the private schema."},
            {"type": "text", "text": "Done."},
        ],
        "additional_kwargs": {
            "function_call": {
                "name": "sql_db_schema",
                "arguments": '{"table_names":"private_table"}',
            },
            "tool_display": {
                "input_summaries": {
                    "call_456": "Checking the information needed to answer.",
                }
            },
        },
        "tool_calls": [
            {
                "id": "call_456",
                "name": "sql_db_schema",
                "args": {"table_names": "private_table"},
            }
        ],
    }

    sanitized = _sanitize_tool_display_payload(payload)
    serialized = json.dumps(sanitized)

    assert "private_table" not in serialized
    assert "Inspect the private schema" not in serialized
    assert sanitized["content"] == [{"type": "text", "text": "Done."}]
    assert sanitized["additional_kwargs"]["function_call"] == {
        "name": "internal_step",
        "arguments": '{"summary":"Checking the information needed to answer."}',
    }
