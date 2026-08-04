type LangGraphStreamEvent = {
  event: string;
  data: unknown;
};

type JsonRecord = Record<string, unknown>;

type StreamedAssistantMessage = {
  canonicalId: string;
  ids: Set<string>;
  order: number;
  text: string;
  toolCallIds: Set<string>;
  finished: boolean;
};

type ReconciliationState = {
  byId: Map<string, StreamedAssistantMessage>;
  byLogicalKey: Map<string, StreamedAssistantMessage>;
  records: StreamedAssistantMessage[];
  nextOrder: number;
  syntheticPrefix: string;
};

const AI_MESSAGE_TYPES = new Set([
  "ai",
  "aimessage",
  "aimessagechunk",
  "assistant",
]);

const STREAM_IDENTITY_METADATA_KEYS = [
  "langgraph_checkpoint_ns",
  "checkpoint_ns",
  "langgraph_step",
  "langgraph_node",
  "langgraph_task_idx",
];

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function isAssistantMessage(message: JsonRecord): boolean {
  for (const value of [message.type, message.role]) {
    if (typeof value !== "string") {
      continue;
    }

    const normalized = value.toLowerCase().replace(/[^a-z]/g, "");
    if (AI_MESSAGE_TYPES.has(normalized)) {
      return true;
    }
  }

  return false;
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .map((part) => {
      const record = asRecord(part);
      if (!record) {
        return "";
      }

      const type = record.type;
      if (
        type !== "text" &&
        type !== "text_delta" &&
        type !== "output_text"
      ) {
        return "";
      }

      return typeof record.text === "string" ? record.text : "";
    })
    .join("");
}

function addToolCallId(target: Set<string>, value: unknown): void {
  const id = nonEmptyString(value);
  if (id) {
    target.add(id);
  }
}

function toolCallIdsFromMessage(message: JsonRecord): Set<string> {
  const result = new Set<string>();

  for (const key of ["tool_calls", "tool_call_chunks"] as const) {
    const calls = message[key];
    if (!Array.isArray(calls)) {
      continue;
    }

    for (const call of calls) {
      const record = asRecord(call);
      if (record) {
        addToolCallId(result, record.id);
      }
    }
  }

  if (Array.isArray(message.content)) {
    for (const part of message.content) {
      const record = asRecord(part);
      if (!record) {
        continue;
      }

      if (record.type === "function_call") {
        addToolCallId(result, record.call_id ?? record.id);
      } else if (record.type === "tool_use") {
        addToolCallId(result, record.id);
      }
    }
  }

  return result;
}

function eventParts(event: string): {
  type: string;
  namespace: string | undefined;
} {
  const separator = event.indexOf("|");
  if (separator === -1) {
    return { type: event, namespace: undefined };
  }

  return {
    type: event.slice(0, separator),
    namespace: event.slice(separator + 1),
  };
}

function logicalStreamKey(
  metadata: JsonRecord | undefined,
  namespace: string | undefined,
): string | undefined {
  if (!metadata) {
    return namespace ? JSON.stringify([namespace]) : undefined;
  }

  const identity = STREAM_IDENTITY_METADATA_KEYS.map((key) => metadata[key]);
  if (!namespace && identity.every((value) => value === undefined)) {
    return undefined;
  }

  return JSON.stringify([namespace ?? null, ...identity]);
}

function createState(): ReconciliationState {
  const randomId = globalThis.crypto?.randomUUID?.();
  return {
    byId: new Map(),
    byLogicalKey: new Map(),
    records: [],
    nextOrder: 0,
    syntheticPrefix: randomId ?? Math.random().toString(36).slice(2),
  };
}

function createStreamRecord(
  state: ReconciliationState,
  id: string | undefined,
  logicalKey: string | undefined,
): StreamedAssistantMessage {
  const order = state.nextOrder++;
  const record: StreamedAssistantMessage = {
    canonicalId: id ?? `aaui-stream-${state.syntheticPrefix}-${order + 1}`,
    ids: new Set(),
    order,
    text: "",
    toolCallIds: new Set(),
    finished: false,
  };

  state.records.push(record);
  if (logicalKey) {
    state.byLogicalKey.set(logicalKey, record);
  }
  return record;
}

function registerMessageId(
  state: ReconciliationState,
  record: StreamedAssistantMessage,
  id: string | undefined,
): void {
  if (!id) {
    return;
  }

  record.ids.add(id);
  state.byId.set(id, record);
}

function recordForStreamChunk(
  state: ReconciliationState,
  message: JsonRecord,
  metadata: JsonRecord | undefined,
  namespace: string | undefined,
): StreamedAssistantMessage {
  const id = nonEmptyString(message.id);
  const logicalKey = logicalStreamKey(metadata, namespace);

  const recordById = id ? state.byId.get(id) : undefined;
  if (recordById) {
    return recordById;
  }

  const recordByLogicalKey = logicalKey
    ? state.byLogicalKey.get(logicalKey)
    : undefined;
  if (recordByLogicalKey && !recordByLogicalKey.finished) {
    registerMessageId(state, recordByLogicalKey, id);
    return recordByLogicalKey;
  }

  const record = createStreamRecord(state, id, logicalKey);
  registerMessageId(state, record, id);
  registerMessageId(state, record, record.canonicalId);
  return record;
}

function addStreamChunk(
  record: StreamedAssistantMessage,
  message: JsonRecord,
): void {
  record.text += textFromContent(message.content);
  for (const id of toolCallIdsFromMessage(message)) {
    record.toolCallIds.add(id);
  }
  record.finished = message.chunk_position === "last";
}

function latestRecord(
  records: StreamedAssistantMessage[],
): StreamedAssistantMessage | undefined {
  return records.reduce<StreamedAssistantMessage | undefined>(
    (latest, record) =>
      !latest || record.order > latest.order ? record : latest,
    undefined,
  );
}

function matchingStreamRecord(
  state: ReconciliationState,
  message: JsonRecord,
  maxOrder = Number.POSITIVE_INFINITY,
): StreamedAssistantMessage | undefined {
  const id = nonEmptyString(message.id);
  if (id) {
    const byId = state.byId.get(id);
    if (byId) {
      return byId;
    }
  }

  const text = textFromContent(message.content);
  if (text) {
    const match = latestRecord(
      state.records.filter(
        (record) =>
          record.order < maxOrder &&
          record.text.length > 0 &&
          record.text === text,
      ),
    );
    if (match) {
      return match;
    }
  }

  const toolCallIds = toolCallIdsFromMessage(message);
  if (toolCallIds.size > 0) {
    return latestRecord(
      state.records.filter(
        (record) =>
          record.order < maxOrder &&
          [...toolCallIds].some((toolCallId) =>
            record.toolCallIds.has(toolCallId),
          ),
      ),
    );
  }

  return undefined;
}

function uniqueEmptyInProgressRecord(
  state: ReconciliationState,
  maxOrder: number,
): StreamedAssistantMessage | undefined {
  const candidates = state.records.filter(
    (record) =>
      record.order < maxOrder &&
      !record.finished &&
      record.text.length === 0 &&
      record.toolCallIds.size === 0,
  );

  return candidates.length === 1 ? candidates[0] : undefined;
}

function setMessageSnapshot(
  record: StreamedAssistantMessage,
  message: JsonRecord,
  finished: boolean,
): void {
  const text = textFromContent(message.content);
  if (text) {
    record.text = text;
  }
  for (const id of toolCallIdsFromMessage(message)) {
    record.toolCallIds.add(id);
  }
  record.finished ||= finished;
}

function reconcileSnapshotMessage(
  state: ReconciliationState,
  value: unknown,
  finished: boolean,
  maxMatchingOrder: number,
): unknown {
  const message = asRecord(value);
  if (!message || !isAssistantMessage(message)) {
    return value;
  }

  const originalId = nonEmptyString(message.id);
  const record =
    matchingStreamRecord(state, message, maxMatchingOrder) ??
    (!finished
      ? uniqueEmptyInProgressRecord(state, maxMatchingOrder)
      : undefined) ??
    createStreamRecord(state, originalId, undefined);

  registerMessageId(state, record, originalId);
  registerMessageId(state, record, record.canonicalId);
  setMessageSnapshot(record, message, finished);

  if (originalId === record.canonicalId) {
    return value;
  }

  return {
    ...message,
    id: record.canonicalId,
  };
}

function reconcileSnapshotArray(
  state: ReconciliationState,
  messages: unknown[],
  finished: boolean,
): { messages: unknown[]; changed: boolean } {
  // Do not merge two separate, identical messages first seen in the same
  // snapshot. Only content/tool matching may target records from an earlier
  // stream event; stable IDs can still target records created in this event.
  const maxMatchingOrder = state.nextOrder;
  let changed = false;
  const reconciled = messages.map((message) => {
    const next = reconcileSnapshotMessage(
      state,
      message,
      finished,
      maxMatchingOrder,
    );
    changed ||= next !== message;
    return next;
  });

  return { messages: reconciled, changed };
}

function reconcileCompletedMessage(
  state: ReconciliationState,
  value: unknown,
): unknown {
  const message = asRecord(value);
  if (!message || !isAssistantMessage(message)) {
    return value;
  }

  const record = matchingStreamRecord(state, message);
  if (!record) {
    return value;
  }

  const originalId = nonEmptyString(message.id);
  registerMessageId(state, record, originalId);
  setMessageSnapshot(record, message, true);
  if (originalId === record.canonicalId) {
    return value;
  }

  return {
    ...message,
    id: record.canonicalId,
  };
}

function reconcileMessageArray(
  state: ReconciliationState,
  messages: unknown[],
): { messages: unknown[]; changed: boolean } {
  let changed = false;
  const reconciled = messages.map((message) => {
    const next = reconcileCompletedMessage(state, message);
    changed ||= next !== message;
    return next;
  });

  return { messages: reconciled, changed };
}

function reconcileStatePayload(
  state: ReconciliationState,
  value: unknown,
  includeNestedUpdates: boolean,
): unknown {
  const payload = asRecord(value);
  if (!payload) {
    return value;
  }

  let changed = false;
  let result = payload;

  if (Array.isArray(payload.messages)) {
    const reconciled = reconcileMessageArray(state, payload.messages);
    if (reconciled.changed) {
      result = { ...result, messages: reconciled.messages };
      changed = true;
    }
  }

  if (includeNestedUpdates) {
    for (const [key, nestedValue] of Object.entries(payload)) {
      const nested = asRecord(nestedValue);
      if (!nested || !Array.isArray(nested.messages)) {
        continue;
      }

      const reconciled = reconcileMessageArray(state, nested.messages);
      if (!reconciled.changed) {
        continue;
      }

      if (!changed) {
        result = { ...result };
        changed = true;
      }
      result[key] = { ...nested, messages: reconciled.messages };
    }
  }

  return changed ? result : value;
}

function reconcileStreamEvent<TEvent extends LangGraphStreamEvent>(
  state: ReconciliationState,
  event: TEvent,
): TEvent {
  const { type, namespace } = eventParts(event.event);

  if (type === "messages" && Array.isArray(event.data)) {
    const message = asRecord(event.data[0]);
    const metadata = asRecord(event.data[1]);
    if (!message || !isAssistantMessage(message)) {
      return event;
    }

    const record = recordForStreamChunk(state, message, metadata, namespace);
    addStreamChunk(record, message);

    if (message.id === record.canonicalId) {
      return event;
    }

    return {
      ...event,
      data: [{ ...message, id: record.canonicalId }, ...event.data.slice(1)],
    };
  }

  if (
    (type === "messages/partial" || type === "messages/complete") &&
    Array.isArray(event.data)
  ) {
    const reconciled = reconcileSnapshotArray(
      state,
      event.data,
      type === "messages/complete",
    );
    return reconciled.changed
      ? { ...event, data: reconciled.messages }
      : event;
  }

  if (type === "updates" && !namespace) {
    const data = reconcileStatePayload(state, event.data, true);
    return data === event.data ? event : { ...event, data };
  }

  if (type === "values" && !namespace) {
    const data = reconcileStatePayload(state, event.data, false);
    return data === event.data ? event : { ...event, data };
  }

  return event;
}

/**
 * Give token chunks, message snapshots, and completed LangGraph state one
 * logical ID.
 *
 * OpenAI Responses streams can expose a response ID on the initial empty
 * chunk, then a LangChain run ID on text deltas. LangGraph's completed state
 * uses the response ID. assistant-ui otherwise treats those IDs as separate
 * assistant messages and joins both copies into one rendered bubble.
 */
export async function* reconcileLangGraphStream<
  TEvent extends LangGraphStreamEvent,
>(source: AsyncIterable<TEvent>): AsyncGenerator<TEvent> {
  const state = createState();
  for await (const event of source) {
    yield reconcileStreamEvent(state, event);
  }
}
