"use client";

import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  SelectionToolbarPrimitive,
  ThreadListItemPrimitive,
  ThreadListPrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  useMessageTiming,
  type DataMessagePartProps,
  type FileMessagePartProps,
  type ImageMessagePartProps,
  type QuoteInfo,
  type MessagePartStatus,
  type ReasoningMessagePartProps,
  type SourceMessagePartProps,
  type TextMessagePartProps,
  type ToolCallMessagePartStatus,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react";
import {
  useLangGraphInterruptState,
  useLangGraphSend,
  useLangGraphUIMessages,
  type LangChainMessage,
} from "@assistant-ui/react-langgraph";
import type { FormEvent, PropsWithChildren } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAssistantAgent } from "./assistant-agent-context";
import { AssistantMarkdownText } from "./assistant-markdown";
import { getAssistantHiddenProgressLabel } from "./hidden-progress";
import {
  AssistantDisclosure,
  isAssistantDisclosureStatusActive,
} from "./part-disclosure";
import { splitAssistantThoughtBlocks } from "./thought-blocks";

export interface AssistantAgentThreadProps {
  title?: string;
  show_thread_actions?: boolean;
  show_thread_ids?: boolean;
  show_context_preview?: boolean;
}

type IconName =
  | "arrow-down"
  | "arrow-left"
  | "arrow-right"
  | "check"
  | "copy"
  | "quote"
  | "refresh"
  | "send"
  | "spark"
  | "square"
  | "x";

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, string[]> = {
    "arrow-down": ["M12 5v14", "M19 12l-7 7-7-7"],
    "arrow-left": ["M19 12H5", "M12 19l-7-7 7-7"],
    "arrow-right": ["M5 12h14", "M12 5l7 7-7 7"],
    check: ["M20 6 9 17l-5-5"],
    copy: ["M8 8h11v11H8z", "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"],
    quote: ["M3 21c3 0 6-2 6-7V5H3v8h4c0 3-1 5-4 6v2Z", "M14 21c3 0 6-2 6-7V5h-6v8h4c0 3-1 5-4 6v2Z"],
    refresh: ["M21 12a9 9 0 1 1-2.64-6.36", "M21 3v6h-6"],
    send: ["M22 2 11 13", "M22 2 15 22l-4-9-9-4Z"],
    spark: ["M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7Z", "M19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7Z"],
    square: ["M6 6h12v12H6z"],
    x: ["M18 6 6 18", "M6 6l12 12"],
  };

  return (
    <svg
      aria-hidden="true"
      className="aaui-primitives-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name].map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}

type AssistantAgentMessagePart = {
  type: string;
  text?: string;
  status?: MessagePartStatus | ToolCallMessagePartStatus;
};

type AssistantWorkStep = {
  id: string;
  kind: "reasoning" | "tool";
  title: string;
  statusLabel?: string;
  active: boolean;
  error: boolean;
  content: string;
};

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

function hasThoughtBlocks(text: string | undefined): boolean {
  if (!text) {
    return false;
  }

  return splitAssistantThoughtBlocks(text).some(
    (part) => part.type === "thought" && part.text.trim().length > 0,
  );
}

function isAssistantWorkPart(part: AssistantAgentMessagePart): boolean {
  return (
    part.type === "reasoning" ||
    part.type === "tool-call" ||
    (part.type === "text" && hasThoughtBlocks(part.text))
  );
}

function isAssistantWorkPartActive(part: AssistantAgentMessagePart): boolean {
  return isAssistantWorkPart(part) && isAssistantDisclosureStatusActive(part.status);
}

function formatWorkDuration(durationMs: number): string {
  const totalSeconds = Math.max(1, Math.round(durationMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }

  return `${seconds}s`;
}

function normalizeTimingDuration(duration: number | undefined): number | null {
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }

  return duration;
}

function useAssistantWorkDuration({
  active,
  hasWork,
}: {
  active: boolean;
  hasWork: boolean;
}): number | null {
  const timing = useMessageTiming();
  const messageId = useAuiState((state) => state.message.id);
  const createdAtMs = useAuiState((state) => {
    const value = state.message.createdAt;
    if (value instanceof Date) {
      return value.getTime();
    }

    if (typeof value === "string" || typeof value === "number") {
      const parsed = new Date(value).getTime();
      return Number.isFinite(parsed) ? parsed : null;
    }

    return null;
  });
  const metadataDurationMs = normalizeTimingDuration(timing?.totalStreamTime);
  const [fallbackStartMs, setFallbackStartMs] = useState<number | null>(null);
  const [fallbackEndMs, setFallbackEndMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setFallbackStartMs(null);
    setFallbackEndMs(null);
    setNowMs(Date.now());
  }, [messageId]);

  useEffect(() => {
    if (!hasWork || metadataDurationMs !== null) {
      return;
    }

    if (active) {
      setFallbackStartMs((current) => current ?? createdAtMs ?? Date.now());
      setFallbackEndMs(null);
      return;
    }

    setFallbackEndMs((current) => {
      if (current !== null || fallbackStartMs === null) {
        return current;
      }

      return Date.now();
    });
  }, [active, createdAtMs, fallbackStartMs, hasWork, metadataDurationMs]);

  useEffect(() => {
    if (!active || !hasWork || fallbackStartMs === null || metadataDurationMs !== null) {
      return;
    }

    const intervalId = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [active, fallbackStartMs, hasWork, metadataDurationMs]);

  if (metadataDurationMs !== null) {
    return metadataDurationMs;
  }

  if (fallbackStartMs === null) {
    return null;
  }

  const endMs = fallbackEndMs ?? (active ? nowMs : Date.now());
  return Math.max(0, endMs - fallbackStartMs);
}

function getAssistantWorkLabel({
  active,
  durationMs,
}: {
  active: boolean;
  durationMs: number | null;
}): string {
  if (durationMs === null) {
    return active ? "Working" : "Work details";
  }

  const duration = formatWorkDuration(durationMs);
  return active ? `Working for ${duration}` : `Worked for ${duration}`;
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

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }

  return undefined;
}

function buildAssistantWorkSteps(
  parts: readonly AssistantAgentMessagePart[],
): AssistantWorkStep[] {
  const steps: AssistantWorkStep[] = [];

  parts.forEach((part, partIndex) => {
    const record = part as AssistantAgentMessagePart & Record<string, unknown>;
    const active = isAssistantDisclosureStatusActive(part.status);

    if (part.type === "reasoning") {
      const content = typeof part.text === "string" ? part.text.trim() : "";

      if (content) {
        steps.push({
          id: `reasoning-${partIndex}`,
          kind: "reasoning",
          title: "Reasoning",
          statusLabel: active ? "Streaming" : undefined,
          active,
          error: false,
          content,
        });
      }

      return;
    }

    if (part.type === "tool-call") {
      const isError = Boolean(record.isError ?? record.is_error);

      steps.push({
        id: `tool-${partIndex}`,
        kind: "tool",
        title:
          firstString(record.toolName, record.tool_name, record.name) ??
          "Tool call",
        statusLabel: isError ? "Error" : active ? "Running" : undefined,
        active,
        error: isError,
        content: stringifyData(record.result ?? record.args),
      });

      return;
    }

    if (part.type === "text" && part.text) {
      splitAssistantThoughtBlocks(part.text).forEach((thoughtPart, thoughtIndex) => {
        if (thoughtPart.type !== "thought") {
          return;
        }

        const content = thoughtPart.text.trim();

        if (!content) {
          return;
        }

        steps.push({
          id: `text-${partIndex}-thought-${thoughtIndex}`,
          kind: "reasoning",
          title: "Reasoning",
          statusLabel: active ? "Streaming" : undefined,
          active,
          error: false,
          content,
        });
      });
    }
  });

  return steps;
}

function usePartGroupDisclosureState({
  startIndex,
  endIndex,
  type,
}: {
  startIndex: number;
  endIndex: number;
  type: "reasoning" | "tool-call";
}) {
  const parts = useAuiState((state) => state.message.parts);
  const isLastMessage = useAuiState((state) => state.message.isLast);
  const groupParts = parts.slice(startIndex, endIndex + 1);
  const active = groupParts.some((part) =>
    isAssistantDisclosureStatusActive(part.status),
  );
  const latestIndex = findLastIndex(parts, (part) => part.type === type);
  const highlighted =
    active ||
    (isLastMessage && latestIndex >= startIndex && latestIndex <= endIndex);

  return {
    active,
    highlighted,
    count: Math.max(0, endIndex - startIndex + 1),
  };
}

function AssistantTextPart({ text, status }: TextMessagePartProps) {
  const role = useAuiState((state) => state.message.role);
  const parts = splitAssistantThoughtBlocks(text);
  const isLastMessage = useAuiState((state) => state.message.isLast);
  const lastThoughtIndex = findLastIndex(
    parts,
    (part) => part.type === "thought",
  );

  if (role !== "assistant") {
    return <div className="aaui-primitives-text">{text}</div>;
  }

  if (parts.length === 1 && parts[0]?.type === "text") {
    return (
      <AssistantMarkdownText className="aaui-primitives-markdown">
        {parts[0].text}
      </AssistantMarkdownText>
    );
  }

  return (
    <>
      {parts.map((part, index) =>
        part.type === "thought" ? (
          <AssistantDisclosure
            key={`thought-${index}`}
            kind="reasoning"
            title="Reasoning"
            subtitle={
              isAssistantDisclosureStatusActive(status) &&
              index === lastThoughtIndex
                ? "Streaming"
                : undefined
            }
            active={
              isAssistantDisclosureStatusActive(status) &&
              index === lastThoughtIndex
            }
            highlighted={isLastMessage && index === lastThoughtIndex}
            contentClassName="aaui-primitives-reasoning-text"
          >
            {part.text}
          </AssistantDisclosure>
        ) : (
          <AssistantMarkdownText
            key={`text-${index}`}
            className="aaui-primitives-markdown"
          >
            {part.text}
          </AssistantMarkdownText>
        ),
      )}
    </>
  );
}

function AssistantAnswerTextPart({ text }: TextMessagePartProps) {
  const role = useAuiState((state) => state.message.role);

  if (role !== "assistant") {
    return <div className="aaui-primitives-text">{text}</div>;
  }

  const textParts = splitAssistantThoughtBlocks(text)
    .filter((part) => part.type === "text" && part.text.trim().length > 0)
    .map((part) => part.text.trim());

  if (textParts.length === 0) {
    return null;
  }

  return (
    <>
      {textParts.map((part, index) => (
        <AssistantMarkdownText
          key={`answer-text-${index}`}
          className="aaui-primitives-markdown"
        >
          {part}
        </AssistantMarkdownText>
      ))}
    </>
  );
}

function AssistantWorkTextPart({ text }: TextMessagePartProps) {
  const thoughtParts = splitAssistantThoughtBlocks(text)
    .filter((part) => part.type === "thought" && part.text.trim().length > 0)
    .map((part) => part.text.trim());

  if (thoughtParts.length === 0) {
    return null;
  }

  return (
    <>
      {thoughtParts.map((part, index) => (
        <section key={`work-thought-${index}`} className="aaui-primitives-work-detail">
          <div className="aaui-primitives-work-detail__label">Reasoning</div>
          <div className="aaui-primitives-reasoning-text">{part}</div>
        </section>
      ))}
    </>
  );
}

function AssistantReasoningPart({ text }: ReasoningMessagePartProps) {
  return <div className="aaui-primitives-reasoning-text">{text}</div>;
}

function AssistantSourcePart({ title, url }: SourceMessagePartProps) {
  return (
    <a className="aaui-primitives-source" href={url} target="_blank" rel="noreferrer">
      {title ?? url}
    </a>
  );
}

function AssistantImagePart({ image, filename }: ImageMessagePartProps) {
  return <img className="aaui-primitives-image" src={image} alt={filename ?? ""} />;
}

function AssistantFilePart({ filename, mimeType }: FileMessagePartProps) {
  return <div className="aaui-primitives-file">{filename ?? mimeType}</div>;
}

function AssistantDataPart(props: DataMessagePartProps) {
  const { renderers } = useAssistantAgent();
  const Renderer = renderers[props.name];

  if (Renderer) {
    return <Renderer type={props.name} data={props.data} />;
  }

  return <pre className="aaui-primitives-pre">{stringifyData(props.data)}</pre>;
}

function AssistantToolPart({
  toolName,
  args,
  result,
  isError,
  status,
}: ToolCallMessagePartProps) {
  const active = isAssistantDisclosureStatusActive(status);

  return (
    <AssistantDisclosure
      kind="tool"
      title={toolName}
      subtitle={isError ? "Error" : active ? "Running" : undefined}
      active={active}
      highlighted={Boolean(isError)}
      defaultOpen={Boolean(isError)}
      className="aaui-primitives-tool"
    >
      <pre>{stringifyData(result ?? args)}</pre>
    </AssistantDisclosure>
  );
}

function AssistantWorkToolPart({
  toolName,
  args,
  result,
  isError,
  status,
}: ToolCallMessagePartProps) {
  const active = isAssistantDisclosureStatusActive(status);

  return (
    <section
      className="aaui-primitives-work-detail aaui-primitives-work-detail--tool"
      data-active={active ? "true" : "false"}
      data-error={isError ? "true" : "false"}
    >
      <div className="aaui-primitives-work-detail__label">
        {toolName}
        {isError ? <span>Error</span> : active ? <span>Running</span> : null}
      </div>
      <pre>{stringifyData(result ?? args)}</pre>
    </section>
  );
}

function AssistantWorkReasoningGroup({ children }: PropsWithChildren) {
  return (
    <section className="aaui-primitives-work-detail-group">
      <div className="aaui-primitives-work-detail-group__label">Reasoning</div>
      {children}
    </section>
  );
}

function AssistantWorkToolGroup({
  children,
  startIndex,
  endIndex,
}: PropsWithChildren<{ startIndex: number; endIndex: number }>) {
  const count = Math.max(0, endIndex - startIndex + 1);

  return (
    <section className="aaui-primitives-work-detail-group">
      <div className="aaui-primitives-work-detail-group__label">
        {count === 1 ? "Tool call" : `${count} tool calls`}
      </div>
      {children}
    </section>
  );
}

function AssistantWorkStepPager({ active }: { active: boolean }) {
  const parts = useAuiState((state) => state.message.parts);
  const steps = useMemo(
    () => buildAssistantWorkSteps(parts as readonly AssistantAgentMessagePart[]),
    [parts],
  );
  const latestActiveIndex = findLastIndex(steps, (step) => step.active);
  const latestIndex =
    latestActiveIndex >= 0 ? latestActiveIndex : Math.max(0, steps.length - 1);
  const [selectedIndex, setSelectedIndex] = useState(latestIndex);
  const [followLatest, setFollowLatest] = useState(true);
  const selectedStep = steps[selectedIndex] ?? steps[latestIndex];
  const displayIndex = selectedStep
    ? steps.findIndex((step) => step.id === selectedStep.id)
    : -1;
  const currentIndex = displayIndex >= 0 ? displayIndex : latestIndex;
  const canGoPrevious = currentIndex > 0;
  const canGoNext = currentIndex >= 0 && currentIndex < steps.length - 1;

  useEffect(() => {
    if (steps.length === 0) {
      setSelectedIndex(0);
      setFollowLatest(true);
      return;
    }

    setSelectedIndex((current) => {
      if (followLatest || current >= steps.length) {
        return latestIndex;
      }

      return current;
    });
  }, [followLatest, latestIndex, steps.length]);

  useEffect(() => {
    if (active) {
      setFollowLatest(true);
    }
  }, [active]);

  if (!selectedStep) {
    return null;
  }

  const goToStep = (nextIndex: number) => {
    const boundedIndex = Math.min(Math.max(0, nextIndex), steps.length - 1);
    setSelectedIndex(boundedIndex);
    setFollowLatest(boundedIndex === steps.length - 1);
  };

  return (
    <div className="aaui-primitives-work-stepper">
      <div className="aaui-primitives-work-stepper__header">
        <div className="aaui-primitives-work-stepper__title">
          <span>{selectedStep.title}</span>
          {selectedStep.statusLabel ? <span>{selectedStep.statusLabel}</span> : null}
        </div>
        <div className="aaui-primitives-work-stepper__controls">
          <span className="aaui-primitives-work-stepper__count">
            {currentIndex + 1} / {steps.length}
          </span>
          <button
            type="button"
            className="aaui-primitives-icon-button aaui-primitives-work-stepper__button"
            aria-label="Previous work step"
            title="Previous work step"
            disabled={!canGoPrevious}
            onClick={() => goToStep(currentIndex - 1)}
          >
            <Icon name="arrow-left" />
          </button>
          <button
            type="button"
            className="aaui-primitives-icon-button aaui-primitives-work-stepper__button"
            aria-label="Next work step"
            title="Next work step"
            disabled={!canGoNext}
            onClick={() => goToStep(currentIndex + 1)}
          >
            <Icon name="arrow-right" />
          </button>
        </div>
      </div>
      <section
        className="aaui-primitives-work-detail aaui-primitives-work-detail--single"
        data-active={selectedStep.active ? "true" : "false"}
        data-error={selectedStep.error ? "true" : "false"}
        data-kind={selectedStep.kind}
      >
        {selectedStep.kind === "tool" ? (
          <pre>{selectedStep.content}</pre>
        ) : (
          <div className="aaui-primitives-reasoning-text">
            {selectedStep.content}
          </div>
        )}
      </section>
    </div>
  );
}

function NullPart() {
  return null;
}

function NullGroup() {
  return null;
}

function AssistantReasoningGroup({
  children,
  startIndex,
  endIndex,
}: PropsWithChildren<{ startIndex: number; endIndex: number }>) {
  const { active, highlighted } = usePartGroupDisclosureState({
    startIndex,
    endIndex,
    type: "reasoning",
  });

  return (
    <AssistantDisclosure
      kind="reasoning"
      title="Reasoning"
      subtitle={active ? "Streaming" : undefined}
      active={active}
      highlighted={highlighted}
      className="aaui-primitives-reasoning-group"
      contentClassName="aaui-primitives-reasoning-group__content"
    >
      {children}
    </AssistantDisclosure>
  );
}

function AssistantToolGroup({
  children,
  startIndex,
  endIndex,
}: PropsWithChildren<{ startIndex: number; endIndex: number }>) {
  const { active, highlighted, count } = usePartGroupDisclosureState({
    startIndex,
    endIndex,
    type: "tool-call",
  });

  return (
    <AssistantDisclosure
      kind="tool"
      title={count === 1 ? "Tool call" : `${count} tool calls`}
      subtitle={active ? "Running" : undefined}
      active={active}
      highlighted={highlighted}
      className="aaui-primitives-tool-group"
      contentClassName="aaui-primitives-tool-group__content"
    >
      {children}
    </AssistantDisclosure>
  );
}

function AssistantMessageParts({
  mode = "all",
}: {
  mode?: "all" | "answer" | "work";
}) {
  const components = useMemo(() => {
    if (mode === "answer") {
      return {
        Text: AssistantAnswerTextPart,
        Reasoning: NullPart,
        Source: AssistantSourcePart,
        Image: AssistantImagePart,
        File: AssistantFilePart,
        data: {
          Fallback: AssistantDataPart,
        },
        tools: {
          Fallback: NullPart,
        },
        ToolGroup: NullGroup,
        ReasoningGroup: NullGroup,
        Empty: NullPart,
      };
    }

    if (mode === "work") {
      return {
        Text: AssistantWorkTextPart,
        Reasoning: AssistantReasoningPart,
        Source: NullPart,
        Image: NullPart,
        File: NullPart,
        data: {
          Fallback: NullPart,
        },
        tools: {
          Fallback: AssistantWorkToolPart,
        },
        ToolGroup: AssistantWorkToolGroup,
        ReasoningGroup: AssistantWorkReasoningGroup,
        Empty: NullPart,
      };
    }

    return {
      Text: AssistantTextPart,
      Reasoning: AssistantReasoningPart,
      Source: AssistantSourcePart,
      Image: AssistantImagePart,
      File: AssistantFilePart,
      data: {
        Fallback: AssistantDataPart,
      },
      tools: {
        Fallback: AssistantToolPart,
      },
      ToolGroup: AssistantToolGroup,
      ReasoningGroup: AssistantReasoningGroup,
    };
  }, [mode]);

  return (
    <MessagePrimitive.Parts
      components={components}
      unstable_showEmptyOnNonTextEnd={mode !== "all" ? false : undefined}
    />
  );
}

function AssistantWorkSummary() {
  const { tool_display_mode } = useAssistantAgent();
  const parts = useAuiState((state) => state.message.parts);
  const messageStatus = useAuiState((state) => state.message.status);
  const hasWork = parts.some(isAssistantWorkPart);
  const active =
    isAssistantDisclosureStatusActive(messageStatus) ||
    parts.some(isAssistantWorkPartActive);
  const durationMs = useAssistantWorkDuration({
    active,
    hasWork: hasWork && tool_display_mode !== "hidden",
  });
  const label = getAssistantWorkLabel({ active, durationMs });

  if (!hasWork) {
    return null;
  }

  if (tool_display_mode === "hidden") {
    return (
      <div
        className="aaui-primitives-hidden-progress"
        data-active={active ? "true" : "false"}
        role="status"
        aria-live="polite"
      >
        <span
          className="aaui-primitives-hidden-progress__dot"
          aria-hidden="true"
        />
        <span>{getAssistantHiddenProgressLabel(parts, active)}</span>
      </div>
    );
  }

  return (
    <AssistantDisclosure
      kind="reasoning"
      title={label}
      active={active}
      showIcon={false}
      className="aaui-primitives-work-summary"
      contentClassName="aaui-primitives-work-summary__content"
    >
      <AssistantWorkStepPager active={active} />
    </AssistantDisclosure>
  );
}

function UserActionBar() {
  return (
    <ActionBarPrimitive.Root
      className="aaui-primitives-action-bar aaui-primitives-action-bar--user"
      autohide="not-last"
      autohideFloat="single-branch"
    >
      <ActionBarPrimitive.Copy
        className="aaui-primitives-icon-button"
        title="Copy message"
        aria-label="Copy message"
      >
        <Icon name="copy" />
      </ActionBarPrimitive.Copy>
    </ActionBarPrimitive.Root>
  );
}

function AssistantActionBar() {
  return (
    <ActionBarPrimitive.Root
      className="aaui-primitives-action-bar"
      autohide="not-last"
      autohideFloat="single-branch"
    >
      <ActionBarPrimitive.Copy
        className="aaui-primitives-icon-button"
        copiedDuration={1400}
        title="Copy message"
        aria-label="Copy message"
      >
        <Icon name="copy" />
      </ActionBarPrimitive.Copy>
    </ActionBarPrimitive.Root>
  );
}

function QuoteBlock({ text }: QuoteInfo) {
  return (
    <blockquote className="aaui-primitives-quote">
      <span className="aaui-primitives-quote__icon" aria-hidden="true">
        <Icon name="quote" />
      </span>
      <span className="aaui-primitives-quote__text">{text}</span>
    </blockquote>
  );
}

function AssistantMessage() {
  return (
    <MessagePrimitive.Root className="aaui-primitives-message aaui-primitives-message--assistant">
      <div className="aaui-primitives-message__avatar" aria-hidden="true">
        <Icon name="spark" />
      </div>
      <div className="aaui-primitives-message__body">
        <div className="aaui-primitives-message__content">
          <AssistantWorkSummary />
          <AssistantMessageParts mode="answer" />
        </div>
        <div className="aaui-primitives-message__footer">
          <AssistantActionBar />
        </div>
      </div>
    </MessagePrimitive.Root>
  );
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="aaui-primitives-message aaui-primitives-message--user">
      <div className="aaui-primitives-message__body">
        <div className="aaui-primitives-message__content">
          <MessagePrimitive.Quote>
            {(quote) => <QuoteBlock {...quote} />}
          </MessagePrimitive.Quote>
          <AssistantMessageParts />
        </div>
        <div className="aaui-primitives-message__footer">
          <UserActionBar />
        </div>
      </div>
    </MessagePrimitive.Root>
  );
}

function ThreadMessage() {
  const role = useAuiState((state) => state.message.role);

  if (role === "user") {
    return <UserMessage />;
  }

  return <AssistantMessage />;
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
    <div className="aaui-primitives-global-ui">
      {globalMessages.map((message) => {
        const Renderer = renderers[message.name];

        return (
          <section key={message.id} className="aaui-primitives-global-ui__item">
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

function InterruptActions() {
  const interrupt = useLangGraphInterruptState();
  const send = useLangGraphSend();
  const { interrupt_actions } = useAssistantAgent();

  if (!interrupt) {
    return null;
  }

  return (
    <div className="aaui-primitives-interrupt">
      <div>
        <strong>Action required</strong>
        <pre>{stringifyData(interrupt.value)}</pre>
      </div>
      <div className="aaui-primitives-interrupt__actions">
        {interrupt_actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className="aaui-primitives-button aaui-primitives-button--secondary"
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
    <details className="aaui-primitives-context-preview">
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

function ComposerQuotePreview() {
  return (
    <ComposerPrimitive.Quote className="aaui-primitives-composer-quote">
      <span className="aaui-primitives-composer-quote__icon" aria-hidden="true">
        <Icon name="quote" />
      </span>
      <ComposerPrimitive.QuoteText className="aaui-primitives-composer-quote__text" />
      <ComposerPrimitive.QuoteDismiss
        className="aaui-primitives-composer-quote__dismiss"
        title="Dismiss quote"
        aria-label="Dismiss quote"
      >
        <Icon name="x" />
      </ComposerPrimitive.QuoteDismiss>
    </ComposerPrimitive.Quote>
  );
}

function SelectionToolbar() {
  return (
    <SelectionToolbarPrimitive.Root className="aaui-primitives-selection-toolbar">
      <SelectionToolbarPrimitive.Quote
        className="aaui-primitives-selection-toolbar__button"
        title="Quote selected text"
        aria-label="Quote selected text"
      >
        <Icon name="quote" />
        <span>Quote</span>
      </SelectionToolbarPrimitive.Quote>
    </SelectionToolbarPrimitive.Root>
  );
}

function AssistantComposer() {
  const aui = useAui();
  const send = useLangGraphSend();
  const quote = useAuiState((state) => state.composer.quote);
  const text = useAuiState((state) => state.composer.text);
  const runConfig = useAuiState((state) => state.composer.runConfig);
  const isRunning = useAuiState((state) => state.thread.isRunning);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!quote) {
      return;
    }

    event.preventDefault();

    if (isRunning || !text.trim()) {
      return;
    }

    const message = {
      type: "human",
      content: text,
      additional_kwargs: {
        metadata: {
          quote,
        },
      },
    } satisfies LangChainMessage;

    void send([message], { runConfig });
    aui.thread().composer().setText("");
    aui.thread().composer().setQuote(undefined);
  };

  return (
    <ComposerPrimitive.Root
      className="aaui-primitives-composer"
      onSubmit={handleSubmit}
    >
      <ComposerQuotePreview />
      <ComposerPrimitive.Input
        className="aaui-primitives-composer__input"
        placeholder="Ask anything about this workspace..."
        rows={1}
        autoFocus
      />
      <div className="aaui-primitives-composer__actions">
        <AuiIf condition={(state) => state.thread.isRunning}>
          <ComposerPrimitive.Cancel
            className="aaui-primitives-composer__button aaui-primitives-composer__button--stop"
            title="Stop generating"
            aria-label="Stop generating"
          >
            <Icon name="square" />
          </ComposerPrimitive.Cancel>
        </AuiIf>
        <AuiIf condition={(state) => !state.thread.isRunning}>
          <ComposerPrimitive.Send
            className="aaui-primitives-composer__button aaui-primitives-composer__button--send"
            title="Send message"
            aria-label="Send message"
          >
            <Icon name="send" />
          </ComposerPrimitive.Send>
        </AuiIf>
      </div>
    </ComposerPrimitive.Root>
  );
}

function ThreadWelcome({ title }: { title: string }) {
  return (
    <div className="aaui-primitives-welcome">
      <div className="aaui-primitives-welcome__mark" aria-hidden="true">
        <Icon name="spark" />
      </div>
      <h1>{title}</h1>
      <p>
        Ask a question about the current page, selected records, or business data.
      </p>
    </div>
  );
}

function ThreadScrollToBottom() {
  return (
    <ThreadPrimitive.ScrollToBottom
      className="aaui-primitives-scroll-button"
      title="Scroll to bottom"
      aria-label="Scroll to bottom"
    >
      <Icon name="arrow-down" />
    </ThreadPrimitive.ScrollToBottom>
  );
}

function shortThreadId(threadId: string | undefined) {
  if (!threadId) {
    return "";
  }

  return threadId.length > 8 ? threadId.slice(0, 8) : threadId;
}

function AssistantThreadListItem({
  show_thread_ids,
}: {
  show_thread_ids: boolean;
}) {
  const threadId = useAuiState(
    (state) => state.threadListItem.externalId ?? state.threadListItem.remoteId,
  );

  return (
    <ThreadListItemPrimitive.Root className="aaui-primitives-thread-item">
      <ThreadListItemPrimitive.Trigger className="aaui-primitives-thread-item__trigger">
        <span className="aaui-primitives-thread-item__title">
          <ThreadListItemPrimitive.Title fallback="New thread" />
        </span>
        {show_thread_ids && threadId ? (
          <span className="aaui-primitives-thread-item__meta">
            {shortThreadId(threadId)}
          </span>
        ) : null}
      </ThreadListItemPrimitive.Trigger>
    </ThreadListItemPrimitive.Root>
  );
}

function AssistantThreadHistory({
  collapsed,
  onCollapsedChange,
  show_thread_ids,
}: {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  show_thread_ids: boolean;
}) {
  const aui = useAui();
  const isLoading = useAuiState((state) => state.threads.isLoading);
  const isRunning = useAuiState((state) => state.thread.isRunning);
  const threadCount = useAuiState((state) => state.threads.threadIds.length);
  const wasRunningRef = useRef(false);

  useEffect(() => {
    void aui.threads().reload();
  }, [aui]);

  useEffect(() => {
    if (wasRunningRef.current && !isRunning) {
      void aui.threads().reload();
    }

    wasRunningRef.current = isRunning;
  }, [aui, isRunning]);

  return (
    <aside
      className={
        collapsed
          ? "aaui-primitives-history aaui-primitives-history--collapsed"
          : "aaui-primitives-history"
      }
      aria-label={collapsed ? "Assistant threads, collapsed" : "Assistant threads"}
      data-collapsed={collapsed}
    >
      <div className="aaui-primitives-history__header">
        {collapsed ? (
          <span
            className="aaui-primitives-history__collapsed-label"
            aria-hidden="true"
          >
            Threads
          </span>
        ) : (
          <div>
            <span>Threads</span>
            <strong>{isLoading ? "Loading" : `${threadCount} recent`}</strong>
          </div>
        )}
        <div className="aaui-primitives-history__actions">
          {!collapsed ? (
            <button
              type="button"
              className="aaui-primitives-icon-button"
              title="Refresh threads"
              aria-label="Refresh threads"
              onClick={() => void aui.threads().reload()}
            >
              <Icon name="refresh" />
            </button>
          ) : null}
          <button
            type="button"
            className="aaui-primitives-icon-button"
            title={collapsed ? "Show threads" : "Hide threads"}
            aria-label={collapsed ? "Show threads" : "Hide threads"}
            aria-expanded={!collapsed}
            onClick={() => onCollapsedChange(!collapsed)}
          >
            <Icon name={collapsed ? "arrow-right" : "arrow-left"} />
          </button>
        </div>
      </div>

      {!collapsed ? (
        <ThreadListPrimitive.Root className="aaui-primitives-thread-list">
          <ThreadListPrimitive.Items>
            {() => (
              <AssistantThreadListItem show_thread_ids={show_thread_ids} />
            )}
          </ThreadListPrimitive.Items>
          {!isLoading && threadCount === 0 ? (
            <div className="aaui-primitives-thread-list__empty">
              No previous threads
            </div>
          ) : null}
        </ThreadListPrimitive.Root>
      ) : null}
    </aside>
  );
}

export function AssistantAgentThread({
  title = "Assistant",
  show_thread_actions = true,
  show_thread_ids = true,
  show_context_preview = false,
}: AssistantAgentThreadProps) {
  const [isHistoryCollapsed, setIsHistoryCollapsed] = useState(false);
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
    <section className="aaui-primitives-root">
      <div className="aaui-primitives-topbar">
        <div className="aaui-primitives-topbar__title">
          <span className="aaui-primitives-topbar__eyebrow">AI assistant</span>
          <strong>{title}</strong>
          {show_thread_ids && threadId ? <span>Thread {threadId}</span> : null}
        </div>
        <div className="aaui-primitives-topbar__actions">
          <span className="aaui-primitives-status" data-running={isRunning}>
            {statusLabel}
          </span>
          {show_thread_actions ? (
            <ThreadListPrimitive.New
              className="aaui-primitives-button aaui-primitives-button--secondary"
            >
              New thread
            </ThreadListPrimitive.New>
          ) : null}
        </div>
      </div>

      <div
        className={
          show_thread_actions && isHistoryCollapsed
            ? "aaui-primitives-main aaui-primitives-main--history-collapsed"
            : show_thread_actions
              ? "aaui-primitives-main"
              : "aaui-primitives-main aaui-primitives-main--no-history"
        }
      >
        {show_thread_actions ? (
          <AssistantThreadHistory
            collapsed={isHistoryCollapsed}
            onCollapsedChange={setIsHistoryCollapsed}
            show_thread_ids={show_thread_ids}
          />
        ) : null}

        <ThreadPrimitive.Root className="aaui-primitives-thread">
          <ThreadPrimitive.Viewport
            className="aaui-primitives-viewport"
            turnAnchor="top"
            autoScroll
            scrollToBottomOnRunStart
            scrollToBottomOnInitialize
            scrollToBottomOnThreadSwitch
          >
            <div className="aaui-primitives-thread-shell">
              <AuiIf condition={(state) => state.thread.isEmpty}>
                <ThreadWelcome title={title} />
              </AuiIf>

              <div className="aaui-primitives-message-list">
                <ThreadPrimitive.Messages>{() => <ThreadMessage />}</ThreadPrimitive.Messages>
              </div>

              <GlobalUiMessages />

              <ThreadPrimitive.ViewportFooter className="aaui-primitives-viewport-footer">
                <ThreadScrollToBottom />
                <AssistantComposer />
              </ThreadPrimitive.ViewportFooter>
            </div>
          </ThreadPrimitive.Viewport>
          <SelectionToolbar />
        </ThreadPrimitive.Root>
      </div>

      <InterruptActions />
      {show_context_preview ? <ContextPreview /> : null}
    </section>
  );
}
