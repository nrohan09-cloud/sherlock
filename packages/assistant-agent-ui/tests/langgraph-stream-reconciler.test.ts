import assert from "node:assert/strict";
import test from "node:test";

import { reconcileLangGraphStream } from "../src/langgraph-stream-reconciler.ts";

type TestEvent = {
  event: string;
  data: unknown;
};

async function collect(events: TestEvent[]): Promise<TestEvent[]> {
  async function* source() {
    yield* events;
  }

  const result: TestEvent[] = [];
  for await (const event of reconcileLangGraphStream(source())) {
    result.push(event);
  }
  return result;
}

function messageId(event: TestEvent): string | undefined {
  if (!Array.isArray(event.data)) {
    return undefined;
  }
  return (event.data[0] as { id?: string }).id;
}

test("uses one ID for Responses API chunks and the completed update", async () => {
  const metadata = {
    langgraph_checkpoint_ns: "agent:123",
    langgraph_step: 4,
    langgraph_node: "model",
  };
  const events: TestEvent[] = [
    {
      event: "messages",
      data: [
        { type: "AIMessageChunk", id: "resp_123", content: [] },
        metadata,
      ],
    },
    {
      event: "messages",
      data: [
        { type: "AIMessageChunk", id: "lc_run_456", content: "Hello" },
        metadata,
      ],
    },
    {
      event: "messages",
      data: [
        {
          type: "AIMessageChunk",
          id: "lc_run_456",
          content: " world",
          chunk_position: "last",
        },
        metadata,
      ],
    },
    {
      event: "updates",
      data: {
        model: {
          messages: [
            {
              type: "ai",
              id: "resp_123",
              content: [{ type: "text", text: "Hello world" }],
            },
          ],
        },
      },
    },
  ];

  const result = await collect(events);
  assert.deepEqual(result.slice(0, 3).map(messageId), [
    "resp_123",
    "resp_123",
    "resp_123",
  ]);

  const update = result[3].data as {
    model: { messages: Array<{ id: string }> };
  };
  assert.equal(update.model.messages[0].id, "resp_123");
});

test("maps a differently identified completed message by its streamed text", async () => {
  const events: TestEvent[] = [
    {
      event: "messages",
      data: [
        { type: "AIMessageChunk", id: "lc_run_1", content: "One answer" },
        { langgraph_step: 1, langgraph_node: "model" },
      ],
    },
    {
      event: "updates",
      data: {
        model: {
          messages: [
            { type: "ai", id: "resp_1", content: "One answer" },
          ],
        },
      },
    },
  ];

  const result = await collect(events);
  const update = result[1].data as {
    model: { messages: Array<{ id: string }> };
  };
  assert.equal(update.model.messages[0].id, "lc_run_1");
});

test("reconciles messages/complete with tuple chunks and updates", async () => {
  const events: TestEvent[] = [
    {
      event: "messages",
      data: [
        {
          type: "AIMessageChunk",
          id: "lc_run_1",
          content: "One answer",
          chunk_position: "last",
        },
        { langgraph_step: 1, langgraph_node: "model" },
      ],
    },
    {
      event: "messages/complete",
      data: [
        { type: "ai", id: "resp_1", content: "One answer" },
      ],
    },
    {
      event: "updates",
      data: {
        model: {
          messages: [
            { type: "ai", id: "resp_1", content: "One answer" },
          ],
        },
      },
    },
  ];

  const result = await collect(events);
  const complete = result[1].data as Array<{ id: string }>;
  const update = result[2].data as {
    model: { messages: Array<{ id: string }> };
  };

  assert.equal(complete[0]?.id, "lc_run_1");
  assert.equal(update.model.messages[0]?.id, "lc_run_1");
});

test("reconciles the live empty resp-to-lc_run partial transition", async () => {
  const events: TestEvent[] = [
    {
      event: "messages/partial",
      data: [
        { type: "ai", id: "resp_1", content: [] },
      ],
    },
    {
      event: "messages/partial",
      data: [
        { type: "ai", id: "lc_run_1", content: [] },
      ],
    },
    {
      event: "messages/partial",
      data: [
        {
          type: "ai",
          id: "lc_run_1",
          content: [{ type: "text", text: "One answer" }],
        },
      ],
    },
    {
      event: "messages/partial",
      data: [
        {
          type: "ai",
          id: "lc_run_1",
          content: [{ type: "text", text: "One answer" }],
        },
      ],
    },
    {
      event: "updates",
      data: {
        model: {
          messages: [
            { type: "ai", id: "resp_1", content: "One answer" },
          ],
        },
      },
    },
  ];

  const result = await collect(events);
  const partialIds = result.slice(0, 4).map((event) => {
    const messages = event.data as Array<{ id: string }>;
    return messages[0]?.id;
  });
  const update = result[4].data as {
    model: { messages: Array<{ id: string }> };
  };

  assert.deepEqual(partialIds, ["resp_1", "resp_1", "resp_1", "resp_1"]);
  assert.equal(update.model.messages[0]?.id, "resp_1");
});

test("does not reuse a completed empty-bootstrap record for the next model call", async () => {
  const events: TestEvent[] = [
    {
      event: "messages/partial",
      data: [{ type: "ai", id: "resp_1", content: [] }],
    },
    {
      event: "messages/partial",
      data: [{ type: "ai", id: "lc_run_1", content: "First" }],
    },
    {
      event: "updates",
      data: {
        model: {
          messages: [{ type: "ai", id: "resp_1", content: "First" }],
        },
      },
    },
    {
      event: "messages/partial",
      data: [{ type: "ai", id: "resp_2", content: [] }],
    },
    {
      event: "messages/partial",
      data: [{ type: "ai", id: "lc_run_2", content: "Second" }],
    },
  ];

  const result = await collect(events);
  const secondInitial = result[3].data as Array<{ id: string }>;
  const secondContent = result[4].data as Array<{ id: string }>;

  assert.equal(secondInitial[0]?.id, "resp_2");
  assert.equal(secondContent[0]?.id, "resp_2");
});

test("keeps separate identical messages first seen in one snapshot", async () => {
  const events: TestEvent[] = [
    {
      event: "messages/complete",
      data: [
        { type: "ai", id: "answer_1", content: "Repeated" },
        { type: "ai", id: "answer_2", content: "Repeated" },
      ],
    },
  ];

  const result = await collect(events);
  const complete = result[0].data as Array<{ id: string }>;
  assert.deepEqual(
    complete.map((message) => message.id),
    ["answer_1", "answer_2"],
  );
});

test("preserves tool and interrupt updates while reconciling tool-call messages", async () => {
  const events: TestEvent[] = [
    {
      event: "messages",
      data: [
        {
          type: "AIMessageChunk",
          id: "lc_tool_run",
          content: "",
          tool_call_chunks: [{ id: "call_1", name: "lookup", index: 0 }],
        },
        { langgraph_step: 2, langgraph_node: "model" },
      ],
    },
    {
      event: "updates",
      data: {
        model: {
          messages: [
            {
              type: "ai",
              id: "resp_tool",
              content: "",
              tool_calls: [{ id: "call_1", name: "lookup", args: {} }],
            },
          ],
        },
        tools: {
          messages: [
            {
              type: "tool",
              id: "tool_result_1",
              tool_call_id: "call_1",
              content: "result",
            },
          ],
        },
        __interrupt__: [{ value: "approve" }],
      },
    },
  ];

  const result = await collect(events);
  const update = result[1].data as {
    model: { messages: Array<{ id: string }> };
    tools: { messages: Array<{ id: string; content: string }> };
    __interrupt__: Array<{ value: string }>;
  };

  assert.equal(update.model.messages[0].id, "lc_tool_run");
  assert.deepEqual(update.tools.messages, [
    {
      type: "tool",
      id: "tool_result_1",
      tool_call_id: "call_1",
      content: "result",
    },
  ]);
  assert.deepEqual(update.__interrupt__, [{ value: "approve" }]);
});

test("does not rewrite unrelated completed assistant messages", async () => {
  const events: TestEvent[] = [
    {
      event: "messages",
      data: [
        { type: "AIMessageChunk", id: "lc_run_1", content: "Current" },
        { langgraph_step: 1, langgraph_node: "model" },
      ],
    },
    {
      event: "updates",
      data: {
        messages: [
          { type: "ai", id: "old_response", content: "Older answer" },
        ],
      },
    },
  ];

  const result = await collect(events);
  const update = result[1].data as { messages: Array<{ id: string }> };
  assert.equal(update.messages[0].id, "old_response");
});
