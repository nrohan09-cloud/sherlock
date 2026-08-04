"use client";

import { AssistantRuntimeProvider } from "@assistant-ui/core/react";
import { useAui, type RemoteThreadListAdapter } from "@assistant-ui/react";
import {
  useLangGraphRuntime,
  type LangChainMessage,
  type LangGraphStreamCallback,
} from "@assistant-ui/react-langgraph";
import { Client } from "@langchain/langgraph-sdk";
import { createAssistantStream } from "assistant-stream";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { AssistantAgentContext } from "./assistant-agent-context";
import { AssistantAgentChartRenderer } from "./chart-renderer";
import { reconcileLangGraphStream } from "./langgraph-stream-reconciler";
import {
  AssistantAgentPageContextRegistryContext,
  buildPageContextInput,
  getBrowserPageContext,
  getDomPageContext,
  resolveRegisteredPageContext,
  usePageContextRegistryValue,
  type AssistantAgentPageContextResolver,
} from "./page-context";
import type {
  AssistantAgentContextValue,
  AssistantAgentHeaders,
  AssistantAgentInterruptAction,
  AssistantAgentPageContext,
  AssistantAgentProviderProps,
  AssistantAgentRequestInput,
  AssistantAgentRunContext,
  AssistantAgentThreadValues,
  AssistantAgentToolDisplayMode,
  ResolveAssistantAgentHeaders,
} from "./types";

type LangGraphStreamClient = {
  runs: Pick<Client["runs"], "stream">;
};

type StreamPayload = NonNullable<
  Parameters<LangGraphStreamClient["runs"]["stream"]>[2]
>;

const DEFAULT_INTERRUPT_ACTIONS: AssistantAgentInterruptAction[] = [
  {
    id: "approve",
    label: "Approve",
    resume_value: { decisions: [{ type: "approve" }] },
  },
];

const BUILT_IN_RENDERERS = {
  chart: AssistantAgentChartRenderer,
};

const THREAD_LIST_LIMIT = 50;
const THREAD_METADATA_ARCHIVED_KEY = "aaui_archived";
const THREAD_METADATA_TITLE_KEY = "title";
const TOOL_DISPLAY_MODE_HEADER = "x-tool-display-mode";

type LangGraphThreadSummary = {
  thread_id: string;
  metadata?: Record<string, unknown>;
  extracted?: Record<string, unknown>;
};

function hasKeys(value: Record<string, unknown>): boolean {
  return Object.keys(value).length > 0;
}

function normalizeToolDisplayMode(value: unknown): AssistantAgentToolDisplayMode {
  if (value === "raw" || value === "summary" || value === "hidden") {
    return value;
  }
  return value == null ? "raw" : "summary";
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }

  return undefined;
}

function textFromUnknown(
  value: unknown,
  seen = new WeakSet<object>(),
  depth = 0,
): string | undefined {
  if (typeof value === "string") {
    return value;
  }

  if (value === null || value === undefined || depth > 8) {
    return undefined;
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return undefined;
    }
    seen.add(value);

    const text = value
      .map((item) => textFromUnknown(item, seen, depth + 1))
      .filter((item): item is string => Boolean(item))
      .join(" ");
    return text || undefined;
  }

  const record = asRecord(value);
  if (!hasKeys(record)) {
    return undefined;
  }

  if (seen.has(value)) {
    return undefined;
  }
  seen.add(value);

  return (
    firstString(record.text, record.content) ??
    textFromUnknown(record.content, seen, depth + 1)
  );
}

function compactThreadTitle(text: string | undefined): string | undefined {
  const normalized = text
    ?.replace(/<thought>[\s\S]*?<\/thought>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) {
    return undefined;
  }

  return normalized.length > 64 ? `${normalized.slice(0, 61).trim()}...` : normalized;
}

function getThreadTitle(thread: LangGraphThreadSummary): string | undefined {
  const metadata = asRecord(thread.metadata);
  const extracted = asRecord(thread.extracted);

  return compactThreadTitle(
    firstString(
      metadata[THREAD_METADATA_TITLE_KEY],
      textFromUnknown(extracted.first_message),
      textFromUnknown(extracted.last_message),
    ),
  );
}

function getTitleFromThreadMessages(messages: readonly unknown[]): string {
  for (const message of messages) {
    const record = asRecord(message);
    if (record.role !== "user") {
      continue;
    }

    const title = compactThreadTitle(textFromUnknown(record.content));
    if (title) {
      return title;
    }
  }

  return "New thread";
}

function getThreadMetadataBase(
  current: Pick<
    AssistantAgentProviderProps,
    "run_context"
  >,
): Record<string, unknown> {
  const metadata: Record<string, unknown> = {};
  const databaseId = current.run_context?.database_id;

  if (typeof databaseId === "string" && databaseId.trim()) {
    metadata.database_id = databaseId.trim();
  }

  return metadata;
}

async function updateThreadMetadata(
  client: Client<AssistantAgentThreadValues>,
  threadId: string,
  metadataPatch: Record<string, unknown>,
) {
  const thread = await client.threads.get(threadId);
  await client.threads.update(threadId, {
    metadata: {
      ...asRecord(thread.metadata),
      ...metadataPatch,
    },
  });
}

function mergeHeaders(
  baseHeaders: AssistantAgentHeaders | undefined,
  resolvedHeaders: AssistantAgentHeaders | undefined,
): AssistantAgentHeaders | undefined {
  const nextHeaders = {
    ...(baseHeaders ?? {}),
    ...(resolvedHeaders ?? {}),
  };

  return hasKeys(nextHeaders) ? nextHeaders : undefined;
}

function stripConfigurable(config: AssistantAgentProviderProps["run_config"]) {
  if (!config) {
    return undefined;
  }

  const { configurable: _configurable, ...rest } = config as typeof config & {
    configurable?: unknown;
  };

  return hasKeys(rest) ? rest : undefined;
}

function getThreadMessages(values: AssistantAgentThreadValues): LangChainMessage[] {
  return Array.isArray(values.messages) ? values.messages : [];
}

function getThreadUiMessages(values: AssistantAgentThreadValues) {
  return Array.isArray(values.ui) ? values.ui : [];
}

function isAbortSignalConfig(value: unknown): value is { signal: AbortSignal } {
  return (
    typeof value === "object" &&
    value !== null &&
    "signal" in value &&
    value.signal instanceof AbortSignal
  );
}

function InitialThreadSync({ thread_id }: { thread_id?: string | null }) {
  const aui = useAui();
  const didSyncRef = useRef(false);

  useEffect(() => {
    if (didSyncRef.current || !thread_id) {
      return;
    }

    didSyncRef.current = true;
    void aui.threads().switchToThread(thread_id);
  }, [aui, thread_id]);

  return null;
}

function ThreadListReloadOnConfigChange({
  assistant_id,
  deployment_url,
  headers,
  resolve_headers,
  run_context,
}: {
  assistant_id: string;
  deployment_url: string;
  headers: AssistantAgentHeaders | undefined;
  resolve_headers: ResolveAssistantAgentHeaders | undefined;
  run_context: AssistantAgentRunContext | undefined;
}) {
  const aui = useAui();

  useEffect(() => {
    void aui.threads().reload();
  }, [aui, assistant_id, deployment_url, headers, resolve_headers, run_context]);

  return null;
}

export function AssistantAgentProvider({
  children,
  deployment_url,
  assistant_id,
  headers,
  resolve_headers,
  initial_thread_id = null,
  run_context,
  run_config,
  auto_page_context = true,
  dom_context,
  resolve_page_context,
  renderers,
  interrupt_actions,
}: AssistantAgentProviderProps) {
  const pageContextResolversRef = useRef(
    new Map<string, AssistantAgentPageContextResolver>(),
  );
  const pageContextRegistry = usePageContextRegistryValue(pageContextResolversRef);

  const propsRef = useRef({
    deployment_url,
    assistant_id,
    headers,
    resolve_headers,
    run_context,
    run_config,
    auto_page_context,
    dom_context,
    resolve_page_context,
  });

  useEffect(() => {
    propsRef.current = {
      deployment_url,
      assistant_id,
      headers,
      resolve_headers,
      run_context,
      run_config,
      auto_page_context,
      dom_context,
      resolve_page_context,
    };
  }, [
    deployment_url,
    assistant_id,
    headers,
    resolve_headers,
    run_context,
    run_config,
    auto_page_context,
    dom_context,
    resolve_page_context,
  ]);

  const resolveRequestHeaders = useCallback(
    async (input: AssistantAgentRequestInput) => {
      const current = propsRef.current;
      const resolvedHeaders = await current.resolve_headers?.(
        buildPageContextInput(input),
      );
      return {
        ...(mergeHeaders(current.headers, resolvedHeaders) ?? {}),
        [TOOL_DISPLAY_MODE_HEADER]: normalizeToolDisplayMode(
          current.run_context?.tool_display_mode,
        ),
      };
    },
    [],
  );

  const createClient = useCallback(
    async (thread_id?: string | null) => {
      const current = propsRef.current;
      return new Client<AssistantAgentThreadValues>({
        apiUrl: current.deployment_url,
        defaultHeaders: await resolveRequestHeaders({
          deployment_url: current.deployment_url,
          assistant_id: current.assistant_id,
          thread_id,
        }),
      });
    },
    [resolveRequestHeaders],
  );

  const resolveCurrentPageContext = useCallback(
    async (
      input?: Partial<AssistantAgentRequestInput>,
    ): Promise<AssistantAgentPageContext> => {
      const current = propsRef.current;
      const pageContext: AssistantAgentPageContext = {};

      if (current.auto_page_context) {
        Object.assign(pageContext, getBrowserPageContext());
      }

      Object.assign(pageContext, getDomPageContext(current.dom_context));
      Object.assign(
        pageContext,
        await resolveRegisteredPageContext(pageContextResolversRef.current),
      );

      const requestInput = buildPageContextInput({
        deployment_url: input?.deployment_url ?? current.deployment_url,
        assistant_id: input?.assistant_id ?? current.assistant_id,
        thread_id: input?.thread_id ?? null,
      });
      const resolvedPageContext = await current.resolve_page_context?.(
        requestInput,
      );

      if (resolvedPageContext) {
        Object.assign(pageContext, resolvedPageContext);
      }

      return pageContext;
    },
    [],
  );

  const resolveLangGraphContext = useCallback(
    async (thread_id?: string | null) => {
      const current = propsRef.current;
      const pageContext = await resolveCurrentPageContext({
        deployment_url: current.deployment_url,
        assistant_id: current.assistant_id,
        thread_id,
      });
      const context: AssistantAgentRunContext = {
        ...(current.run_context ?? {}),
        tool_display_mode: normalizeToolDisplayMode(
          current.run_context?.tool_display_mode,
        ),
      };

      if (hasKeys(pageContext)) {
        context.page_context = pageContext;
      }

      return hasKeys(context) ? context : undefined;
    },
    [resolveCurrentPageContext],
  );

  const mergedRenderers = useMemo(
    () => ({
      ...BUILT_IN_RENDERERS,
      ...(renderers ?? {}),
    }),
    [renderers],
  );

  const stream = useCallback<LangGraphStreamCallback<LangChainMessage>>(
    async (messages, config) => {
      const current = propsRef.current;
      const { externalId } = await config.initialize();

      if (!externalId) {
        throw new Error("Thread has not been initialized.");
      }

      const client = await createClient(externalId);
      const safeRunConfig = stripConfigurable(current.run_config);
      const context = await resolveLangGraphContext(externalId);
      const payload = {
        input: messages.length ? { messages } : null,
        streamMode: ["messages", "updates", "custom"],
        signal: config.abortSignal,
        onDisconnect: "cancel",
        ...(config.command != null && { command: config.command }),
        ...(safeRunConfig && { config: safeRunConfig }),
        ...(context && { context }),
      } satisfies StreamPayload;

      return reconcileLangGraphStream(
        client.runs.stream(externalId, current.assistant_id, payload),
      );
    },
    [createClient, resolveLangGraphContext],
  );

  const threadListAdapter = useMemo<RemoteThreadListAdapter>(
    () => ({
      list: async () => {
        const current = propsRef.current;
        const client = await createClient(null);
        const metadata = getThreadMetadataBase(current);
        const threads = (await client.threads.search({
          ...(hasKeys(metadata) ? { metadata } : {}),
          limit: THREAD_LIST_LIMIT,
          sortBy: "updated_at",
          sortOrder: "desc",
          extract: {
            first_message: "values.messages[0].content",
            last_message: "values.messages[-1].content",
          },
        })) as LangGraphThreadSummary[];

        return {
          threads: threads.map((thread) => {
            const metadata = asRecord(thread.metadata);
            const archived = metadata[THREAD_METADATA_ARCHIVED_KEY] === true;

            return {
              status: archived ? ("archived" as const) : ("regular" as const),
              remoteId: thread.thread_id,
              externalId: thread.thread_id,
              title: getThreadTitle(thread),
            };
          }),
        };
      },
      initialize: async () => {
        const current = propsRef.current;
        const client = await createClient(null);
        const thread = await client.threads.create({
          metadata: getThreadMetadataBase(current),
        });

        return {
          remoteId: thread.thread_id,
          externalId: thread.thread_id,
        };
      },
      rename: async (remoteId, newTitle) => {
        const client = await createClient(remoteId);
        await updateThreadMetadata(client, remoteId, {
          [THREAD_METADATA_TITLE_KEY]: newTitle,
        });
      },
      archive: async (remoteId) => {
        const client = await createClient(remoteId);
        await updateThreadMetadata(client, remoteId, {
          [THREAD_METADATA_ARCHIVED_KEY]: true,
        });
      },
      unarchive: async (remoteId) => {
        const client = await createClient(remoteId);
        await updateThreadMetadata(client, remoteId, {
          [THREAD_METADATA_ARCHIVED_KEY]: false,
        });
      },
      delete: async (remoteId) => {
        const client = await createClient(remoteId);
        await client.threads.delete(remoteId);
      },
      generateTitle: async (remoteId, messages) => {
        const title = getTitleFromThreadMessages(messages);
        const client = await createClient(remoteId);
        await updateThreadMetadata(client, remoteId, {
          [THREAD_METADATA_TITLE_KEY]: title,
        });

        return createAssistantStream((controller) => {
          controller.appendText(title);
        });
      },
      fetch: async (threadId) => {
        const client = await createClient(threadId);
        const thread = (await client.threads.get(
          threadId,
        )) as LangGraphThreadSummary;
        const metadata = asRecord(thread.metadata);
        const archived = metadata[THREAD_METADATA_ARCHIVED_KEY] === true;

        return {
          status: archived ? ("archived" as const) : ("regular" as const),
          remoteId: thread.thread_id,
          externalId: thread.thread_id,
          title: getThreadTitle(thread),
        };
      },
    }),
    [createClient],
  );

  const runtime = useLangGraphRuntime({
    unstable_allowCancellation: true,
    stream,
    create: async () => {
      const current = propsRef.current;
      const client = await createClient(null);
      const thread = await client.threads.create({
        metadata: getThreadMetadataBase(current),
      });
      return { externalId: thread.thread_id };
    },
    load: async (threadId, config) => {
      const client = await createClient(threadId);
      const state = await client.threads.getState<AssistantAgentThreadValues>(
        threadId,
        undefined,
        isAbortSignalConfig(config) ? { signal: config.signal } : undefined,
      );

      return {
        messages: getThreadMessages(state.values),
        interrupts: state.tasks[0]?.interrupts,
        uiMessages: getThreadUiMessages(state.values),
      };
    },
    delete: async (threadId) => {
      const client = await createClient(threadId);
      await client.threads.delete(threadId);
    },
    unstable_threadListAdapter: threadListAdapter,
    uiComponents: {
      renderers: Object.fromEntries(
        Object.entries(mergedRenderers).map(([name, Renderer]) => [
          name,
          ({ data, name: partName }) => (
            <Renderer
              type={typeof partName === "string" ? partName : name}
              data={data}
            />
          ),
        ]),
      ),
    },
  });

  const contextValue: AssistantAgentContextValue = useMemo(
    () => ({
      deployment_url,
      assistant_id,
      tool_display_mode: normalizeToolDisplayMode(
        run_context?.tool_display_mode,
      ),
      run_context,
      run_config,
      renderers: mergedRenderers,
      interrupt_actions: interrupt_actions ?? DEFAULT_INTERRUPT_ACTIONS,
      resolve_current_page_context: resolveCurrentPageContext,
    }),
    [
      deployment_url,
      assistant_id,
      run_context?.tool_display_mode,
      run_context,
      run_config,
      mergedRenderers,
      interrupt_actions,
      resolveCurrentPageContext,
    ],
  );

  return (
    <AssistantAgentPageContextRegistryContext.Provider value={pageContextRegistry}>
      <AssistantAgentContext.Provider value={contextValue}>
        <AssistantRuntimeProvider runtime={runtime}>
          <InitialThreadSync thread_id={initial_thread_id} />
          <ThreadListReloadOnConfigChange
            assistant_id={assistant_id}
            deployment_url={deployment_url}
            headers={headers}
            resolve_headers={resolve_headers}
            run_context={run_context}
          />
          {children}
        </AssistantRuntimeProvider>
      </AssistantAgentContext.Provider>
    </AssistantAgentPageContextRegistryContext.Provider>
  );
}
