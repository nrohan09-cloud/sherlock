import * as react_jsx_runtime from 'react/jsx-runtime';
import { Message, Client, Interrupt, ThreadStatus, Config } from '@langchain/langgraph-sdk';
import { ComponentType, ReactNode } from 'react';

type AgentHeaders = Record<string, string>;
type AgentRunContext = Record<string, unknown>;
type ToolDisplayMode = "raw" | "summary" | "hidden";
type ResolveAgentHeaders = (input: {
    deployment_url: string;
    assistant_id: string;
    thread_id?: string | null;
}) => Promise<AgentHeaders> | AgentHeaders;
interface AgentUiBlock {
    type: string;
    metadata?: Record<string, unknown>;
    [key: string]: unknown;
}
interface AgentTodoItem {
    id: string;
    content: string;
    status: "pending" | "in_progress" | "completed";
    updated_at?: string | Date;
}
interface AgentThreadState extends Record<string, unknown> {
    messages?: Message[];
    ui?: AgentUiBlock[];
    files?: Record<string, string>;
    todos?: AgentTodoItem[];
}
interface AgentThreadListItem {
    id: string;
    title: string;
    description: string;
    updated_at: string;
    status: ThreadStatus;
}
interface AgentRendererProps {
    block: AgentUiBlock;
    message?: Message;
}
type AgentBlockRenderer = ComponentType<AgentRendererProps>;
type AgentRendererRegistry = Record<string, AgentBlockRenderer>;
interface AgentProviderProps {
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
interface AgentContextValue {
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

declare function AgentProvider({ children, deployment_url, assistant_id, headers, resolve_headers, renderers, initial_thread_id, run_context, run_config, tool_display_mode, allow_tool_display_mode_toggle, }: AgentProviderProps): react_jsx_runtime.JSX.Element;
declare function useAgent(): AgentContextValue;

interface AgentWidgetProps {
    show_threads?: boolean;
    show_files?: boolean;
    show_tool_display_mode_toggle?: boolean;
}
declare function AgentToolDisplayModeToggle(): react_jsx_runtime.JSX.Element | null;
declare function AgentWidget({ show_threads, show_files, show_tool_display_mode_toggle, }: AgentWidgetProps): react_jsx_runtime.JSX.Element;

declare function AgentComposer(): react_jsx_runtime.JSX.Element;
declare function AgentChatPanel(): react_jsx_runtime.JSX.Element;

declare function AgentThreadList(): react_jsx_runtime.JSX.Element;

declare function AgentFilesPanel(): react_jsx_runtime.JSX.Element;

export { type AgentBlockRenderer, AgentChatPanel, AgentComposer, type AgentContextValue, AgentFilesPanel, type AgentHeaders, AgentProvider, type AgentProviderProps, type AgentRendererProps, type AgentRendererRegistry, AgentThreadList, type AgentThreadListItem, type AgentThreadState, type AgentTodoItem, AgentToolDisplayModeToggle, type AgentUiBlock, AgentWidget, type AgentWidgetProps, type ResolveAgentHeaders, type ToolDisplayMode, useAgent };
