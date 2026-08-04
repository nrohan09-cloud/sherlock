"use client";

import type { Client, Config, Interrupt, Message, ThreadStatus } from "@langchain/langgraph-sdk";
import type { ReactNode, ComponentType } from "react";

export type AgentHeaders = Record<string, string>;
export type AgentRunContext = Record<string, unknown>;
export type ToolDisplayMode = "raw" | "summary" | "hidden";

export type ResolveAgentHeaders = (input: {
  deployment_url: string;
  assistant_id: string;
  thread_id?: string | null;
}) => Promise<AgentHeaders> | AgentHeaders;

export interface AgentUiBlock {
  type: string;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AgentTodoItem {
  id: string;
  content: string;
  status: "pending" | "in_progress" | "completed";
  updated_at?: string | Date;
}

export interface AgentThreadState extends Record<string, unknown> {
  messages?: Message[];
  ui?: AgentUiBlock[];
  files?: Record<string, string>;
  todos?: AgentTodoItem[];
}

export interface AgentThreadListItem {
  id: string;
  title: string;
  description: string;
  updated_at: string;
  status: ThreadStatus;
}

export interface AgentRendererProps {
  block: AgentUiBlock;
  message?: Message;
}

export type AgentBlockRenderer = ComponentType<AgentRendererProps>;

export type AgentRendererRegistry = Record<string, AgentBlockRenderer>;

export interface AgentProviderProps {
  children: ReactNode;
  deployment_url: string;
  assistant_id: string;
  headers?: AgentHeaders;
  resolve_headers?: ResolveAgentHeaders;
  renderers?: AgentRendererRegistry;
  initial_thread_id?: string | null;
  run_context?: AgentRunContext;
  run_config?: Config;
  tool_display_mode?: ToolDisplayMode;
  allow_tool_display_mode_toggle?: boolean;
}

export interface AgentContextValue {
  client: Client<AgentThreadState>;
  deployment_url: string;
  assistant_id: string;
  thread_id: string | null;
  set_thread_id: (thread_id: string | null) => void;
  new_thread: () => void;
  messages: Message[];
  values: AgentThreadState;
  ui: AgentUiBlock[];
  files: Record<string, string>;
  todos: AgentTodoItem[];
  interrupt: Interrupt<unknown> | undefined;
  is_loading: boolean;
  is_thread_loading: boolean;
  send_message: (content: string) => void;
  continue_stream: () => void;
  resume_interrupt: (value: unknown) => void;
  stop_stream: () => void;
  threads: AgentThreadListItem[];
  threads_loading: boolean;
  threads_error: string | null;
  refresh_threads: () => Promise<void>;
  renderers: AgentRendererRegistry;
  run_context?: AgentRunContext;
  run_config?: Config;
  tool_display_mode: ToolDisplayMode;
  set_tool_display_mode: (mode: ToolDisplayMode) => void;
  allow_tool_display_mode_toggle: boolean;
}
