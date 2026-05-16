# Assistant Agent UI Handover

Last updated: 2026-05-16

This document summarizes the current state of the plug-and-play assistant UI work across:

- `/Users/rohan/Desktop/projects/deep_analyst_agent`
- `/Users/rohan/Desktop/projects/rms2`

It is intended for a developer who needs to continue implementation without replaying the full conversation.

## Goal

Build a reusable React package that any host React app can install to interact with a LangGraph-backed agent.

The target package is:

```txt
@nrohan09/assistant-agent-ui
```

The package should provide:

- a plug-and-play assistant provider and chat thread
- LangGraph streaming support
- host-owned deployment/auth/runtime configuration
- page-context capture from the host app
- generated UI rendering, starting with charts
- an extension path for future generated UI such as tables, forms, visualizations, approvals, and file previews

## Repositories

### Main Agent Repo

```txt
/Users/rohan/Desktop/projects/deep_analyst_agent
```

Important paths:

```txt
main.py
prompts.py
settings.py
llm_factory.py
AGENTS.md
packages/assistant-agent-ui
packages/agent-ui
examples/assistant-agent-ui-vite
docs
```

### RMS2 Consumer App

```txt
/Users/rohan/Desktop/projects/rms2
```

Important paths:

```txt
src/components/AI/GlobalAssistant.tsx
src/components/layout/AppShellHeader.tsx
src/components/providers/SidebarShell.tsx
src/app/layout.tsx
src/components/inventory/dashboard/InventoryDashboard.tsx
next.config.ts
package.json
```

Developer note: the user previously requested not to run git commands in the RMS2 repository.

## Current Package Architecture

There are two UI packages in the agent repo:

```txt
packages/agent-ui
packages/assistant-agent-ui
```

`packages/agent-ui` is the older custom UI package.

`packages/assistant-agent-ui` is the newer package built on assistant-ui. This is the package currently integrated into RMS2.

The active package exports:

```ts
AssistantAgentProvider
AssistantAgentThread
AssistantAgentWidget
useAssistantAgent
useAssistantAgentPageContext
AssistantAgentChartRenderer
```

The most important files are:

```txt
packages/assistant-agent-ui/src/assistant-agent-provider.tsx
packages/assistant-agent-ui/src/assistant-agent-thread.tsx
packages/assistant-agent-ui/src/assistant-agent-widget.tsx
packages/assistant-agent-ui/src/page-context.tsx
packages/assistant-agent-ui/src/chart-renderer.tsx
packages/assistant-agent-ui/src/thought-blocks.ts
packages/assistant-agent-ui/src/styles.css
packages/assistant-agent-ui/src/types.ts
packages/assistant-agent-ui/src/index.ts
```

## Package Runtime Contract

The host app owns:

- `deployment_url`
- `assistant_id`
- auth headers
- `database_id`
- page context
- custom generated UI renderers

The package owns:

- assistant-ui runtime setup
- LangGraph stream adapter
- page-context collection
- renderer registry wiring
- default assistant thread UI
- default chart renderer

Runtime values must be sent through LangGraph `context`, not `config.configurable`.

Canonical keys:

```txt
user_id
database_id
tool_display_mode
page_context
```

These conventions are recorded in `AGENTS.md`.

## Assistant Provider Behavior

`AssistantAgentProvider` uses `useLangGraphRuntime` from `@assistant-ui/react-langgraph`.

The custom stream adapter:

- creates a LangGraph SDK `Client`
- resolves headers at request time
- creates or loads LangGraph threads
- strips `configurable` from `run_config`
- sends `streamMode: ["messages", "updates", "custom"]`
- sends runtime values under `context`
- includes collected page context under `context.page_context`

This avoids the LangGraph 0.6+ error:

```txt
Cannot specify both configurable and context. Prefer setting context alone.
```

## Page Context

Page context is collected at message-send time.

Sources:

- automatic browser context
- DOM context from elements matching configured selectors
- registered component/page context via `useAssistantAgentPageContext`
- host-provided context via `resolve_page_context`

The package exposes:

```ts
useAssistantAgentPageContext(key, resolver)
```

The provider merges registered context under the provided key:

```json
{
  "page_context": {
    "browser": {},
    "dom": {},
    "inventory_dashboard": {}
  }
}
```

The backend exposes this to the model through the `get_page_context` tool.

Prompt rule in `prompts.py`:

```txt
If the user asks about the current page, selected item, visible UI state, current cart/order/session, or anything explicitly "in page context", first call get_page_context.
```

## RMS2 Global Assistant Integration

RMS2 currently consumes the local package path:

```json
"@nrohan09/assistant-agent-ui": "file:../deep_analyst_agent/packages/assistant-agent-ui"
```

The installed package resolves to:

```txt
/Users/rohan/Desktop/projects/deep_analyst_agent/packages/assistant-agent-ui
```

No reinstall is required when package source changes, but `npm run build` must be run in the package so RMS2 sees updated `dist` files.

RMS2 global assistant files:

```txt
/Users/rohan/Desktop/projects/rms2/src/components/AI/GlobalAssistant.tsx
/Users/rohan/Desktop/projects/rms2/src/components/providers/SidebarShell.tsx
/Users/rohan/Desktop/projects/rms2/src/components/layout/AppShellHeader.tsx
/Users/rohan/Desktop/projects/rms2/src/app/layout.tsx
/Users/rohan/Desktop/projects/rms2/next.config.ts
```

`GlobalAssistant.tsx`:

- creates Supabase auth session
- sends `Authorization: Bearer <token>` if available
- sends `X-Database-Id` when `NEXT_PUBLIC_LANGGRAPH_DATABASE_ID` is set
- passes `run_context.database_id`
- enables `auto_page_context`
- enables DOM capture for `[data-ai-context]`
- adds app-level context:

```ts
resolve_page_context={() => ({
  app_name: "rms2",
  active_section: activeSection,
})}
```

The global assistant button is rendered in the app header next to existing controls.

`BIChat.tsx` was intentionally not modified in RMS2. The plan is to remove it later after the global assistant path is stable.

## RMS2 Inventory Dashboard Page Context

Added page-context registration in:

```txt
/Users/rohan/Desktop/projects/rms2/src/components/inventory/dashboard/InventoryDashboard.tsx
```

It registers:

```ts
useAssistantAgentPageContext("inventory_dashboard", () => ({
  page: "inventory_dashboard",
  loading,
  active_tab,
  warehouse,
  franchise_id,
  selected_filters,
  stock_summary,
  stock_health,
  visible_stock_items,
  category_counts,
  item_type_counts_for_selected_category,
}))
```

The visible stock item list is capped at 30 items:

```ts
filteredItems.slice(0, 30)
```

This lets users ask questions like:

- "What do you see on my screen?"
- "Which inventory tab am I on?"
- "How many negative stock items are visible?"
- "What filters are selected?"
- "Which warehouse is selected?"

## Backend Page Context

Backend files:

```txt
main.py
prompts.py
```

`AgentContext` includes:

```py
user_id: str | None
database_id: str | None
tool_display_mode: str | None
page_context: dict[str, Any] | None
```

`get_page_context` tool:

```py
@tool
def get_page_context(runtime: ToolRuntime) -> str:
    page_context = _resolve_page_context_from_runtime(runtime)
    if not page_context:
        return "No page context was provided for this run."
    return json.dumps(page_context, ensure_ascii=True, indent=2, default=str)
```

The model should call this tool before answering page-state questions.

## Database Selection

The host app selects which database the agent should use with:

```txt
database_id
```

Current canonical runtime key:

```txt
database_id
```

RMS2 sends it through:

- `X-Database-Id` header
- `run_context.database_id`

The backend resolves runtime-selected SQL tools lazily and caches toolkits per selected database.

The intended deployment env var for database mapping is:

```txt
DATABASE_URLS_JSON
```

Do not put actual database URLs or secrets in docs.

## Generated Charts

Charts are implemented end to end.

Backend tool:

```py
render_chart(...)
```

Canonical payload:

```json
{
  "kind": "bar",
  "title": "Title",
  "summary": "Optional summary",
  "x_key": "label",
  "y_key": "value",
  "series": ["value"],
  "label_key": "label",
  "value_key": "value",
  "rows": []
}
```

Supported chart kinds:

```txt
bar
line
area
pie
```

The backend sanitizes chart payloads before emitting UI.

Important implementation detail:

```py
push_ui_message("chart", payload, message=_find_chart_parent_message(runtime))
```

This attaches `metadata.message_id` to the LangGraph UI message. assistant-ui uses that `message_id` to render the chart inline in the relevant assistant turn.

Without `message_id`, assistant-ui treats the chart as orphan/global UI. That caused charts to appear near the bottom of the thread after follow-up questions.

Frontend built-in renderer:

```txt
packages/assistant-agent-ui/src/chart-renderer.tsx
```

It is pure SVG and has no Recharts/ECharts dependency. Host apps can override it:

```tsx
<AssistantAgentProvider
  renderers={{
    chart: CustomChartRenderer,
  }}
>
  <AssistantAgentThread />
</AssistantAgentProvider>
```

## Thought Block Handling

Gemma/Gemini sometimes emits literal tags like:

```txt
<thought>...</thought>
```

These are normal text output, not assistant-ui reasoning parts.

Current handling:

- no prompt rule suppressing thoughts
- UI parser collapses `<thought>...</thought>` blocks into `Reasoning` details panels
- normal final answer text remains visible

Files:

```txt
packages/assistant-agent-ui/src/thought-blocks.ts
packages/assistant-agent-ui/src/assistant-agent-thread.tsx
packages/assistant-agent-ui/src/assistant-agent-widget.tsx
packages/assistant-agent-ui/src/styles.css
```

The user explicitly asked to remove the prompt rule for now. Do not re-add it unless requested or leakage becomes problematic.

If leakage remains unacceptable later, options are:

1. Re-add a prompt rule telling the model not to emit scratchpad or `<thought>` tags.
2. Add backend output cleanup before messages reach the client.
3. Use a model/provider with better separation of reasoning from final output.

## LLM Provider

The backend was switched from OpenRouter to Gemini-compatible OpenAI endpoint.

Config keys:

```txt
DEFAULT_LLM_PROVIDER=gemini
DEFAULT_LLM_MODEL=gemma-4-31b-it
GEMINI_API_KEY
GEMINI_BASE_URL
```

Relevant files:

```txt
settings.py
llm_factory.py
gemma.py
.env
```

Do not commit secrets.

Render deployment must have matching environment variables if RMS2 points to Render.

## Local Development

### Build Assistant Package

Run after package source changes:

```bash
cd /Users/rohan/Desktop/projects/deep_analyst_agent/packages/assistant-agent-ui
npm run typecheck
npm run build
```

RMS2 uses the local package path, so building the package is usually enough. Restart RMS2 if Next does not hot-reload package changes.

### Start Local LangGraph Proxy

Use this when testing RMS2 against local backend:

```bash
cd /Users/rohan/Desktop/projects/deep_analyst_agent
uv run --with python-dotenv dotenv -f .env run -- python -m proxy_entrypoint
```

Expected services:

- internal LangGraph server on `127.0.0.1:8123`
- auth proxy on `localhost:8000`

Health check:

```bash
curl http://localhost:8000/ok
```

### Point RMS2 To Local Backend

In RMS2 env:

```txt
NEXT_PUBLIC_LANGGRAPH_URL=http://localhost:8000
NEXT_PUBLIC_LANGGRAPH_ASSISTANT_ID=my_agent
NEXT_PUBLIC_LANGGRAPH_DATABASE_ID=<configured database id>
```

Restart RMS2 after env changes:

```bash
cd /Users/rohan/Desktop/projects/rms2
npm run dev
```

RMS2 runs on:

```txt
http://localhost:7123
```

### Render Backend

If RMS2 points to:

```txt
https://deep-analyst-agent.onrender.com
```

then backend changes in `main.py`, `prompts.py`, `settings.py`, or `llm_factory.py` require a Render redeploy.

## Validation Already Run

Package:

```bash
cd packages/assistant-agent-ui
npm run typecheck
npm run build
```

Backend:

```bash
python -m compileall -q main.py
python -m compileall -q prompts.py
```

Chart stream validation:

- A local stream test emitted a chart custom event.
- The chart event included `metadata.message_id`.
- This confirms charts should render inline instead of as global bottom UI.

RMS2 Inventory Dashboard:

```bash
npx eslint src/components/inventory/dashboard/InventoryDashboard.tsx
```

This passed.

Full RMS2 `tsc` was started but took too long with no output and was stopped. A targeted structural validation was performed instead.

## Current Caveats

### Latest Package Is Local, Not Necessarily Published

RMS2 currently uses the local file dependency.

The latest `@nrohan09/assistant-agent-ui` changes may not be published to npm. If another app needs these changes from npm, bump version and publish.

### Chart Position Is Improved But Not Perfect

Charts are now attached to the AI message that invoked `render_chart`.

This is assistant-ui-compatible and fixes orphan/global rendering.

Possible limitation:

- The chart may render near the tool-call assistant message, not always after the final natural-language summary.

If a more polished layout is required, buffer chart payloads and attach them to the final assistant message in middleware.

### Thought Tags Are UI-Collapsed, Not Removed

The UI collapses `<thought>` blocks, but the raw model output still contains them.

If the model frequently emits thoughts, consider backend cleanup or a prompt rule.

### Page Context Is Opt-In Per Page/Component

Automatic browser and DOM context exists, but rich structured state requires page/components to register context.

Inventory Dashboard has structured context now. Other RMS2 pages still need explicit context registration if the agent should answer detailed page-state questions.

Candidate pages previously discussed:

```txt
src/components/pos/TableOrders.tsx
src/components/reports/FoodCostSnapshotsReport.tsx
src/components/inventory/dashboard/InventoryDashboard.tsx
```

Only `InventoryDashboard.tsx` has been updated so far.

### Summary Mode Guardrail

`tool_display_mode=summary` should hide raw database internals from user-facing tool display.

Schema-disclosure requests are blocked in summary mode.

Business analytics questions should still work.

## Publishing To NPM

Package path:

```bash
cd /Users/rohan/Desktop/projects/deep_analyst_agent/packages/assistant-agent-ui
```

Before publishing:

```bash
npm run clean
npm run typecheck
npm run build
npm pack --dry-run
```

Then bump version in `package.json` and publish:

```bash
npm publish --access public
```

If using an npm automation token:

```bash
printf '//registry.npmjs.org/:_authToken=${NPM_TOKEN}\n' > /tmp/npmrc-agent-ui
NPM_TOKEN='<token>' npm publish --access public --userconfig /tmp/npmrc-agent-ui
```

Do not commit tokens.

## Recommended Next Steps

1. Test RMS2 locally with `NEXT_PUBLIC_LANGGRAPH_URL=http://localhost:8000`.
2. Ask: "What do you see on my screen?" while on Inventory Dashboard.
3. Confirm `get_page_context` is called and the answer uses `inventory_dashboard`.
4. Ask a chart question, for example: "Show the stock health breakdown as a pie chart."
5. Confirm chart renders inline in the assistant turn.
6. If stable, redeploy Render with backend changes.
7. If needed by other apps, publish a new npm version of `@nrohan09/assistant-agent-ui`.
8. Add structured page context to `TableOrders.tsx` and `FoodCostSnapshotsReport.tsx`.

## Key Design Decisions

- Host apps own deployment/auth/config state.
- Runtime values use `context`, not `config.configurable`.
- Page context is pulled at message-send time, not continuously streamed.
- Structured context is preferred over DOM scraping for important app state.
- Generated UI uses assistant-ui data renderers.
- Built-in chart renderer is simple SVG; host apps can override.
- Thought leakage is handled in UI for now, not prompt-suppressed.
- RMS2 global assistant is separate from older `BIChat.tsx`.

## Quick Mental Model

The flow is:

```txt
RMS2 page state
  -> useAssistantAgentPageContext / DOM / browser context
  -> AssistantAgentProvider
  -> LangGraph context.page_context
  -> get_page_context tool
  -> model answer
```

For charts:

```txt
user asks for chart
  -> model computes/queries data
  -> render_chart tool
  -> push_ui_message("chart", payload, message=parent_ai_message)
  -> assistant-ui maps UI message to data part
  -> AssistantAgentChartRenderer renders SVG chart inline
```

