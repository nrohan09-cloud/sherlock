"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  AgentChatPanel: () => AgentChatPanel,
  AgentComposer: () => AgentComposer,
  AgentFilesPanel: () => AgentFilesPanel,
  AgentProvider: () => AgentProvider,
  AgentThreadList: () => AgentThreadList,
  AgentToolDisplayModeToggle: () => AgentToolDisplayModeToggle,
  AgentWidget: () => AgentWidget,
  useAgent: () => useAgent
});
module.exports = __toCommonJS(index_exports);

// src/agent-provider.tsx
var import_langgraph_sdk = require("@langchain/langgraph-sdk");
var import_react = require("@langchain/langgraph-sdk/react");
var import_react2 = require("react");

// src/utils.ts
var TOOL_DISPLAY_METADATA_KEY = "tool_display";
function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
function createMessageId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `msg_${Math.random().toString(36).slice(2, 10)}`;
}
function extractTextContent(message) {
  if (typeof message.content === "string") {
    return message.content;
  }
  if (!Array.isArray(message.content)) {
    return "";
  }
  return message.content.map((block) => {
    if (typeof block === "string") {
      return block;
    }
    if (!block || typeof block !== "object") {
      return "";
    }
    if ("text" in block && typeof block.text === "string") {
      return block.text;
    }
    const blockType = typeof block["type"] === "string" ? block["type"] : void 0;
    if (blockType === "tool_use") {
      return "";
    }
    try {
      return JSON.stringify(block, null, 2);
    } catch {
      return "";
    }
  }).filter(Boolean).join("\n");
}
function formatUnknownValue(value) {
  if (value == null) {
    return "";
  }
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function getToolDisplayMetadata(message) {
  const messageRecord = message;
  return asRecord(messageRecord.additional_kwargs?.[TOOL_DISPLAY_METADATA_KEY]);
}
function getToolOutputSummary(message) {
  const metadata = getToolDisplayMetadata(message);
  const summary = metadata?.output_summary;
  return typeof summary === "string" && summary.trim() ? summary : null;
}
function getToolInputSummary(message, toolCallId) {
  const metadata = getToolDisplayMetadata(message);
  const inputSummaries = asRecord(metadata?.input_summaries);
  const summary = inputSummaries?.[toolCallId];
  return typeof summary === "string" && summary.trim() ? summary : void 0;
}
function getToolCalls(message) {
  const toolCalls = [];
  const aiMessage = message.type === "ai" ? message : null;
  if (Array.isArray(message.additional_kwargs?.tool_calls)) {
    for (const toolCall of message.additional_kwargs.tool_calls) {
      const toolCallRecord = toolCall;
      const id = toolCallRecord.id ?? createMessageId();
      toolCalls.push({
        id,
        name: toolCallRecord.function?.name ?? "tool",
        args: toolCallRecord.function?.arguments ?? {},
        input_summary: getToolInputSummary(message, id)
      });
    }
  }
  if (Array.isArray(aiMessage?.tool_calls)) {
    for (const toolCall of aiMessage.tool_calls) {
      if (!toolCall?.name) {
        continue;
      }
      const id = toolCall.id ?? createMessageId();
      toolCalls.push({
        id,
        name: toolCall.name,
        args: toolCall.args ?? {},
        input_summary: getToolInputSummary(message, id)
      });
    }
  }
  if (Array.isArray(message.content)) {
    for (const block of message.content) {
      if (!block || typeof block !== "object") {
        continue;
      }
      const typedBlock = block;
      const rawType = typedBlock["type"];
      const blockType = typeof rawType === "string" ? rawType : void 0;
      if (blockType !== "tool_use") {
        continue;
      }
      const id = typeof typedBlock.id === "string" ? typedBlock.id : createMessageId();
      toolCalls.push({
        id,
        name: typeof typedBlock.name === "string" ? typedBlock.name : "tool",
        args: typedBlock.input ?? {},
        input_summary: getToolInputSummary(message, id)
      });
    }
  }
  return toolCalls;
}
function formatTimestamp(isoString) {
  const timestamp = new Date(isoString);
  if (Number.isNaN(timestamp.getTime())) {
    return isoString;
  }
  return timestamp.toLocaleString();
}
function buildThreadListItem(thread) {
  const messages = Array.isArray(thread.values?.messages) ? thread.values?.messages : [];
  const firstHumanMessage = messages.find((message) => message.type === "human");
  const firstAiMessage = messages.find((message) => message.type === "ai");
  const titleSource = firstHumanMessage ? extractTextContent(firstHumanMessage) : "";
  const descriptionSource = firstAiMessage ? extractTextContent(firstAiMessage) : "";
  return {
    id: thread.thread_id,
    title: titleSource.slice(0, 60) || `Thread ${thread.thread_id.slice(0, 8)}`,
    description: descriptionSource.slice(0, 120),
    updated_at: thread.updated_at,
    status: thread.status
  };
}

// src/agent-provider.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var AgentContext = (0, import_react2.createContext)(null);
var TOOL_DISPLAY_MODE_HEADER = "x-tool-display-mode";
function normalizeToolDisplayMode(value) {
  if (value === "raw" || value === "summary" || value === "hidden") {
    return value;
  }
  return "summary";
}
async function mergeHeaders(requestHeaders, baseHeaders, resolvedHeaders) {
  const headers = new Headers(requestHeaders);
  for (const [key, value] of Object.entries(baseHeaders)) {
    headers.set(key, value);
  }
  if (resolvedHeaders) {
    for (const [key, value] of Object.entries(resolvedHeaders)) {
      headers.set(key, value);
    }
  }
  return headers;
}
function buildSubmitRuntimeOptions(run_config, runContext) {
  const options = {};
  const context = {};
  if (run_config) {
    const { configurable, ...restConfig } = run_config;
    if (configurable && typeof configurable === "object" && !Array.isArray(configurable)) {
      Object.assign(context, configurable);
    }
    if (Object.keys(restConfig).length > 0) {
      options.config = restConfig;
    }
  }
  if (runContext) {
    Object.assign(context, runContext);
  }
  if (Object.keys(context).length > 0) {
    options.context = context;
  }
  return options;
}
function AgentProvider({
  children,
  deployment_url,
  assistant_id,
  headers,
  resolve_headers,
  renderers,
  initial_thread_id = null,
  run_context,
  run_config,
  tool_display_mode,
  allow_tool_display_mode_toggle = false
}) {
  const [threadId, setThreadId] = (0, import_react2.useState)(initial_thread_id);
  const [threads, setThreads] = (0, import_react2.useState)([]);
  const [threadsLoading, setThreadsLoading] = (0, import_react2.useState)(false);
  const [threadsError, setThreadsError] = (0, import_react2.useState)(null);
  const [selectedToolDisplayMode, setSelectedToolDisplayMode] = (0, import_react2.useState)(
    () => normalizeToolDisplayMode(tool_display_mode ?? run_context?.tool_display_mode)
  );
  const requestContextRef = (0, import_react2.useRef)({
    assistant_id,
    deployment_url,
    thread_id: initial_thread_id
  });
  (0, import_react2.useEffect)(() => {
    setSelectedToolDisplayMode(normalizeToolDisplayMode(tool_display_mode ?? run_context?.tool_display_mode));
  }, [run_context, tool_display_mode]);
  (0, import_react2.useEffect)(() => {
    requestContextRef.current = {
      assistant_id,
      deployment_url,
      thread_id: threadId
    };
  }, [assistant_id, deployment_url, threadId]);
  const clientHeaders = (0, import_react2.useMemo)(
    () => ({
      ...headers ?? {},
      [TOOL_DISPLAY_MODE_HEADER]: selectedToolDisplayMode
    }),
    [headers, selectedToolDisplayMode]
  );
  const client = (0, import_react2.useMemo)(() => {
    return new import_langgraph_sdk.Client({
      apiUrl: deployment_url,
      defaultHeaders: clientHeaders,
      onRequest: async (_url, init) => {
        if (!resolve_headers) {
          return init;
        }
        const nextHeaders = await resolve_headers({
          assistant_id: requestContextRef.current.assistant_id,
          deployment_url: requestContextRef.current.deployment_url,
          thread_id: requestContextRef.current.thread_id
        });
        return {
          ...init,
          headers: await mergeHeaders(init.headers, clientHeaders, nextHeaders)
        };
      }
    });
  }, [clientHeaders, deployment_url, resolve_headers]);
  const refreshThreads = (0, import_react2.useCallback)(async () => {
    setThreadsLoading(true);
    setThreadsError(null);
    try {
      const results = await client.threads.search({
        limit: 50,
        offset: 0,
        sortBy: "updated_at",
        sortOrder: "desc",
        ...isUuid(assistant_id) ? { metadata: { assistant_id } } : {}
      });
      setThreads(results.map((thread) => buildThreadListItem(thread)));
    } catch (error) {
      setThreadsError(error instanceof Error ? error.message : "Failed to load threads.");
    } finally {
      setThreadsLoading(false);
    }
  }, [assistant_id, client]);
  (0, import_react2.useEffect)(() => {
    void refreshThreads();
  }, [refreshThreads]);
  const runContext = (0, import_react2.useMemo)(() => {
    const nextContext = {
      ...run_context ?? {},
      tool_display_mode: selectedToolDisplayMode
    };
    return Object.keys(nextContext).length > 0 ? nextContext : void 0;
  }, [run_context, selectedToolDisplayMode]);
  const submitRuntimeOptions = (0, import_react2.useMemo)(
    () => buildSubmitRuntimeOptions(run_config, runContext),
    [runContext, run_config]
  );
  const stream = (0, import_react.useStream)({
    assistantId: assistant_id,
    client,
    threadId,
    onThreadId: (nextThreadId) => {
      (0, import_react2.startTransition)(() => {
        setThreadId(nextThreadId ?? null);
      });
    },
    reconnectOnMount: true,
    fetchStateHistory: true,
    onFinish: refreshThreads,
    onError: refreshThreads,
    onCreated: refreshThreads
  });
  const sendMessage = (0, import_react2.useCallback)((content) => {
    const trimmed = content.trim();
    if (!trimmed) {
      return;
    }
    const message = {
      id: createMessageId(),
      type: "human",
      content: trimmed
    };
    stream.submit(
      { messages: [message] },
      {
        optimisticValues: (previous) => ({
          messages: [...previous.messages ?? [], message]
        }),
        ...submitRuntimeOptions
      }
    );
  }, [stream, submitRuntimeOptions]);
  const continueStream = (0, import_react2.useCallback)(() => {
    stream.submit(void 0, {
      ...submitRuntimeOptions
    });
  }, [stream, submitRuntimeOptions]);
  const resumeInterrupt = (0, import_react2.useCallback)((value) => {
    stream.submit(null, {
      command: { resume: value },
      ...submitRuntimeOptions
    });
  }, [stream, submitRuntimeOptions]);
  const newThread = (0, import_react2.useCallback)(() => {
    (0, import_react2.startTransition)(() => {
      setThreadId(null);
    });
  }, []);
  const contextValue = {
    client,
    deployment_url,
    assistant_id,
    thread_id: threadId,
    set_thread_id: (nextThreadId) => {
      (0, import_react2.startTransition)(() => {
        setThreadId(nextThreadId);
      });
    },
    new_thread: newThread,
    messages: stream.messages,
    values: stream.values,
    ui: Array.isArray(stream.values.ui) ? stream.values.ui : [],
    files: stream.values.files && typeof stream.values.files === "object" ? stream.values.files : {},
    todos: Array.isArray(stream.values.todos) ? stream.values.todos : [],
    interrupt: stream.interrupt,
    is_loading: stream.isLoading,
    is_thread_loading: stream.isThreadLoading,
    send_message: sendMessage,
    continue_stream: continueStream,
    resume_interrupt: resumeInterrupt,
    stop_stream: stream.stop,
    threads,
    threads_loading: threadsLoading,
    threads_error: threadsError,
    refresh_threads: refreshThreads,
    renderers: renderers ?? {},
    run_context,
    run_config,
    tool_display_mode: selectedToolDisplayMode,
    set_tool_display_mode: (mode) => setSelectedToolDisplayMode(normalizeToolDisplayMode(mode)),
    allow_tool_display_mode_toggle
  };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AgentContext.Provider, { value: contextValue, children });
}
function useAgent() {
  const context = (0, import_react2.useContext)(AgentContext);
  if (!context) {
    throw new Error("useAgent must be used within an AgentProvider.");
  }
  return context;
}

// src/agent-widget.tsx
var import_react5 = require("react");

// src/agent-chat-panel.tsx
var import_react3 = require("react");
var import_jsx_runtime2 = require("react/jsx-runtime");
var SUMMARY_UNAVAILABLE = "Checking the information needed to continue.";
function DefaultBlockRenderer({ block }) {
  if (block.type === "text" || block.type === "markdown") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-block da-block--text", children: String(block.text ?? "") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("pre", { className: "da-block da-block--json", children: JSON.stringify(block, null, 2) });
}
function AgentUiBlockRenderer({ block, message }) {
  const { renderers } = useAgent();
  const Renderer = renderers[block.type] ?? DefaultBlockRenderer;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Renderer, { block, message });
}
function ToolResult({ message }) {
  const { tool_display_mode } = useAgent();
  if (message.type !== "tool") {
    return null;
  }
  if (tool_display_mode === "hidden") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-hidden-progress", role: "status", "aria-live": "polite", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "da-hidden-progress__dot", "aria-hidden": "true" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: getToolOutputSummary(message) ?? SUMMARY_UNAVAILABLE })
    ] });
  }
  if (tool_display_mode === "summary") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-tool-list", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-tool-card da-tool-card--summary", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-tool-card__row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-tool-card__name", children: "Working" }),
        message.status ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: `da-tool-status da-tool-status--${message.status}`, children: message.status }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-tool-summary", children: getToolOutputSummary(message) ?? SUMMARY_UNAVAILABLE })
    ] }) });
  }
  const artifact = "artifact" in message ? message.artifact : void 0;
  const artifactContent = formatUnknownValue(artifact);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-tool-list", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-tool-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-tool-card__row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-tool-card__name", children: message.name ?? "tool" }),
      message.status ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: `da-tool-status da-tool-status--${message.status}`, children: message.status }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-tool-card__meta", children: [
      "Call ID: ",
      message.tool_call_id
    ] }),
    artifactContent ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-tool-artifact", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-tool-artifact__label", children: "Artifact" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("pre", { className: "da-tool-artifact__content", children: artifactContent })
    ] }) : null
  ] }) });
}
function AgentMessage({ message }) {
  const { interrupt, tool_display_mode, ui } = useAgent();
  const protectedMode = tool_display_mode === "summary" || tool_display_mode === "hidden";
  const content = message.type === "tool" && protectedMode ? "" : extractTextContent(message);
  const toolCalls = getToolCalls(message);
  const latestToolCall = toolCalls[toolCalls.length - 1];
  const messageUi = ui.filter((item) => item.metadata?.message_id === message.id);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("article", { className: `da-message da-message--${message.type}`, children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("header", { className: "da-message__header", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "da-message__role", children: message.type === "human" ? "You" : message.type === "ai" ? "Agent" : message.type === "tool" ? "Tool" : message.type }) }),
    content ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-message__body", children: content }) : null,
    message.type === "tool" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(ToolResult, { message }) : null,
    toolCalls.length > 0 ? tool_display_mode === "hidden" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-hidden-progress", role: "status", "aria-live": "polite", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "da-hidden-progress__dot", "aria-hidden": "true" }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: latestToolCall?.input_summary ?? SUMMARY_UNAVAILABLE })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-tool-list", children: toolCalls.map((toolCall) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "div",
      {
        className: `da-tool-card${tool_display_mode === "summary" ? " da-tool-card--summary" : ""}`,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-tool-card__name", children: tool_display_mode === "summary" ? "Working" : toolCall.name }),
          tool_display_mode === "summary" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-tool-summary", children: toolCall.input_summary ?? SUMMARY_UNAVAILABLE }) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("pre", { className: "da-tool-card__args", children: JSON.stringify(toolCall.args, null, 2) })
        ]
      },
      toolCall.id
    )) }) : null,
    messageUi.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-block-list", children: messageUi.map((block, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(AgentUiBlockRenderer, { block, message }, `${message.id}-${block.type}-${index}`)) }) : null,
    interrupt && message.type === "ai" ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-interrupt-note", children: "Run interrupted. Use the controls below to resume or approve." }) : null
  ] });
}
function AgentComposer() {
  const { assistant_id, interrupt, is_loading, continue_stream, resume_interrupt, send_message, stop_stream } = useAgent();
  const [value, setValue] = (0, import_react3.useState)("");
  const disabled = !assistant_id || is_loading;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-composer", children: [
    interrupt ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-interrupt-bar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-interrupt-bar__copy", children: "The agent is waiting on an interrupt payload. Resume with your own payload or continue directly." }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-interrupt-bar__actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            className: "da-button da-button--secondary",
            onClick: () => continue_stream(),
            children: "Continue"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "button",
          {
            type: "button",
            className: "da-button",
            onClick: () => resume_interrupt({ decisions: [{ type: "approve" }] }),
            children: "Approve"
          }
        )
      ] })
    ] }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
      "form",
      {
        className: "da-composer__form",
        onSubmit: (event) => {
          event.preventDefault();
          if (!value.trim()) {
            return;
          }
          send_message(value);
          setValue("");
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            "textarea",
            {
              className: "da-composer__input",
              value,
              onChange: (event) => setValue(event.target.value),
              placeholder: "Ask the agent a question...",
              rows: 4,
              onKeyDown: (event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (!value.trim()) {
                    return;
                  }
                  send_message(value);
                  setValue("");
                }
              }
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-composer__actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "da-button da-button--ghost", onClick: () => stop_stream(), children: "Stop" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "submit", className: "da-button", disabled: disabled || !value.trim(), children: is_loading ? "Streaming..." : "Send" })
          ] })
        ]
      }
    )
  ] });
}
function AgentChatPanel() {
  const { is_loading, is_thread_loading, messages, todos } = useAgent();
  const orderedMessages = (0, import_react3.useMemo)(() => {
    return messages.filter((message) => message.type !== "remove");
  }, [messages]);
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "da-panel da-chat-panel", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-panel__header", children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-panel__eyebrow", children: "Chat" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h2", { className: "da-panel__title", children: "Agent session" })
      ] }),
      todos.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-todo-badge", children: [
        todos.length,
        " tasks"
      ] }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "da-chat-panel__messages", children: [
      is_thread_loading ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-empty", children: "Loading thread..." }) : null,
      !is_thread_loading && orderedMessages.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-empty", children: "Start a new conversation to interact with your agent." }) : null,
      orderedMessages.map((message, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(AgentMessage, { message }, message.id ?? `message-${index}`)),
      is_loading ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "da-streaming-indicator", children: "Agent is streaming a response..." }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(AgentComposer, {})
  ] });
}

// src/agent-files-panel.tsx
var import_jsx_runtime3 = require("react/jsx-runtime");
function AgentFilesPanel() {
  const { files } = useAgent();
  const entries = Object.entries(files);
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("aside", { className: "da-panel da-files-panel", children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "da-panel__header", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "da-panel__eyebrow", children: "Files" }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("h2", { className: "da-panel__title", children: "Agent workspace" })
    ] }) }),
    entries.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "da-empty", children: "No files available for this thread." }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "da-files-panel__items", children: entries.map(([path, content]) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("details", { className: "da-file-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("summary", { className: "da-file-card__summary", children: path }),
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("pre", { className: "da-file-card__content", children: content })
    ] }, path)) })
  ] });
}

// src/agent-thread-list.tsx
var import_react4 = require("react");
var import_jsx_runtime4 = require("react/jsx-runtime");
var STATUS_LABELS = {
  idle: "Idle",
  busy: "Busy",
  interrupted: "Interrupted",
  error: "Error"
};
function AgentThreadList() {
  const { thread_id, set_thread_id, threads, threads_error, threads_loading } = useAgent();
  const orderedThreads = (0, import_react4.useMemo)(() => {
    return [...threads].sort((left, right) => right.updated_at.localeCompare(left.updated_at));
  }, [threads]);
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("aside", { className: "da-panel da-thread-list", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "da-panel__header", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "da-panel__eyebrow", children: "Threads" }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("h2", { className: "da-panel__title", children: "Conversation history" })
    ] }) }),
    threads_loading ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "da-empty", children: "Loading threads..." }) : null,
    threads_error ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "da-empty da-empty--error", children: threads_error }) : null,
    !threads_loading && !threads_error && orderedThreads.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "da-empty", children: "No threads yet." }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "da-thread-list__items", children: orderedThreads.map((thread) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
      "button",
      {
        type: "button",
        className: `da-thread-card${thread.id === thread_id ? " is-active" : ""}`,
        onClick: () => {
          (0, import_react4.startTransition)(() => {
            set_thread_id(thread.id);
          });
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "da-thread-card__row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("strong", { className: "da-thread-card__title", children: thread.title }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: `da-status da-status--${thread.status}`, children: STATUS_LABELS[thread.status] })
          ] }),
          thread.description ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("p", { className: "da-thread-card__description", children: thread.description }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "da-thread-card__meta", children: formatTimestamp(thread.updated_at) })
        ]
      },
      thread.id
    )) })
  ] });
}

// src/agent-widget.tsx
var import_jsx_runtime5 = require("react/jsx-runtime");
function AgentToolDisplayModeToggle() {
  const { allow_tool_display_mode_toggle, set_tool_display_mode, tool_display_mode } = useAgent();
  if (!allow_tool_display_mode_toggle) {
    return null;
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "da-segmented-control", role: "group", "aria-label": "Tool display mode", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      "button",
      {
        type: "button",
        className: tool_display_mode === "hidden" ? "is-active" : "",
        "aria-pressed": tool_display_mode === "hidden",
        onClick: () => set_tool_display_mode("hidden"),
        children: "Hidden"
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      "button",
      {
        type: "button",
        className: tool_display_mode === "summary" ? "is-active" : "",
        "aria-pressed": tool_display_mode === "summary",
        onClick: () => set_tool_display_mode("summary"),
        children: "Summary"
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      "button",
      {
        type: "button",
        className: tool_display_mode === "raw" ? "is-active" : "",
        "aria-pressed": tool_display_mode === "raw",
        onClick: () => set_tool_display_mode("raw"),
        children: "Raw"
      }
    )
  ] });
}
function AgentWidget({
  show_threads = true,
  show_files = true,
  show_tool_display_mode_toggle = true
}) {
  const { is_loading, new_thread, refresh_threads, thread_id } = useAgent();
  (0, import_react5.useEffect)(() => {
    if (!is_loading) {
      void refresh_threads();
    }
  }, [is_loading, refresh_threads]);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "da-root", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("header", { className: "da-shell__header", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "da-shell__eyebrow", children: "Plug-and-play agent UI" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("h1", { className: "da-shell__title", children: "Agent workspace" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "da-shell__actions", children: [
        show_tool_display_mode_toggle ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AgentToolDisplayModeToggle, {}) : null,
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "da-button da-button--secondary", onClick: () => void refresh_threads(), children: "Refresh" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", className: "da-button", onClick: () => new_thread(), disabled: !thread_id && is_loading, children: "New thread" })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "da-shell__body", children: [
      show_threads ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AgentThreadList, {}) : null,
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AgentChatPanel, {}),
      show_files ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AgentFilesPanel, {}) : null
    ] })
  ] });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AgentChatPanel,
  AgentComposer,
  AgentFilesPanel,
  AgentProvider,
  AgentThreadList,
  AgentToolDisplayModeToggle,
  AgentWidget,
  useAgent
});
