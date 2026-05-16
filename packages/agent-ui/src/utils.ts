"use client";

import type { Message } from "@langchain/langgraph-sdk";
import type { AgentThreadListItem } from "./types";

const TOOL_DISPLAY_METADATA_KEY = "tool_display";

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function createMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `msg_${Math.random().toString(36).slice(2, 10)}`;
}

export function extractTextContent(message: Message): string {
  if (typeof message.content === "string") {
    return message.content;
  }

  if (!Array.isArray(message.content)) {
    return "";
  }

  return message.content
    .map((block) => {
      if (typeof block === "string") {
        return block;
      }

      if (!block || typeof block !== "object") {
        return "";
      }

      if ("text" in block && typeof block.text === "string") {
        return block.text;
      }

      const blockType =
        typeof (block as unknown as Record<string, unknown>)["type"] === "string"
          ? ((block as unknown as Record<string, unknown>)["type"] as string)
          : undefined;

      if (blockType === "tool_use") {
        return "";
      }

      try {
        return JSON.stringify(block, null, 2);
      } catch {
        return "";
      }
    })
    .filter(Boolean)
    .join("\n");
}

export function formatUnknownValue(value: unknown): string {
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

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getToolDisplayMetadata(message: Message): Record<string, unknown> | null {
  const messageRecord = message as Message & {
    additional_kwargs?: Record<string, unknown>;
  };
  return asRecord(messageRecord.additional_kwargs?.[TOOL_DISPLAY_METADATA_KEY]);
}

export function getToolOutputSummary(message: Message): string | null {
  const metadata = getToolDisplayMetadata(message);
  const summary = metadata?.output_summary;
  return typeof summary === "string" && summary.trim() ? summary : null;
}

function getToolInputSummary(message: Message, toolCallId: string): string | undefined {
  const metadata = getToolDisplayMetadata(message);
  const inputSummaries = asRecord(metadata?.input_summaries);
  const summary = inputSummaries?.[toolCallId];
  return typeof summary === "string" && summary.trim() ? summary : undefined;
}

export function getToolCalls(message: Message): Array<{
  id: string;
  name: string;
  args: unknown;
  input_summary?: string;
}> {
  const toolCalls: Array<{ id: string; name: string; args: unknown; input_summary?: string }> = [];
  const aiMessage = message.type === "ai" ? message : null;

  if (Array.isArray(message.additional_kwargs?.tool_calls)) {
    for (const toolCall of message.additional_kwargs.tool_calls) {
      const toolCallRecord = toolCall as {
        id?: string;
        function?: { name?: string; arguments?: unknown };
      };
      const id = toolCallRecord.id ?? createMessageId();
      toolCalls.push({
        id,
        name: toolCallRecord.function?.name ?? "tool",
        args: toolCallRecord.function?.arguments ?? {},
        input_summary: getToolInputSummary(message, id),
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
        input_summary: getToolInputSummary(message, id),
      });
    }
  }

  if (Array.isArray(message.content)) {
    for (const block of message.content) {
      if (!block || typeof block !== "object") {
        continue;
      }

      const typedBlock = block as unknown as Record<string, unknown>;
      const rawType = typedBlock["type"];
      const blockType = typeof rawType === "string" ? rawType : undefined;
      if (blockType !== "tool_use") {
        continue;
      }

      const id = typeof typedBlock.id === "string" ? typedBlock.id : createMessageId();
      toolCalls.push({
        id,
        name: typeof typedBlock.name === "string" ? typedBlock.name : "tool",
        args: typedBlock.input ?? {},
        input_summary: getToolInputSummary(message, id),
      });
    }
  }

  return toolCalls;
}

export function formatTimestamp(isoString: string): string {
  const timestamp = new Date(isoString);
  if (Number.isNaN(timestamp.getTime())) {
    return isoString;
  }

  return timestamp.toLocaleString();
}

export function buildThreadListItem(thread: {
  thread_id: string;
  updated_at: string;
  status: AgentThreadListItem["status"];
  values?: Record<string, unknown>;
}): AgentThreadListItem {
  const messages = Array.isArray(thread.values?.messages) ? (thread.values?.messages as Message[]) : [];
  const firstHumanMessage = messages.find((message) => message.type === "human");
  const firstAiMessage = messages.find((message) => message.type === "ai");

  const titleSource = firstHumanMessage ? extractTextContent(firstHumanMessage) : "";
  const descriptionSource = firstAiMessage ? extractTextContent(firstAiMessage) : "";

  return {
    id: thread.thread_id,
    title: titleSource.slice(0, 60) || `Thread ${thread.thread_id.slice(0, 8)}`,
    description: descriptionSource.slice(0, 120),
    updated_at: thread.updated_at,
    status: thread.status,
  };
}
