# Plug-And-Play Page Context Architecture

## Goal

`@nrohan09/agent-ui` should work as a plug-and-play AI UI for any React app.

The package should be useful with zero app-specific setup, but it should also let host apps provide richer structured context when they want the agent to understand the current page more deeply.

The design should not require Zustand, Redux, React Query, Next.js, React Router, or any specific state library.

## Core Principle

The package can automatically know generic browser/page facts.

Examples:

```text
- current URL
- current path
- document title
- selected text
- focused element label
- visible headings
```

The package cannot reliably know app-specific business meaning unless the host app provides it.

Examples:

```text
- selected customer
- selected order
- active branch
- active filters
- user permissions
- visible table rows and what they mean
```

So the package should use progressive context:

```text
Level 1: zero-config browser context
Level 2: optional DOM / annotated-region context
Level 3: optional structured app context
```

This keeps the package easy to adopt while still supporting high-quality integrations.

## Level 1: Zero-Config Browser Context

This should work in any React app immediately.

```tsx
import { AgentProvider, AgentWidget } from "@nrohan09/agent-ui";
import "@nrohan09/agent-ui/styles.css";

export function AppAgent() {
  return (
    <AgentProvider
      deployment_url="https://agent.example.com"
      assistant_id="my_agent"
    >
      <AgentWidget />
    </AgentProvider>
  );
}
```

The package can automatically include a conservative baseline context when a message is sent:

```ts
{
  page_context: {
    url: window.location.href,
    path: window.location.pathname,
    title: document.title,
    selected_text: window.getSelection()?.toString() || null,
  }
}
```

This baseline should stay small and safe. The package should not dump the full DOM by default.

## Level 2: Optional DOM Context

Some apps may want extra page awareness without adding code to every page.

This should be opt-in because DOM text can be noisy or sensitive.

Potential API:

```tsx
<AgentProvider
  deployment_url="https://agent.example.com"
  assistant_id="my_agent"
  dom_context={{
    selectors: ["main", "[data-ai-context]"],
    max_text_chars: 3000,
  }}
>
  <AgentWidget />
</AgentProvider>
```

The package can collect limited DOM information such as:

```text
- main heading
- section headings
- visible labels
- selected text
- text inside explicit [data-ai-context] regions
```

Host apps can mark useful regions:

```tsx
<section data-ai-context="orders-summary">
  ...
</section>
```

Avoid using `document.body.innerText` as the primary strategy. It is noisy, can include unrelated sidebar/navigation text, and may expose sensitive content.

## Level 3: Structured App Context

This is the highest-quality context because the host app controls exactly what the AI sees.

Potential API:

```tsx
<AgentProvider
  deployment_url={deploymentUrl}
  assistant_id="my_agent"
  run_context={{
    database_id: "rms_prod",
  }}
  resolve_page_context={async () => ({
    app_name: "RMS",
    page_type: "active_orders",
    route: window.location.pathname,
    selected_entity: {
      type: "branch",
      id: selectedBranchId,
    },
    filters,
    visible_summary: {
      order_count: 12,
      pending_kots: 4,
    },
  })}
>
  <AgentWidget />
</AgentProvider>
```

The resolver should be called at message-send time, not only when `AgentProvider` mounts. Page state changes often, so the agent should receive the latest state.

Examples of changing state:

```text
- selected tab
- filters
- selected row
- form values
- active branch
- route
```

## Global Agent Widgets

If the agent widget is mounted once at the app root, the root may not know every page's local state.

For that case, the package should expose a page-context registration hook.

Potential usage:

```tsx
<AgentProvider
  deployment_url={deploymentUrl}
  assistant_id="my_agent"
>
  <App />
  <AgentWidget />
</AgentProvider>
```

A page can optionally register richer context:

```tsx
function OrdersPage() {
  useAgentPageContext(
    () => ({
      page_type: "orders",
      selected_order_id: selectedOrderId,
      filters,
    }),
    [selectedOrderId, filters],
  );

  return <OrdersTable />;
}
```

Pages that do not register anything still get Level 1 zero-config context.

Pages that need deeper AI awareness can add one small hook.

## Proposed Package API

Provider props:

```ts
export type AgentPageContext = Record<string, unknown>;

export type AgentDomContextOptions = false | {
  selectors?: string[];
  max_text_chars?: number;
};

export interface AgentProviderProps {
  deployment_url: string;
  assistant_id: string;
  run_context?: Record<string, unknown>;
  resolve_page_context?: () => AgentPageContext | Promise<AgentPageContext>;
  auto_page_context?: boolean;
  dom_context?: AgentDomContextOptions;
}
```

Hook API:

```ts
export function useAgentPageContext(
  resolver: () => AgentPageContext | Promise<AgentPageContext>,
  deps?: React.DependencyList,
): void;
```

At message-send time, the package should merge context roughly like this:

```ts
const context = {
  ...run_context,
  page_context: {
    ...getAutoBrowserContext(),
    ...getDomContextIfEnabled(),
    ...await resolveRegisteredPageContext(),
    ...await resolve_page_context?.(),
  },
};
```

Then send it to LangGraph as runtime `context`:

```ts
stream.submit(input, {
  context,
});
```

Do not send long-lived runtime values under `config.configurable`. LangGraph's long-term direction is `context`.

## Backend Handling

The backend receives page context at:

```ts
context.page_context
```

The agent should be able to inspect it, but the backend should avoid injecting large page context into every model call by default.

Recommended first implementation: expose a tool.

```py
@tool
def get_current_page_context(runtime: ToolRuntime) -> str:
    """Return the current host app page context for this run."""
    page_context = getattr(runtime.context, "page_context", None)
    return json.dumps(page_context or {}, ensure_ascii=True)
```

The agent can call this when the user asks questions like:

```text
- what am I looking at?
- explain this page
- why does this order look wrong?
- summarize the visible filters
```

A later version can add prompt middleware if we decide the model should always see a compact page-context summary.

## What Host Apps Should Send

Good page context:

```ts
{
  page_type: "active_orders",
  route: "/dashboard",
  selected_entity: {
    type: "order",
    id: "order_123",
    label: "Table 7",
  },
  filters: {
    status: ["ORDER_PLACED", "ORDER_SERVED"],
  },
  visible_summary: {
    total_orders: 18,
    pending_kots: 4,
  },
}
```

Avoid sending:

```text
- full DOM text by default
- full Redux/Zustand stores
- full React Query cache
- full table datasets
- auth tokens
- database URLs
- hidden data the user should not expose
- secrets
```

## Why Not Require Zustand

Zustand can be used by a host app, but the package should not require it.

Bad package design:

```text
Install this package, install Zustand, and write every page into our store.
```

Better package design:

```text
Give us a function that returns page context. Use any state system you want.
```

This lets apps integrate with:

```text
- local React state
- React Context
- Redux
- Zustand
- Jotai
- React Query
- TanStack Router
- Next.js router
- React Router
- custom stores
```

## Recommended Implementation Order

1. Add automatic browser context to `@nrohan09/agent-ui`.
2. Add `resolve_page_context` to `AgentProvider`.
3. Add `useAgentPageContext` for globally mounted widgets.
4. Add optional `dom_context` support with safe limits.
5. Add backend `page_context` support to `AgentContext`.
6. Add a backend `get_current_page_context` tool.
7. Update README with examples for zero-config, direct resolver, and page hook usage.

## Final Recommendation

Build the package as progressive context:

```text
Zero-config browser context by default
Optional DOM context with safe limits
Optional structured context resolver
Optional page-level hook for global widgets
No required Zustand/Redux dependency
```

This gives consumers a plug-and-play AI immediately, while allowing deeper app-specific integrations when needed.
