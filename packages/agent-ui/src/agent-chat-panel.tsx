"use client";

import { useMemo, useState } from "react";
import type { Message } from "@langchain/langgraph-sdk";
import { useAgent } from "./agent-provider";
import type { AgentRendererProps, AgentUiBlock } from "./types";
import { extractTextContent, formatUnknownValue, getToolCalls, getToolOutputSummary } from "./utils";

const SUMMARY_UNAVAILABLE = "Checking the information needed to continue.";

function DefaultBlockRenderer({ block }: AgentRendererProps) {
  if (block.type === "text" || block.type === "markdown") {
    return <div className="da-block da-block--text">{String(block.text ?? "")}</div>;
  }

  return <pre className="da-block da-block--json">{JSON.stringify(block, null, 2)}</pre>;
}

function AgentUiBlockRenderer({ block, message }: { block: AgentUiBlock; message?: Message }) {
  const { renderers } = useAgent();
  const Renderer = renderers[block.type] ?? DefaultBlockRenderer;
  return <Renderer block={block} message={message} />;
}

function ToolResult({ message }: { message: Message }) {
  const { tool_display_mode } = useAgent();

  if (message.type !== "tool") {
    return null;
  }

  if (tool_display_mode === "hidden") {
    return (
      <div className="da-hidden-progress" role="status" aria-live="polite">
        <span className="da-hidden-progress__dot" aria-hidden="true" />
        <span>{getToolOutputSummary(message) ?? SUMMARY_UNAVAILABLE}</span>
      </div>
    );
  }

  if (tool_display_mode === "summary") {
    return (
      <div className="da-tool-list">
        <div className="da-tool-card da-tool-card--summary">
          <div className="da-tool-card__row">
            <div className="da-tool-card__name">Working</div>
            {message.status ? (
              <span className={`da-tool-status da-tool-status--${message.status}`}>{message.status}</span>
            ) : null}
          </div>
          <div className="da-tool-summary">{getToolOutputSummary(message) ?? SUMMARY_UNAVAILABLE}</div>
        </div>
      </div>
    );
  }

  const artifact = "artifact" in message ? message.artifact : undefined;
  const artifactContent = formatUnknownValue(artifact);

  return (
    <div className="da-tool-list">
      <div className="da-tool-card">
        <div className="da-tool-card__row">
          <div className="da-tool-card__name">{message.name ?? "tool"}</div>
          {message.status ? (
            <span className={`da-tool-status da-tool-status--${message.status}`}>{message.status}</span>
          ) : null}
        </div>

        <div className="da-tool-card__meta">Call ID: {message.tool_call_id}</div>

        {artifactContent ? (
          <div className="da-tool-artifact">
            <div className="da-tool-artifact__label">Artifact</div>
            <pre className="da-tool-artifact__content">{artifactContent}</pre>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function AgentMessage({ message }: { message: Message }) {
  const { interrupt, tool_display_mode, ui } = useAgent();
  const protectedMode = tool_display_mode === "summary" || tool_display_mode === "hidden";
  const content = message.type === "tool" && protectedMode ? "" : extractTextContent(message);
  const toolCalls = getToolCalls(message);
  const latestToolCall = toolCalls[toolCalls.length - 1];
  const messageUi = ui.filter((item) => item.metadata?.message_id === message.id);

  return (
    <article className={`da-message da-message--${message.type}`}>
      <header className="da-message__header">
        <span className="da-message__role">
          {message.type === "human"
            ? "You"
            : message.type === "ai"
              ? "Agent"
              : message.type === "tool"
                ? "Tool"
                : message.type}
        </span>
      </header>

      {content ? <div className="da-message__body">{content}</div> : null}

      {message.type === "tool" ? <ToolResult message={message} /> : null}

      {toolCalls.length > 0 ? (
        tool_display_mode === "hidden" ? (
          <div className="da-hidden-progress" role="status" aria-live="polite">
            <span className="da-hidden-progress__dot" aria-hidden="true" />
            <span>{latestToolCall?.input_summary ?? SUMMARY_UNAVAILABLE}</span>
          </div>
        ) : (
          <div className="da-tool-list">
            {toolCalls.map((toolCall) => (
              <div
                key={toolCall.id}
                className={`da-tool-card${tool_display_mode === "summary" ? " da-tool-card--summary" : ""}`}
              >
                <div className="da-tool-card__name">
                  {tool_display_mode === "summary" ? "Working" : toolCall.name}
                </div>
                {tool_display_mode === "summary" ? (
                  <div className="da-tool-summary">{toolCall.input_summary ?? SUMMARY_UNAVAILABLE}</div>
                ) : (
                  <pre className="da-tool-card__args">{JSON.stringify(toolCall.args, null, 2)}</pre>
                )}
              </div>
            ))}
          </div>
        )
      ) : null}

      {messageUi.length > 0 ? (
        <div className="da-block-list">
          {messageUi.map((block, index) => (
            <AgentUiBlockRenderer key={`${message.id}-${block.type}-${index}`} block={block} message={message} />
          ))}
        </div>
      ) : null}

      {interrupt && message.type === "ai" ? (
        <div className="da-interrupt-note">Run interrupted. Use the controls below to resume or approve.</div>
      ) : null}
    </article>
  );
}

export function AgentComposer() {
  const { assistant_id, interrupt, is_loading, continue_stream, resume_interrupt, send_message, stop_stream } =
    useAgent();
  const [value, setValue] = useState("");

  const disabled = !assistant_id || is_loading;

  return (
    <div className="da-composer">
      {interrupt ? (
        <div className="da-interrupt-bar">
          <div className="da-interrupt-bar__copy">
            The agent is waiting on an interrupt payload. Resume with your own payload or continue directly.
          </div>
          <div className="da-interrupt-bar__actions">
            <button
              type="button"
              className="da-button da-button--secondary"
              onClick={() => continue_stream()}
            >
              Continue
            </button>
            <button
              type="button"
              className="da-button"
              onClick={() => resume_interrupt({ decisions: [{ type: "approve" }] })}
            >
              Approve
            </button>
          </div>
        </div>
      ) : null}

      <form
        className="da-composer__form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!value.trim()) {
            return;
          }
          send_message(value);
          setValue("");
        }}
      >
        <textarea
          className="da-composer__input"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Ask the agent a question..."
          rows={4}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (!value.trim()) {
                return;
              }
              send_message(value);
              setValue("");
            }
          }}
        />

        <div className="da-composer__actions">
          <button type="button" className="da-button da-button--ghost" onClick={() => stop_stream()}>
            Stop
          </button>
          <button type="submit" className="da-button" disabled={disabled || !value.trim()}>
            {is_loading ? "Streaming..." : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function AgentChatPanel() {
  const { is_loading, is_thread_loading, messages, todos } = useAgent();

  const orderedMessages = useMemo(() => {
    return messages.filter((message) => message.type !== "remove");
  }, [messages]);

  return (
    <section className="da-panel da-chat-panel">
      <div className="da-panel__header">
        <div>
          <div className="da-panel__eyebrow">Chat</div>
          <h2 className="da-panel__title">Agent session</h2>
        </div>
        {todos.length > 0 ? <div className="da-todo-badge">{todos.length} tasks</div> : null}
      </div>

      <div className="da-chat-panel__messages">
        {is_thread_loading ? <div className="da-empty">Loading thread...</div> : null}

        {!is_thread_loading && orderedMessages.length === 0 ? (
          <div className="da-empty">Start a new conversation to interact with your agent.</div>
        ) : null}

        {orderedMessages.map((message: Message, index: number) => (
          <AgentMessage key={message.id ?? `message-${index}`} message={message} />
        ))}

        {is_loading ? <div className="da-streaming-indicator">Agent is streaming a response...</div> : null}
      </div>

      <AgentComposer />
    </section>
  );
}
