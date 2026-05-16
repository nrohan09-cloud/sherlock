"use client";

export type AssistantAgentThoughtBlock =
  | {
      type: "text";
      text: string;
    }
  | {
      type: "thought";
      text: string;
    };

const THOUGHT_OPEN_TAG_PATTERN = /<(thought|think)\b[^>]*>/i;
const THOUGHT_CLOSE_TAG_PATTERN = /<\/(?:thought|think)>/i;

export function splitAssistantThoughtBlocks(
  text: string,
): AssistantAgentThoughtBlock[] {
  const parts: AssistantAgentThoughtBlock[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const remaining = text.slice(cursor);
    const openMatch = remaining.match(THOUGHT_OPEN_TAG_PATTERN);

    if (!openMatch || openMatch.index === undefined) {
      break;
    }

    const openStart = cursor + openMatch.index;
    const openEnd = openStart + openMatch[0].length;
    const before = text.slice(cursor, openStart).trim();

    if (before) {
      parts.push({ type: "text", text: before });
    }

    const afterOpen = text.slice(openEnd);
    const closeMatch = afterOpen.match(THOUGHT_CLOSE_TAG_PATTERN);

    if (!closeMatch || closeMatch.index === undefined) {
      parts.push({ type: "thought", text: afterOpen.trim() });
      cursor = text.length;
      break;
    }

    const closeStart = openEnd + closeMatch.index;
    const closeEnd = closeStart + closeMatch[0].length;
    const thought = text.slice(openEnd, closeStart).trim();

    if (thought) {
      parts.push({ type: "thought", text: thought });
    }
    cursor = closeEnd;
  }

  const after = text.slice(cursor).trim();
  if (after) {
    parts.push({ type: "text", text: after });
  }

  return parts.length > 0 ? parts : [{ type: "text", text }];
}
