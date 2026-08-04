# @nrohan09/assistant-agent-ui

assistant-ui powered React SDK for LangGraph-backed agents.

This package is a sibling to `@nrohan09/agent-ui`. It keeps the same host-owned configuration model, but uses assistant-ui's runtime foundation so generated UI such as charts, tables, approvals, and custom data blocks can be added without replacing the SDK.

## Install

```bash
npm install @nrohan09/assistant-agent-ui react react-dom
```

## Usage

```tsx
"use client";

import {
  AssistantAgentProvider,
  AssistantAgentThread,
  AssistantAgentWidget,
} from "@nrohan09/assistant-agent-ui";
import "@nrohan09/assistant-agent-ui/styles.css";

export function AppAssistant() {
  return (
    <AssistantAgentProvider
      deployment_url={process.env.NEXT_PUBLIC_LANGGRAPH_URL!}
      assistant_id="my_agent"
      run_context={{
        database_id: process.env.NEXT_PUBLIC_LANGGRAPH_DATABASE_ID,
      }}
      auto_page_context
    >
      <AssistantAgentWidget />
    </AssistantAgentProvider>
  );
}
```

`AssistantAgentWidget` is the lightweight package-owned widget. `AssistantAgentThread`
uses assistant-ui primitives for a visual style closer to assistant-ui examples:

```tsx
<AssistantAgentProvider deployment_url={deploymentUrl} assistant_id="my_agent">
  <AssistantAgentThread show_thread_ids={false} />
</AssistantAgentProvider>
```

Set `show_thread_ids={false}` on `AssistantAgentThread` or
`AssistantAgentWidget` to hide technical thread identifiers while preserving
thread history and the new-thread action. Thread identifiers remain visible by
default for backward compatibility.

## Tool Display Modes

Set the canonical `tool_display_mode` in `run_context`:

```tsx
<AssistantAgentProvider
  deployment_url={deploymentUrl}
  assistant_id="my_agent"
  run_context={{
    database_id: "rms_dev",
    tool_display_mode: "hidden",
  }}
>
  <AssistantAgentThread />
</AssistantAgentProvider>
```

- `hidden` shows one short, LLM-generated progress line. It has no timer, chevron, collapsible work section, reasoning, tool arguments, or tool results.
- `summary` shows safe high-level progress and retains the collapsible work-details section.
- `raw` retains raw tool and reasoning display behavior and should only be used for trusted technical users.

The provider sends the selected value both as `context.tool_display_mode` and the `x-tool-display-mode` request header so streaming and thread-history responses use the same policy.

## Page Context

Stable runtime values go in `run_context`. Current page state goes in `page_context`, which the package sends to LangGraph as runtime `context.page_context`.

When `run_context.database_id` is set, the provider also scopes thread history
and new-thread metadata to that database. This prevents histories from different
database targets from being mixed when connecting directly to a local LangGraph
development server.

```tsx
<AssistantAgentProvider
  deployment_url={deploymentUrl}
  assistant_id="my_agent"
  run_context={{ database_id: "rms_dev" }}
  resolve_page_context={() => ({
    page_type: "orders",
    selected_order_id: selectedOrderId,
    filters,
  })}
>
  <AssistantAgentWidget />
</AssistantAgentProvider>
```

Pages and mounted child components can register namespaced context:

```tsx
import { useAssistantAgentPageContext } from "@nrohan09/assistant-agent-ui";

function OrdersTable() {
  useAssistantAgentPageContext("table_orders", () => ({
    selected_billing_type: selectedBillingType,
    visible_order_ids: visibleOrders.map((order) => order.id),
  }));

  return null;
}
```

## Renderers

The package includes a built-in `chart` renderer for assistant-ui/LangGraph data UI messages.
The backend should emit this canonical payload:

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

Host apps can override built-ins or add new renderers by name:

```tsx
<AssistantAgentProvider
  deployment_url={deploymentUrl}
  assistant_id="my_agent"
  renderers={{
    chart: CustomChartRenderer,
    table: TableRenderer,
  }}
>
  <AssistantAgentWidget />
</AssistantAgentProvider>
```

## Runtime Contract

The package sends LangGraph runtime values in `context`, not `config.configurable`.

```ts
{
  context: {
    database_id: "rms_dev",
    page_context: {
      browser: {
        path: "/orders"
      },
      table_orders: {
        visible_order_ids: ["order_1"]
      }
    }
  }
}
```

`resolve_headers` runs close to request time so host apps can provide fresh auth tokens.
