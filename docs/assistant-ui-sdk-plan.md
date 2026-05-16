# Assistant UI SDK Plan

## Purpose

This document records the intent and implementation direction for a separate React SDK built on top of `assistant-ui`.

The current package, `packages/agent-ui`, is a lightweight custom React UI for LangGraph-backed agents. It works as a plug-and-play widget and exposes composable primitives, but it owns its own visual system, runtime provider, stream handling, thread list, message rendering, and custom renderer registry.

The new goal is to build a second package alongside it that uses `assistant-ui` as the UI/runtime foundation. The intention is not to replace `packages/agent-ui` immediately. The intention is to provide an alternate SDK that is more extensible for future generated UI features such as charts, tables, forms, approval cards, file previews, and other custom message-level or workspace-level components.

This package should also preserve the page-context architecture we have been designing. The UI runtime and generated UI layer should come from assistant-ui where useful, but the host-facing context contract remains ours.

## High-Level Decision

Create a sibling package, likely:

```text
packages/assistant-agent-ui
```

This package should expose a stable host-facing API similar to `@nrohan09/agent-ui`, while internally using `assistant-ui` and its LangGraph integration.

The package should own a small LangGraph stream adapter instead of using `unstable_createLangGraphStream` directly. That adapter is where we resolve request-time headers, merge `run_context`, collect page context, and send the final LangGraph `context` payload.

The package may require shadcn/Tailwind dependencies. That is acceptable. We are prioritizing extensibility and the ability to customize generated UI over avoiding styling/runtime dependencies.

## What We Are Trying To Achieve

The desired developer experience should look roughly like this:

```tsx
"use client";

import {
  AssistantAgentProvider,
  AssistantAgentWidget,
} from "@nrohan09/assistant-agent-ui";

export function AnalystAgent() {
  return (
    <AssistantAgentProvider
      deployment_url={process.env.NEXT_PUBLIC_LANGGRAPH_URL!}
      assistant_id="my_agent"
      run_context={{
        database_id: process.env.NEXT_PUBLIC_LANGGRAPH_DATABASE_ID,
      }}
      auto_page_context
      resolve_page_context={async () => ({
        route: window.location.pathname,
      })}
      resolve_headers={async () => ({
        "X-Api-Key": await fetch("/api/agent-token").then((res) => res.text()),
      })}
      renderers={{
        chart: ChartRenderer,
        table: TableRenderer,
      }}
    >
      <AssistantAgentWidget />
    </AssistantAgentProvider>
  );
}
```

The consuming app should own deployment URL, assistant ID, auth, runtime context, page context, and renderer registrations. The SDK should own the bridge to assistant-ui and LangGraph.

## Why Not Reuse The Current AgentProvider

Do not wrap the existing `AgentProvider` inside assistant-ui.

Both the current SDK and assistant-ui own the same layer of responsibility:

- LangGraph client creation
- streaming state
- message submission
- thread ID handling
- interrupt handling
- thread loading
- cancellation
- generated UI rendering

Using both providers at once would duplicate runtime ownership and create ambiguous state. The cleaner design is to build a new provider that wraps assistant-ui's runtime provider directly.

## Current Package Baseline

The existing `packages/agent-ui` package currently provides:

- `AgentProvider`
- `useAgent`
- `AgentWidget`
- `AgentChatPanel`
- `AgentComposer`
- `AgentThreadList`
- `AgentFilesPanel`
- `renderers` for custom `ui` blocks
- host-owned `deployment_url`
- host-owned `assistant_id`
- host-owned `headers` and `resolve_headers`
- host-owned `run_context`
- current canonical runtime keys such as `database_id`

The new package should preserve the successful parts of this public contract, especially the host-owned configuration model and canonical key naming.

## Canonical Contract Decisions

Follow the repository conventions in `AGENTS.md`.

Important contract decisions:

- Runtime database selection key remains `database_id`.
- LangGraph runtime values are sent in `context`, not `config.configurable`.
- The package API should use one canonical naming style per boundary.
- Avoid permanent aliasing between naming styles.
- If compatibility aliases are ever introduced, treat them as temporary migration bridges with clear cleanup criteria.

Proposed package prop names should match the current package for continuity:

```ts
export type AssistantAgentPageContext = Record<string, unknown>;

export type AssistantAgentDomContextOptions =
  | false
  | {
      selectors?: string[];
      max_text_chars?: number;
    };

export interface AssistantAgentPageContextInput {
  deployment_url: string;
  assistant_id: string;
  thread_id?: string | null;
}

export type ResolveAssistantAgentPageContext = (
  input: AssistantAgentPageContextInput,
) => AssistantAgentPageContext | Promise<AssistantAgentPageContext>;

export interface AssistantAgentInterruptAction {
  id: string;
  label: string;
  resume_value: unknown;
}

export interface AssistantAgentProviderProps {
  children: React.ReactNode;
  deployment_url: string;
  assistant_id: string;
  headers?: Record<string, string>;
  resolve_headers?: ResolveAssistantAgentHeaders;
  initial_thread_id?: string | null;
  run_context?: Record<string, unknown>;
  run_config?: Config;
  auto_page_context?: boolean;
  dom_context?: AssistantAgentDomContextOptions;
  resolve_page_context?: ResolveAssistantAgentPageContext;
  renderers?: AssistantAgentRendererRegistry;
  interrupt_actions?: AssistantAgentInterruptAction[];
}
```

## Assistant UI Capabilities Relevant To This Project

assistant-ui supports the capabilities needed for this direction:

- LangGraph runtime integration through `@assistant-ui/react-langgraph`.
- Default chat UI components.
- shadcn/Tailwind-based components.
- Lower-level primitives for deeper customization.
- Tool-call UI rendering through `makeAssistantToolUI`.
- Data/generated UI rendering through `makeAssistantDataUI` and renderer registration.
- Runtime provider model through `AssistantRuntimeProvider`.
- Thread and message primitives.
- Interrupt-related LangGraph flows.

The most important point is that assistant-ui already has extension points for generated UI. This is the reason it is a good fit for charts and future custom components.

assistant-ui does not remove the need for our page-context layer. It gives us the UI/runtime primitives, while our SDK still needs to collect and pass structured app context to LangGraph.

## Chart Support

Charts are supported through assistant-ui's generated UI extension model. The SDK now includes a built-in `chart` renderer, and host apps can override it with `renderers.chart`.

There are two practical approaches:

1. Tool UI

The backend calls a tool such as `generate_chart`. The frontend registers a tool UI renderer. When that tool call appears in the conversation, assistant-ui renders a custom chart component for the tool call/result.

This is useful when the chart is tied directly to a tool invocation.

2. Data UI / Generated UI Message

The LangGraph backend emits a structured UI message such as:

```ts
{
  kind: "bar",
  title: "Revenue by Month",
  x_key: "month",
  y_key: "revenue",
  rows: [
    { month: "Jan", revenue: 12000 },
    { month: "Feb", revenue: 18000 }
  ],
  summary: "Revenue increased in February."
}
```

The backend emits this with LangGraph's Python UI API:

```py
push_ui_message("chart", payload)
```

The package renders it automatically. Host apps can override the built-in renderer:

```tsx
renderers={{
  chart: CustomChartRenderer,
}}
```

Canonical chart payload:

```ts
type ChartPayload = {
  kind: "bar" | "line" | "area" | "pie";
  title: string;
  summary?: string;
  x_key?: string;
  y_key?: string;
  series?: string[];
  label_key?: string;
  value_key?: string;
  rows: Record<string, string | number | null>[];
};
```

This is the preferred long-term model for arbitrary generated UI blocks because it mirrors the current `renderers` concept in `packages/agent-ui`.

## Extensibility Goals

The new SDK should make the following customizations straightforward:

- Render charts from structured backend output.
- Render tables from structured backend output.
- Render metrics cards.
- Render approval or review cards.
- Render forms or parameter editors.
- Render file previews.
- Render citations or source cards.
- Replace message bubbles.
- Replace the composer.
- Replace or hide the thread list.
- Add side panels such as files, todos, database metadata, or execution traces.
- Provide custom empty, loading, error, and interrupted states.

There should be two levels of customization:

1. Simple renderer registration for generated UI blocks.

This should be the primary extension path for most consumers.

2. Deep component composition for custom layouts.

The package should export lower-level pieces so a host app can build its own layout without forking the SDK.

The package should also expose two ready-made visual entry points:

- `AssistantAgentWidget`: lightweight package-owned widget for minimal dependencies and predictable styling.
- `AssistantAgentThread`: assistant-ui-primitives-based widget for a look and behavior closer to assistant-ui examples while still using our provider and LangGraph context adapter.

## Proposed Public API

Initial exports:

```ts
export { AssistantAgentProvider } from "./assistant-agent-provider";
export { AssistantAgentThread } from "./assistant-agent-thread";
export { AssistantAgentWidget } from "./assistant-agent-widget";
export { useAssistantAgent } from "./assistant-agent-context";
export { useAssistantAgentPageContext } from "./assistant-agent-page-context";
export { AssistantAgentThreadList } from "./assistant-agent-thread-list";
export { AssistantAgentFilesPanel } from "./assistant-agent-files-panel";
export { AssistantAgentTodosPanel } from "./assistant-agent-todos-panel";
export type {
  AssistantAgentProviderProps,
  AssistantAgentContextValue,
  AssistantAgentRenderer,
  AssistantAgentRendererRegistry,
  AssistantAgentRunContext,
  AssistantAgentPageContext,
  AssistantAgentPageContextInput,
  AssistantAgentDomContextOptions,
  AssistantAgentInterruptAction,
  ResolveAssistantAgentPageContext,
  ResolveAssistantAgentHeaders,
};
```

The first implementation does not need every export above, but the package should be designed so these fit naturally.

## Provider Responsibilities

`AssistantAgentProvider` should:

- Create or configure the assistant-ui LangGraph runtime.
- Accept `deployment_url`.
- Accept `assistant_id`.
- Accept `headers`.
- Accept `resolve_headers`.
- Accept `run_context`.
- Accept `run_config`.
- Accept `auto_page_context`.
- Accept `dom_context`.
- Accept `resolve_page_context`.
- Accept `initial_thread_id`.
- Preserve the `database_id` runtime contract.
- Pass runtime context to LangGraph using `context`.
- Collect page context at message-send time.
- Maintain a registry for mounted child components that contribute page context.
- Register custom generated UI renderers.
- Provide a small local context for app-specific state not covered by assistant-ui, such as files, todos, and package-level configuration.

## Runtime Context Handling

The new package should preserve the current behavior:

- `run_context` is merged into the LangGraph submit options as `context`.
- Page context is nested under `context.page_context`.
- `resolve_page_context` and registered page-context resolvers are evaluated at message-send time.
- Values from deprecated `run_config.configurable` should not become the long-term path.
- If `run_config.configurable` compatibility is needed, it should be explicit, documented, and removable.

Preferred submit shape:

```ts
{
  context: {
    database_id: "rms_dev",
    page_context: {
      browser: {
        url: "https://app.example.com/orders",
        path: "/orders",
        title: "Orders"
      },
      table_orders: {
        selected_order_id: "order_123"
      }
    }
  }
}
```

Avoid making `config.configurable.database_id` a permanent supported path.

## Validated LangGraph Adapter Decision

`@assistant-ui/react-langgraph` is compatible with this direction, but we should use it through a package-owned stream adapter.

The published `@assistant-ui/react-langgraph@0.13.11` package exposes `useLangGraphRuntime({ stream })`, where `stream` is a caller-owned async function. That gives our package a request-time integration point.

The built-in `unstable_createLangGraphStream` helper forwards assistant-ui's `runConfig` into LangGraph `config`, but it does not expose a first-class way to add fresh LangGraph `context`. Because our contract depends on `context.database_id` and `context.page_context`, the new package should not depend on that helper for the main runtime path.

The adapter should roughly do this:

```ts
const runtime = useLangGraphRuntime({
  stream: async (messages, config) => {
    const { externalId } = await config.initialize();
    if (!externalId) {
      throw new Error("Thread has not been initialized.");
    }

    const requestHeaders = {
      ...headers,
      ...(await resolve_headers?.({
        deployment_url,
        assistant_id,
        thread_id: externalId,
      })),
    };

    const client = new Client({
      apiUrl: deployment_url,
      defaultHeaders: requestHeaders,
    });

    return client.runs.stream(externalId, assistant_id, {
      input: messages.length ? { messages } : null,
      command: config.command,
      config: run_config,
      context: await resolveLangGraphContext(),
      streamMode: ["messages", "updates", "custom"],
      signal: config.abortSignal,
      onDisconnect: "cancel",
    });
  },
});
```

`resolveLangGraphContext()` should be the package-owned function that merges stable runtime context with current page context.

## Page Context Handling

The assistant-ui package should support the same progressive page-context model:

```text
Level 1: zero-config browser context
Level 2: optional DOM / annotated-region context
Level 3: optional structured app context
```

The default context should be conservative:

```ts
{
  page_context: {
    browser: {
      url: window.location.href,
      path: window.location.pathname,
      title: document.title,
      selected_text: window.getSelection()?.toString() || null,
    }
  }
}
```

Apps that need richer context can provide a resolver:

```tsx
<AssistantAgentProvider
  deployment_url={deploymentUrl}
  assistant_id="my_agent"
  run_context={{ database_id: "rms_prod" }}
  resolve_page_context={() => ({
    page_type: "orders",
    selected_order_id: selectedOrderId,
    filters,
  })}
>
  <AssistantAgentWidget />
</AssistantAgentProvider>
```

For globally mounted widgets, pages and child components should be able to register context:

```tsx
useAssistantAgentPageContext("table_orders", () => ({
  selected_billing_type: selectedBillingType,
  selected_section_id: selectedSectionId,
  visible_order_ids: visibleOrders.map((order) => order.id),
}));
```

At message-send time, the package should merge context in one canonical shape:

```ts
const context = {
  ...run_context,
  page_context: {
    browser: getBrowserContext(),
    ...getDomContextIfEnabled(),
    ...await resolveRegisteredPageContext(),
    ...await resolve_page_context?.(),
  },
};
```

The backend receives this at `runtime.context.page_context`. The first backend implementation should expose it through a tool such as `get_current_page_context`, rather than injecting large context into every model call by default.

## Auth/Header Handling

The SDK should preserve the current host-owned auth model:

```ts
headers?: Record<string, string>;
resolve_headers?: (input: {
  deployment_url: string;
  assistant_id: string;
  thread_id?: string | null;
}) => Promise<Record<string, string>> | Record<string, string>;
```

`resolve_headers` should be evaluated close to request time, not only at provider mount time. This matters because tokens can expire and host state can change.

The same rule applies to thread loading and thread creation helpers. If those helpers call LangGraph directly, they should also resolve fresh headers instead of reusing stale provider-mount headers.

## Generated UI Renderer Model

The SDK should expose a stable renderer registry independent of assistant-ui internal naming.

Proposed type:

```ts
export type AssistantAgentRendererProps<TData = unknown> = {
  type: string;
  data: TData;
  metadata?: Record<string, unknown>;
  message_id?: string;
};

export type AssistantAgentRenderer<TData = unknown> =
  React.ComponentType<AssistantAgentRendererProps<TData>>;

export type AssistantAgentRendererRegistry =
  Record<string, AssistantAgentRenderer>;
```

The provider should translate this registry into assistant-ui's generated UI registration mechanism.

This lets the host app say:

```tsx
renderers={{
  chart: ChartRenderer,
  table: TableRenderer,
  metric: MetricRenderer,
}}
```

without needing to know assistant-ui internals.

## Default Widget

`AssistantAgentWidget` should provide a usable default layout.

Potential layout:

- Header with title and thread actions.
- Optional thread list.
- Assistant chat thread.
- Optional side panel for files/todos.

The default widget can be opinionated. That is acceptable because the package should also export composable pieces.

## Styling Decision

It is acceptable for this package to require shadcn/Tailwind.

The package should be explicit about that in its README:

- Required Tailwind setup.
- Required CSS import.
- Required shadcn/ui dependencies or generated components.
- How consumers can override theme tokens.

If assistant-ui copies components into the consuming app, document that clearly. If the package ships prebuilt components, document how Tailwind scans package source or compiled class names.

## Thread List

Thread list parity may require extra work.

Current `packages/agent-ui` performs manual `client.threads.search()` and builds thread titles/descriptions from messages. assistant-ui has thread-related concepts, but we should verify the exact APIs during implementation and isolate any unstable APIs behind our package.

Thread list support should be treated as a package-owned feature if assistant-ui does not provide exactly what we need.

## Files And Todos

The current agent state may include:

```ts
{
  files?: Record<string, string>;
  todos?: Array<{
    id: string;
    content: string;
    status: "pending" | "in_progress" | "completed";
    updated_at?: string | Date;
  }>;
}
```

assistant-ui primarily handles conversation UI. Files and todos should remain package-level additions unless there is a better assistant-ui-native path.

The new SDK can expose side panels that read these values from LangGraph state or from package context.

## Interrupts And Approvals

The current UI supports interrupt continuation and a default approval payload:

```ts
{ decisions: [{ type: "approve" }] }
```

The new SDK should support interrupts, but should avoid hardcoding this approval shape as the only path.

Better design:

```tsx
<AssistantAgentProvider
  interrupt_actions={[
    {
      id: "approve",
      label: "Approve",
      resume_value: { decisions: [{ type: "approve" }] },
    },
  ]}
>
```

This can be added after the initial MVP if needed.

## Package Scope

The package should not require consumers to know LangGraph SDK details for common use cases.

The package should expose:

- Simple provider props.
- Simple default widget.
- Simple custom renderer registration.
- Escape hatches for advanced customization.

The package should not expose unstable assistant-ui APIs directly unless clearly marked.

## Proposed Implementation Phases

### Phase 1: Research Spike / Minimal Package

Create `packages/assistant-agent-ui` with:

- `package.json`
- TypeScript config
- build script
- minimal provider
- package-owned LangGraph stream adapter
- minimal widget
- assistant-ui dependencies
- README

Prove:

- It compiles.
- It can mount in a React app.
- It can connect to a LangGraph deployment.
- It can send and stream messages.
- It can pass `database_id` through `context`.
- It can pass `page_context` through `context.page_context`.
- It can resolve headers at request time.

### Phase 2: Example Consumer

Create an example app, likely:

```text
examples/assistant-agent-ui-vite
```

The example should mirror the current Vite consumer:

- deployment URL input
- assistant ID input
- database ID input
- API key or bearer token input
- auth scheme header input
- page context preview
- simple registered page context example
- embedded widget
- custom chart renderer example

### Phase 3: Generated UI

Add the renderer registry bridge.

Prove:

- `chart` renderer can display structured chart data.
- Unknown UI block types have a safe fallback.
- Renderers can be provided by the host app.

### Phase 4: Thread List And Panels

Add parity features:

- thread list
- new thread
- select thread
- refresh threads
- files panel
- todos panel
- loading/error states

Use assistant-ui APIs where stable. Own the feature inside the package where needed.

### Phase 5: Documentation And Publishing

Document:

- Installation
- Tailwind/shadcn requirements
- provider API
- runtime context contract
- page context contract
- page context registration hook
- auth/header contract
- custom renderer examples
- chart example
- migration comparison with `@nrohan09/agent-ui`
- known limitations

## Success Criteria

The new SDK is successful if:

- A host app can embed it with fewer than 20 lines of integration code.
- The host app can pass `database_id` through `run_context`.
- The host app can pass current page context without replacing the widget runtime.
- Mounted child components can register page context under namespaced keys.
- The host app can register a chart renderer without forking the SDK.
- The host app can later replace parts of the layout without replacing the runtime.
- Existing `packages/agent-ui` consumers remain unaffected.
- The package hides assistant-ui instability behind a stable local API.

## Non-Goals

Initial non-goals:

- Do not replace `packages/agent-ui`.
- Do not migrate all examples immediately.
- Do not force every current consumer to adopt Tailwind.
- Do not support multiple naming styles for runtime keys.
- Do not build every possible custom panel in the first version.

## Risks

Known risks:

- Some assistant-ui LangGraph APIs may be unstable or marked experimental.
- Tailwind/shadcn packaging can be awkward for library distribution.
- The package-owned LangGraph stream adapter must track upstream assistant-ui API changes.
- Thread list parity may require manual LangGraph SDK calls.
- Files/todos are app-specific state and may not map directly to assistant-ui primitives.
- Generated UI contracts need backend and frontend agreement.
- Page context can expose sensitive host-app data if consumers send too much.

Mitigation:

- Keep the new package separate.
- Keep our public API small and stable.
- Isolate assistant-ui-specific APIs internally.
- Use a small example app to validate real integration before publishing.

## Recommended Next Step

Start with Phase 1 and Phase 2 together:

1. Scaffold `packages/assistant-agent-ui`.
2. Add a minimal provider using assistant-ui's LangGraph runtime.
3. Add a package-owned LangGraph stream adapter.
4. Add a minimal widget using assistant-ui components.
5. Add `examples/assistant-agent-ui-vite`.
6. Prove `database_id` is sent through `context`.
7. Prove `page_context` is sent through `context.page_context`.
8. Add one chart renderer example.

Only after that should we decide whether this package becomes the primary UI SDK.
