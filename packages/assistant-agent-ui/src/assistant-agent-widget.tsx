"use client";

import { useAui, useAuiState, type ThreadMessage } from "@assistant-ui/react";
import {
  useLangGraphInterruptState,
  useLangGraphSend,
  useLangGraphUIMessages,
} from "@assistant-ui/react-langgraph";
import type { FormEvent } from "react";
import { useMemo, useState } from "react";
import { useAssistantAgent } from "./assistant-agent-context";
import { AssistantMarkdownText } from "./assistant-markdown";
import { getAssistantHiddenProgressLabel } from "./hidden-progress";
import {
  AssistantDisclosure,
  isAssistantDisclosureStatusActive,
} from "./part-disclosure";
import { splitAssistantThoughtBlocks } from "./thought-blocks";

export interface AssistantAgentWidgetProps {
  title?: string;
  show_thread_actions?: boolean;
  show_thread_ids?: boolean;
  show_context_preview?: boolean;
}

function stringifyData(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function findLastIndex<T>(
  items: readonly T[],
  predicate: (item: T, index: number) => boolean,
): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (predicate(items[index], index)) {
      return index;
    }
  }

  return -1;
}

function partContainsThoughtBlock(part: ThreadMessage["content"][number]) {
  return (
    part.type === "text" &&
    splitAssistantThoughtBlocks(part.text).some((item) => item.type === "thought")
  );
}

function getLastOperationalPartIndex(message: ThreadMessage) {
  if (message.role !== "assistant") {
    return -1;
  }

  return findLastIndex(
    message.content,
    (part) =>
      part.type === "reasoning" ||
      part.type === "tool-call" ||
      partContainsThoughtBlock(part),
  );
}

function MessagePartView({
  part,
  isAssistantMessage,
  isLatestOperationalPart,
  isLatestMessage,
  messageActive,
}: {
  part: ThreadMessage["content"][number];
  isAssistantMessage: boolean;
  isLatestOperationalPart: boolean;
  isLatestMessage: boolean;
  messageActive: boolean;
}) {
  const { renderers, tool_display_mode } = useAssistantAgent();

  if (part.type === "reasoning") {
    if (tool_display_mode === "hidden") {
      return null;
    }

    return (
      <AssistantDisclosure
        kind="reasoning"
        title="Reasoning"
        subtitle={messageActive && isLatestOperationalPart ? "Streaming" : undefined}
        active={messageActive && isLatestOperationalPart}
        highlighted={isLatestMessage && isLatestOperationalPart}
        contentClassName="aaui-reasoning__text"
      >
        {part.text}
      </AssistantDisclosure>
    );
  }

  if (part.type === "text") {
    if (!isAssistantMessage) {
      return <p className="aaui-message__text">{part.text}</p>;
    }

    const parts = splitAssistantThoughtBlocks(part.text);
    const lastThoughtIndex = findLastIndex(
      parts,
      (item) => item.type === "thought",
    );

    if (tool_display_mode === "hidden") {
      return (
        <>
          {parts.map((item, index) =>
            item.type === "text" && item.text.trim() ? (
              <AssistantMarkdownText
                key={`text-${index}`}
                className="aaui-message__markdown"
              >
                {item.text}
              </AssistantMarkdownText>
            ) : null,
          )}
        </>
      );
    }

    if (parts.length === 1 && parts[0]?.type === "text") {
      return (
        <AssistantMarkdownText className="aaui-message__markdown">
          {parts[0].text}
        </AssistantMarkdownText>
      );
    }

    return (
      <>
        {parts.map((item, index) =>
          item.type === "thought" ? (
            <AssistantDisclosure
              key={`thought-${index}`}
              kind="reasoning"
              title="Reasoning"
              subtitle={
                messageActive &&
                isLatestOperationalPart &&
                index === lastThoughtIndex
                  ? "Streaming"
                  : undefined
              }
              active={
                messageActive &&
                isLatestOperationalPart &&
                index === lastThoughtIndex
              }
              highlighted={
                isLatestMessage &&
                isLatestOperationalPart &&
                index === lastThoughtIndex
              }
              contentClassName="aaui-reasoning__text"
            >
              {item.text}
            </AssistantDisclosure>
          ) : (
            <AssistantMarkdownText
              key={`text-${index}`}
              className="aaui-message__markdown"
            >
              {item.text}
            </AssistantMarkdownText>
          ),
        )}
      </>
    );
  }

  if (part.type === "data") {
    const Renderer = renderers[part.name];

    if (Renderer) {
      return <Renderer type={part.name} data={part.data} />;
    }

    return (
      <pre className="aaui-message__data">{stringifyData(part.data)}</pre>
    );
  }

  if (part.type === "tool-call") {
    if (tool_display_mode === "hidden") {
      return null;
    }

    return (
      <AssistantDisclosure
        kind="tool"
        title={part.toolName}
        subtitle={
          part.isError
            ? "Error"
            : messageActive && isLatestOperationalPart
              ? "Running"
              : undefined
        }
        active={messageActive && isLatestOperationalPart}
        highlighted={(isLatestMessage && isLatestOperationalPart) || Boolean(part.isError)}
        defaultOpen={Boolean(part.isError)}
        className="aaui-tool-call"
      >
        <pre>{stringifyData(part.result ?? part.args)}</pre>
      </AssistantDisclosure>
    );
  }

  if (part.type === "source") {
    return (
      <a className="aaui-source" href={part.url} target="_blank" rel="noreferrer">
        {part.title ?? part.url}
      </a>
    );
  }

  if (part.type === "image") {
    return <img className="aaui-image" src={part.image} alt={part.filename ?? ""} />;
  }

  if (part.type === "file") {
    return <div className="aaui-file">{part.filename ?? part.mimeType}</div>;
  }

  return null;
}

function MessageView({
  message,
  isLatestMessage,
}: {
  message: ThreadMessage;
  isLatestMessage: boolean;
}) {
  const lastOperationalPartIndex = getLastOperationalPartIndex(message);
  const messageActive = isAssistantDisclosureStatusActive(message.status);
  const { tool_display_mode } = useAssistantAgent();
  const showHiddenProgress =
    message.role === "assistant" &&
    tool_display_mode === "hidden" &&
    lastOperationalPartIndex >= 0;

  return (
    <article className={`aaui-message aaui-message--${message.role}`}>
      <div className="aaui-message__role">
        {message.role === "assistant" ? "Assistant" : "You"}
      </div>
      <div className="aaui-message__content">
        {showHiddenProgress ? (
          <div
            className="aaui-primitives-hidden-progress"
            data-active={messageActive ? "true" : "false"}
            role="status"
            aria-live="polite"
          >
            <span
              className="aaui-primitives-hidden-progress__dot"
              aria-hidden="true"
            />
            <span>
              {getAssistantHiddenProgressLabel(
                message.content,
                messageActive,
              )}
            </span>
          </div>
        ) : null}
        {message.content.map((part, index) => (
          <MessagePartView
            key={`${part.type}-${index}`}
            part={part}
            isAssistantMessage={message.role === "assistant"}
            isLatestOperationalPart={index === lastOperationalPartIndex}
            isLatestMessage={isLatestMessage}
            messageActive={messageActive}
          />
        ))}
      </div>
    </article>
  );
}

function GlobalUiMessages() {
  const uiMessages = useLangGraphUIMessages();
  const { renderers } = useAssistantAgent();
  const globalMessages = uiMessages.filter(
    (message) => !message.metadata?.message_id,
  );

  if (globalMessages.length === 0) {
    return null;
  }

  return (
    <div className="aaui-global-ui">
      {globalMessages.map((message) => {
        const Renderer = renderers[message.name];

        return (
          <section key={message.id} className="aaui-global-ui__item">
            {Renderer ? (
              <Renderer
                type={message.name}
                data={message.props}
                metadata={message.metadata}
                message_id={message.metadata?.message_id}
              />
            ) : (
              <pre>{stringifyData(message.props)}</pre>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Composer() {
  const send = useLangGraphSend();
  const isRunning = useAuiState((state) => state.thread.isRunning);
  const [content, setContent] = useState("");

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = content.trim();

    if (!trimmed || isRunning) {
      return;
    }

    setContent("");
    void send([{ type: "human", content: trimmed }], {});
  };

  return (
    <form className="aaui-composer" onSubmit={handleSubmit}>
      <textarea
        value={content}
        onChange={(event) => setContent(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder="Ask the agent..."
        rows={1}
      />
      <button type="submit" disabled={!content.trim() || isRunning}>
        Send
      </button>
    </form>
  );
}

function InterruptActions() {
  const interrupt = useLangGraphInterruptState();
  const send = useLangGraphSend();
  const { interrupt_actions } = useAssistantAgent();

  if (!interrupt) {
    return null;
  }

  return (
    <div className="aaui-interrupt">
      <div>
        <strong>Action required</strong>
        <pre>{stringifyData(interrupt.value)}</pre>
      </div>
      <div className="aaui-interrupt__actions">
        {interrupt_actions.map((action) => (
          <button
            key={action.id}
            type="button"
            onClick={() =>
              void send([], {
                command: { resume: action.resume_value } as never,
              })
            }
          >
            {action.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ContextPreview() {
  const { resolve_current_page_context } = useAssistantAgent();
  const [preview, setPreview] = useState<string>("{}");

  return (
    <details className="aaui-context-preview">
      <summary
        onClick={() => {
          void resolve_current_page_context().then((context) => {
            setPreview(stringifyData(context));
          });
        }}
      >
        Page context
      </summary>
      <pre>{preview}</pre>
    </details>
  );
}

export function AssistantAgentWidget({
  title = "Assistant",
  show_thread_actions = true,
  show_thread_ids = true,
  show_context_preview = false,
}: AssistantAgentWidgetProps) {
  const aui = useAui();
  const messages = useAuiState((state) => state.thread.messages);
  const isRunning = useAuiState((state) => state.thread.isRunning);
  const isLoading = useAuiState((state) => state.thread.isLoading);
  const threadId = useAuiState(
    (state) => state.threadListItem.externalId ?? state.threadListItem.remoteId,
  );
  const statusLabel = useMemo(() => {
    if (isLoading) {
      return "Loading";
    }

    return isRunning ? "Streaming" : "Ready";
  }, [isLoading, isRunning]);

  return (
    <section className="aaui-root">
      <header className="aaui-header">
        <div>
          <span className="aaui-eyebrow">assistant-ui runtime</span>
          <h2>{title}</h2>
          {show_thread_ids && threadId ? <p>Thread {threadId}</p> : null}
        </div>
        <div className="aaui-header__actions">
          <span className="aaui-status">{statusLabel}</span>
          {show_thread_actions ? (
            <button
              type="button"
              onClick={() => void aui.threads().switchToNewThread()}
            >
              New thread
            </button>
          ) : null}
        </div>
      </header>

      <div className="aaui-thread">
        {messages.length === 0 ? (
          <div className="aaui-empty">Start a conversation with the agent.</div>
        ) : (
          messages.map((message, index) => (
            <MessageView
              key={message.id}
              message={message}
              isLatestMessage={index === messages.length - 1}
            />
          ))
        )}
        <GlobalUiMessages />
      </div>

      <InterruptActions />
      {show_context_preview ? <ContextPreview /> : null}
      <Composer />
    </section>
  );
}
