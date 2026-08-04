"use client";

import type { Config } from "@langchain/langgraph-sdk";
import type {
  LangChainMessage,
  UIMessage,
} from "@assistant-ui/react-langgraph";
import type { ReactNode, ComponentType } from "react";

export type AssistantAgentHeaders = Record<string, string>;
export type AssistantAgentToolDisplayMode = "raw" | "summary" | "hidden";
export type AssistantAgentRunContext = Record<string, unknown> & {
  tool_display_mode?: AssistantAgentToolDisplayMode;
};
export type AssistantAgentPageContext = Record<string, unknown>;

export type AssistantAgentDomContextOptions =
  | false
  | {
      selectors?: string[];
      max_text_chars?: number;
    };

export interface AssistantAgentRequestInput {
  deployment_url: string;
  assistant_id: string;
  thread_id?: string | null;
}

export type ResolveAssistantAgentHeaders = (
  input: AssistantAgentRequestInput,
) => Promise<AssistantAgentHeaders> | AssistantAgentHeaders;

export type ResolveAssistantAgentPageContext = (
  input: AssistantAgentRequestInput,
) => AssistantAgentPageContext | Promise<AssistantAgentPageContext>;

export interface AssistantAgentRendererProps<TData = unknown> {
  type: string;
  data: TData;
  metadata?: Record<string, unknown>;
  message_id?: string;
}

export type AssistantAgentRenderer<TData = unknown> =
  ComponentType<AssistantAgentRendererProps<TData>>;

export type AssistantAgentRendererRegistry = Record<
  string,
  AssistantAgentRenderer
>;

export interface AssistantAgentInterruptAction {
  id: string;
  label: string;
  resume_value: unknown;
}

export interface AssistantAgentProviderProps {
  children: ReactNode;
  deployment_url: string;
  assistant_id: string;
  headers?: AssistantAgentHeaders;
  resolve_headers?: ResolveAssistantAgentHeaders;
  initial_thread_id?: string | null;
  run_context?: AssistantAgentRunContext;
  run_config?: Config;
  auto_page_context?: boolean;
  dom_context?: AssistantAgentDomContextOptions;
  resolve_page_context?: ResolveAssistantAgentPageContext;
  renderers?: AssistantAgentRendererRegistry;
  interrupt_actions?: AssistantAgentInterruptAction[];
}

export interface AssistantAgentContextValue {
  deployment_url: string;
  assistant_id: string;
  tool_display_mode: AssistantAgentToolDisplayMode;
  run_context?: AssistantAgentRunContext;
  run_config?: Config;
  renderers: AssistantAgentRendererRegistry;
  interrupt_actions: AssistantAgentInterruptAction[];
  resolve_current_page_context: (
    input?: Partial<AssistantAgentRequestInput>,
  ) => Promise<AssistantAgentPageContext>;
}

export interface AssistantAgentThreadValues extends Record<string, unknown> {
  messages?: LangChainMessage[];
  ui?: UIMessage[];
  files?: Record<string, string>;
  todos?: Array<{
    id: string;
    content: string;
    status: "pending" | "in_progress" | "completed";
    updated_at?: string | Date;
  }>;
}
