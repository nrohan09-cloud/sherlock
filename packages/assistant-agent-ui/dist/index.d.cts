import * as react_jsx_runtime from 'react/jsx-runtime';
import { Config } from '@langchain/langgraph-sdk';
import { LangChainMessage, UIMessage } from '@assistant-ui/react-langgraph';
import { ComponentType, ReactNode, DependencyList } from 'react';

type AssistantAgentHeaders = Record<string, string>;
type AssistantAgentToolDisplayMode = "raw" | "summary" | "hidden";
type AssistantAgentRunContext = Record<string, unknown> & {
    tool_display_mode?: AssistantAgentToolDisplayMode;
};
type AssistantAgentPageContext = Record<string, unknown>;
type AssistantAgentDomContextOptions = false | {
    selectors?: string[];
    max_text_chars?: number;
};
interface AssistantAgentRequestInput {
    deployment_url: string;
    assistant_id: string;
    thread_id?: string | null;
}
type ResolveAssistantAgentHeaders = (input: AssistantAgentRequestInput) => Promise<AssistantAgentHeaders> | AssistantAgentHeaders;
type ResolveAssistantAgentPageContext = (input: AssistantAgentRequestInput) => AssistantAgentPageContext | Promise<AssistantAgentPageContext>;
interface AssistantAgentRendererProps<TData = unknown> {
    type: string;
    data: TData;
    metadata?: Record<string, unknown>;
    message_id?: string;
}
type AssistantAgentRenderer<TData = unknown> = ComponentType<AssistantAgentRendererProps<TData>>;
type AssistantAgentRendererRegistry = Record<string, AssistantAgentRenderer>;
interface AssistantAgentInterruptAction {
    id: string;
    label: string;
    resume_value: unknown;
}
interface AssistantAgentProviderProps {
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
interface AssistantAgentContextValue {
    deployment_url: string;
    assistant_id: string;
    tool_display_mode: AssistantAgentToolDisplayMode;
    run_context?: AssistantAgentRunContext;
    run_config?: Config;
    renderers: AssistantAgentRendererRegistry;
    interrupt_actions: AssistantAgentInterruptAction[];
    resolve_current_page_context: (input?: Partial<AssistantAgentRequestInput>) => Promise<AssistantAgentPageContext>;
}
interface AssistantAgentThreadValues extends Record<string, unknown> {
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

declare function AssistantAgentProvider({ children, deployment_url, assistant_id, headers, resolve_headers, initial_thread_id, run_context, run_config, auto_page_context, dom_context, resolve_page_context, renderers, interrupt_actions, }: AssistantAgentProviderProps): react_jsx_runtime.JSX.Element;

declare function useAssistantAgent(): AssistantAgentContextValue;

interface AssistantAgentThreadProps {
    title?: string;
    show_thread_actions?: boolean;
    show_thread_ids?: boolean;
    show_context_preview?: boolean;
}
declare function AssistantAgentThread({ title, show_thread_actions, show_thread_ids, show_context_preview, }: AssistantAgentThreadProps): react_jsx_runtime.JSX.Element;

type AssistantAgentChartKind = "bar" | "line" | "area" | "pie";
type AssistantAgentChartValue = string | number | null;
type AssistantAgentChartRow = Record<string, AssistantAgentChartValue>;
type AssistantAgentChartSeries = {
    key: string;
    label?: string;
    color?: string;
};
interface AssistantAgentChartData {
    kind: AssistantAgentChartKind;
    title?: string;
    summary?: string;
    x_key?: string;
    y_key?: string;
    label_key?: string;
    value_key?: string;
    series?: Array<string | AssistantAgentChartSeries>;
    rows: AssistantAgentChartRow[];
}
declare function AssistantAgentChartRenderer({ data }: AssistantAgentRendererProps): react_jsx_runtime.JSX.Element;

interface AssistantAgentWidgetProps {
    title?: string;
    show_thread_actions?: boolean;
    show_thread_ids?: boolean;
    show_context_preview?: boolean;
}
declare function AssistantAgentWidget({ title, show_thread_actions, show_thread_ids, show_context_preview, }: AssistantAgentWidgetProps): react_jsx_runtime.JSX.Element;

type AssistantAgentPageContextResolver = () => AssistantAgentPageContext | Promise<AssistantAgentPageContext>;
declare function useAssistantAgentPageContext(key: string, resolver: AssistantAgentPageContextResolver, _deps?: DependencyList): void;

export { type AssistantAgentChartData, type AssistantAgentChartKind, AssistantAgentChartRenderer, type AssistantAgentChartRow, type AssistantAgentChartSeries, type AssistantAgentChartValue, type AssistantAgentContextValue, type AssistantAgentDomContextOptions, type AssistantAgentHeaders, type AssistantAgentInterruptAction, type AssistantAgentPageContext, AssistantAgentProvider, type AssistantAgentProviderProps, type AssistantAgentRenderer, type AssistantAgentRendererProps, type AssistantAgentRendererRegistry, type AssistantAgentRequestInput, type AssistantAgentRunContext, AssistantAgentThread, type AssistantAgentThreadProps, type AssistantAgentThreadValues, type AssistantAgentToolDisplayMode, AssistantAgentWidget, type AssistantAgentWidgetProps, type ResolveAssistantAgentHeaders, type ResolveAssistantAgentPageContext, useAssistantAgent, useAssistantAgentPageContext };
