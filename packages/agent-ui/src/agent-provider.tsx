"use client";

import { Client, type Message } from "@langchain/langgraph-sdk";
import { useStream } from "@langchain/langgraph-sdk/react";
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  AgentContextValue,
  AgentProviderProps,
  AgentRunContext,
  AgentThreadListItem,
  AgentThreadState,
  ToolDisplayMode,
} from "./types";
import { buildThreadListItem, createMessageId, isUuid } from "./utils";

const AgentContext = createContext<AgentContextValue | null>(null);
const TOOL_DISPLAY_MODE_HEADER = "x-tool-display-mode";

type SubmitRuntimeOptions = {
  config?: AgentProviderProps["run_config"];
  context?: AgentRunContext;
};

function normalizeToolDisplayMode(value: unknown): ToolDisplayMode {
  if (value === "raw" || value === "summary" || value === "hidden") {
    return value;
  }
  return "summary";
}

async function mergeHeaders(
  requestHeaders: HeadersInit | undefined,
  baseHeaders: Record<string, string>,
  resolvedHeaders?: Record<string, string>,
): Promise<Headers> {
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

function buildSubmitRuntimeOptions(
  run_config: AgentProviderProps["run_config"],
  runContext: AgentRunContext | undefined,
): SubmitRuntimeOptions {
  const options: SubmitRuntimeOptions = {};
  const context: AgentRunContext = {};

  if (run_config) {
    const { configurable, ...restConfig } = run_config as AgentProviderProps["run_config"] & {
      configurable?: unknown;
    };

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

export function AgentProvider({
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
  allow_tool_display_mode_toggle = false,
}: AgentProviderProps) {
  const [threadId, setThreadId] = useState<string | null>(initial_thread_id);
  const [threads, setThreads] = useState<AgentThreadListItem[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [selectedToolDisplayMode, setSelectedToolDisplayMode] = useState<ToolDisplayMode>(() =>
    normalizeToolDisplayMode(tool_display_mode ?? run_context?.tool_display_mode),
  );
  const requestContextRef = useRef({
    assistant_id,
    deployment_url,
    thread_id: initial_thread_id,
  });

  useEffect(() => {
    setSelectedToolDisplayMode(normalizeToolDisplayMode(tool_display_mode ?? run_context?.tool_display_mode));
  }, [run_context, tool_display_mode]);

  useEffect(() => {
    requestContextRef.current = {
      assistant_id,
      deployment_url,
      thread_id: threadId,
    };
  }, [assistant_id, deployment_url, threadId]);

  const clientHeaders = useMemo(
    () => ({
      ...(headers ?? {}),
      [TOOL_DISPLAY_MODE_HEADER]: selectedToolDisplayMode,
    }),
    [headers, selectedToolDisplayMode],
  );

  const client = useMemo(() => {
    return new Client<AgentThreadState>({
      apiUrl: deployment_url,
      defaultHeaders: clientHeaders,
      onRequest: async (_url, init) => {
        if (!resolve_headers) {
          return init;
        }

        const nextHeaders = await resolve_headers({
          assistant_id: requestContextRef.current.assistant_id,
          deployment_url: requestContextRef.current.deployment_url,
          thread_id: requestContextRef.current.thread_id,
        });

        return {
          ...init,
          headers: await mergeHeaders(init.headers, clientHeaders, nextHeaders),
        };
      },
    });
  }, [clientHeaders, deployment_url, resolve_headers]);

  const refreshThreads = useCallback(async () => {
    setThreadsLoading(true);
    setThreadsError(null);

    try {
      const results = await client.threads.search({
        limit: 50,
        offset: 0,
        sortBy: "updated_at",
        sortOrder: "desc",
        ...(isUuid(assistant_id) ? { metadata: { assistant_id } } : {}),
      });

      setThreads(results.map((thread: {
        thread_id: string;
        updated_at: string;
        status: AgentThreadListItem["status"];
        values?: Record<string, unknown>;
      }) => buildThreadListItem(thread)));
    } catch (error) {
      setThreadsError(error instanceof Error ? error.message : "Failed to load threads.");
    } finally {
      setThreadsLoading(false);
    }
  }, [assistant_id, client]);

  useEffect(() => {
    void refreshThreads();
  }, [refreshThreads]);

  const runContext = useMemo(() => {
    const nextContext: AgentRunContext = {
      ...(run_context ?? {}),
      tool_display_mode: selectedToolDisplayMode,
    };

    return Object.keys(nextContext).length > 0 ? nextContext : undefined;
  }, [run_context, selectedToolDisplayMode]);

  const submitRuntimeOptions = useMemo(
    () => buildSubmitRuntimeOptions(run_config, runContext),
    [runContext, run_config],
  );

  const stream = useStream<AgentThreadState>({
    assistantId: assistant_id,
    client,
    threadId,
    onThreadId: (nextThreadId) => {
      startTransition(() => {
        setThreadId(nextThreadId ?? null);
      });
    },
    reconnectOnMount: true,
    fetchStateHistory: true,
    onFinish: refreshThreads,
    onError: refreshThreads,
    onCreated: refreshThreads,
  });

  const sendMessage = useCallback((content: string) => {
    const trimmed = content.trim();
    if (!trimmed) {
      return;
    }

    const message: Message = {
      id: createMessageId(),
      type: "human",
      content: trimmed,
    };

    stream.submit(
      { messages: [message] },
      {
        optimisticValues: (previous) => ({
          messages: [...(previous.messages ?? []), message],
        }),
        ...submitRuntimeOptions,
      },
    );
  }, [stream, submitRuntimeOptions]);

  const continueStream = useCallback(() => {
    stream.submit(undefined, {
      ...submitRuntimeOptions,
    });
  }, [stream, submitRuntimeOptions]);

  const resumeInterrupt = useCallback((value: unknown) => {
    stream.submit(null, {
      command: { resume: value },
      ...submitRuntimeOptions,
    });
  }, [stream, submitRuntimeOptions]);

  const newThread = useCallback(() => {
    startTransition(() => {
      setThreadId(null);
    });
  }, []);

  const contextValue: AgentContextValue = {
    client,
    deployment_url,
    assistant_id,
    thread_id: threadId,
    set_thread_id: (nextThreadId) => {
      startTransition(() => {
        setThreadId(nextThreadId);
      });
    },
    new_thread: newThread,
    messages: stream.messages,
    values: stream.values,
    ui: Array.isArray(stream.values.ui) ? stream.values.ui : [],
    files:
      stream.values.files && typeof stream.values.files === "object"
        ? (stream.values.files as Record<string, string>)
        : {},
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
    allow_tool_display_mode_toggle,
  };

  return <AgentContext.Provider value={contextValue}>{children}</AgentContext.Provider>;
}

export function useAgent(): AgentContextValue {
  const context = useContext(AgentContext);

  if (!context) {
    throw new Error("useAgent must be used within an AgentProvider.");
  }

  return context;
}
