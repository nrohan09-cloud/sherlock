type HiddenProgressPart = {
  type?: string;
  result?: unknown;
  args?: unknown;
  isError?: unknown;
  is_error?: unknown;
};

function normalizeHiddenProgressSummary(value: unknown): string | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return normalizeHiddenProgressSummary(
      (value as Record<string, unknown>).summary,
    );
  }

  if (typeof value !== "string") {
    return undefined;
  }

  const text = value.trim().replace(/\s+/g, " ");
  if (
    text.length < 3 ||
    text.length > 96 ||
    text.split(" ").length > 12 ||
    !/^[A-Za-z][A-Za-z\s,.!?'’-]*$/.test(text)
  ) {
    return undefined;
  }

  return text;
}

export function getAssistantHiddenProgressLabel(
  parts: readonly unknown[],
  active: boolean,
): string {
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index] as HiddenProgressPart;
    if (part.type !== "tool-call") {
      continue;
    }

    const summary =
      normalizeHiddenProgressSummary(part.result) ??
      normalizeHiddenProgressSummary(part.args);
    if (summary) {
      return summary;
    }

    if (part.isError === true || part.is_error === true) {
      return "Trying a different approach."
    }
  }

  return active ? "Gathering relevant information." : "Analyzing the findings."
}
