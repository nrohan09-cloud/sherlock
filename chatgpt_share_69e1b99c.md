# AI Page Context Integration

Source: https://chatgpt.com/share/69e1b99c-87d0-83e8-8ce8-116b1fc8f79b
Shared conversation ID: 69e1b99c-87d0-83e8-8ce8-116b1fc8f79b
Backing conversation ID: 69e1b677-910c-83e8-a108-3bd9342eae27
Default model: gpt-5-4-thinking
Extracted: 2026-04-17

Note: This markdown includes visible user/assistant messages from the shared page. Raw fetched HTML is saved next to this file.

## 1. User

Message ID: `bbb21ca6-79d9-48f5-82b2-f3d6e7eb13bf`
Created: 2026-04-17T04:27:37.559765Z

I'm building an ai which will be accessible from every page of my react application. How can I let the ai see what's on the page when chatting with it? It is not a static site

## 2. Assistant

Message ID: `9e534e82-57d5-447d-8cb7-4b13810b441d`
Created: 2026-04-17T04:27:37.721336Z

You should not make the AI “look at the page” like a human. In a React app, the reliable way is to **feed the assistant a structured representation of the current page state**.

For a non-static app, there are 4 common approaches.

## 1. Send a page context object
On every page, build a small JSON snapshot of what matters right now, such as:

- route and page type
- selected entity or record
- visible table rows
- active filters
- form field values
- user selections
- error states
- permissions / feature flags

Example shape:

```js
const pageContext = {
  route: "/customers/123",
  pageType: "customer_detail",
  customer: {
    id: "123",
    name: "Acme Corp",
    plan: "Enterprise",
    healthScore: 72,
  },
  visibleSections: ["overview", "tickets", "billing"],
  tickets: [
    { id: "t1", title: "Login issue", status: "open" },
    { id: "t2", title: "Billing mismatch", status: "closed" }
  ],
  filters: {
    ticketStatus: "all"
  },
  selectedText: null
};
```

Then include this with the chat request:

```js
await fetch("/api/chat", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    messages,
    pageContext
  })
});
```

This is the best default pattern.

---

## 2. Maintain a global “AI-readable state layer”
Since your AI is available from every page, create a shared context/store that each page updates.

For example with Zustand, Redux, or React Context:

```js
const aiContext = {
  currentPage: "customer_detail",
  route: "/customers/123",
  entities: {...},
  visibleData: {...},
  uiState: {...}
};
```

Each page registers what it wants the AI to know. Your chat widget reads from this store.

This is better than scraping the DOM because:
- it works with dynamic content
- data is cleaner
- the AI sees business meaning, not raw HTML
- it is easier to control privacy

---

## 3. Expose “page adapters”
Each page can define a function like:

```js
function getAIContext() {
  return {
    pageType: "invoice_page",
    invoiceId: invoice.id,
    status: invoice.status,
    total: invoice.total,
    lineItems: visibleLineItems,
    canEdit: permissions.canEdit
  };
}
```

Your global assistant calls the current page’s adapter.

This scales well because each page decides:
- what is important
- what is safe
- how to summarize dynamic UI state

This is often the cleanest architecture for larger apps.

---

## 4. Optionally include DOM-derived context, but only as backup
You *can* inspect the rendered page using the DOM, but this should be secondary.

For example:
- headings
- labels
- currently visible text
- selected text
- table headers

You can extract with refs or query selectors:

```js
const visibleText = document.body.innerText.slice(0, 5000);
```

But raw DOM has problems:
- noisy
- misses semantic meaning
- hard for complex apps
- may include irrelevant text
- risky for sensitive data

So: **prefer app state over DOM scraping**.

---

# Recommended architecture

Use a combination of:

- **global assistant store**
- **page-specific context adapter**
- **optional selected text / DOM snippet**
- **server-side tool access for deeper data fetches**

Flow:

1. User opens chat.
2. Chat widget asks current page for AI context.
3. Widget sends:
   - chat history
   - current route
   - page context JSON
   - maybe selected text
4. Backend builds prompt for the model.
5. If needed, backend calls tools/APIs to fetch more app data.

---

# What to send to the model

Send only what the assistant needs.

Good:
- current record summary
- visible rows
- active filters
- current tab
- validation errors
- selected item
- page title

Avoid dumping:
- full Redux store
- all DOM HTML
- huge datasets
- secrets/tokens
- hidden data the user should not expose

A good rule is:
**send the same information a smart human support agent would need to help with that page**.

---

# Example prompt payload

```js
const payload = {
  messages: [
    { role: "user", content: "Why is this customer marked unhealthy?" }
  ],
  context: {
    app: {
      route: "/customers/123",
      page: "customer_detail"
    },
    page: {
      customerName: "Acme Corp",
      healthScore: 72,
      churnRisk: "medium",
      openTickets: 3,
      lastPaymentStatus: "failed",
      selectedTab: "overview"
    }
  }
};
```

Then on the server:

```js
const systemPrompt = `
You are an assistant inside a React application.
Use the provided page context to answer questions about what the user is currently viewing.
If the context is insufficient, say what extra information is needed.
Do not assume hidden page data.
`;
```

---

# Best practice for dynamic pages

For dynamic apps, split context into 3 layers:

## Layer 1: UI context
What page is open, what tab is selected, what filters are active.

## Layer 2: business data context
The actual entity data the user is viewing.

## Layer 3: interaction context
What the user clicked, highlighted, selected, or edited recently.

That gives the model enough situational awareness.

---

# Important security point

Do not let the AI automatically see everything on every page unless you explicitly curate it.

You should have a whitelist of fields the AI is allowed to access. Otherwise you risk leaking:
- PII
- financial data
- admin-only data
- hidden UI state
- tokens or internal IDs

So build an **AI-safe context object**, not a raw page dump.

---

# Practical React pattern

A good implementation is:

- `AIProvider` at app root
- `useAIContext()` hook
- each page calls `registerPageContext(...)`
- chat panel reads merged context

Example:

```js
// AIContextProvider.js
const AIContext = createContext(null);

export function AIProvider({ children }) {
  const [pageContext, setPageContext] = useState({});

  return (
    <AIContext.Provider value={{ pageContext, setPageContext }}>
      {children}
    </AIContext.Provider>
  );
}

export function useAIContext() {
  return useContext(AIContext);
}
```

On a page:

```js
function CustomerPage() {
  const { setPageContext } = useAIContext();

  useEffect(() => {
    setPageContext({
      pageType: "customer_detail",
      route: window.location.pathname,
      customer: {
        id: customer.id,
        name: customer.name,
        plan: customer.plan
      },
      selectedTab
    });
  }, [customer, selectedTab, setPageContext]);

  return <div>...</div>;
}
```

In chat widget:

```js
function ChatWidget() {
  const { pageContext } = useAIContext();

  const sendMessage = async (text) => {
    await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: text }],
        pageContext
      })
    });
  };
}
```

---

# When this is not enough

If users ask questions like:
- “Summarize this whole dashboard”
- “Why is this metric dropping?”
- “Compare all rows in this table”

then page context alone may be too small. In that case:
- send visible summary to the LLM
- let backend tools query the underlying data source
- return grounded answers

So the AI should see both:
- what is on screen now
- how to fetch deeper underlying data if needed

---

# Bottom line

The right approach is:

**Do not give the AI the raw page. Give it a structured, curated snapshot of the page’s current state from your React app.**

Best architecture:
- global AI provider
- per-page context adapters
- optional DOM/selected-text fallback
- backend tools for deeper data

If you want, I can sketch a production-ready pattern for this in React with a chat widget, page adapters, and backend API shape.

## 3. User

Message ID: `bbb2120d-ea5a-475e-9a4a-e13bd5d469e0`
Created: 2026-04-17T04:34:58.973938Z

Is dom same as react state

## 4. Assistant

Message ID: `97563fb8-e1a2-4c28-a05e-c39108a2d406`
Created: 2026-04-17T04:34:59.196972Z

No.

They are related, but they are not the same thing.

## React state
React state is your **application data in memory**.

Example:
```js
const [count, setCount] = useState(0);
```

Here, `count` lives in React's state system. It represents what your UI should show.

## DOM
The DOM is the **actual browser tree of rendered elements**.

Example:
```html
<button>Count: 0</button>
```

That button element in the browser is part of the DOM.

## Relationship
In React, state usually **drives** the DOM.

- state changes
- React re-renders
- DOM gets updated

So:

- **React state = source of truth**
- **DOM = rendered output**

## Example
```js
function Counter() {
  const [count, setCount] = useState(0);

  return (
    <button onClick={() => setCount(count + 1)}>
      Count: {count}
    </button>
  );
}
```

Here:
- `count` is React state
- `<button>Count: 0</button>` is DOM output

If `count` becomes `1`, React updates the DOM to show `Count: 1`.

## Why this matters for your AI idea
If you let the AI read the **DOM**, it only sees rendered text/elements.

It may **not** see:
- hidden business meaning
- raw objects
- IDs
- filters not shown on screen
- app-level data relationships

If you let the AI read **React/app state**, it can see the structured meaning, like:

```js
{
  page: "customer_detail",
  customerId: "123",
  healthScore: 72,
  selectedTab: "billing"
}
```

That is much more useful than raw DOM like:

```html
<h1>Acme Corp</h1>
<div>72</div>
```

## Simple rule
- Use **React state / app data** when you want the AI to understand the page
- Use **DOM** only as a fallback for visible text or selection

A good mental model is:

**State is the meaning. DOM is the presentation.**

If you want, I can also explain **DOM vs virtual DOM vs React state** in one compact example.

## 5. User

Message ID: `bbb2187d-7012-4b57-a180-42df676b36a1`
Created: 2026-04-17T04:35:50.098760Z

How to pass react state

## 6. Assistant

Message ID: `6fbc03a6-eb2e-4ecf-8a5f-86f6d17b1f6e`
Created: 2026-04-17T04:35:50.392702Z

Usually you **don’t pass all React state directly** to the AI. You create a **small context object from state** and send that.

## 1. Read state inside the page/component

```jsx
function CustomerPage() {
  const [selectedTab, setSelectedTab] = useState("overview");
  const [filters, setFilters] = useState({ status: "open" });

  const customer = {
    id: "123",
    name: "Acme Corp",
    healthScore: 72,
  };

  const sendToAI = async (message) => {
    const pageContext = {
      page: "customer_detail",
      selectedTab,
      filters,
      customer,
    };

    await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        pageContext,
      }),
    });
  };

  return (
    <button onClick={() => sendToAI("Why is this customer unhealthy?")}>
      Ask AI
    </button>
  );
}
```

That is the basic pattern:
- read current React state
- build JSON
- send it to backend

---

## 2. If your AI widget is global
If the AI is accessible from every page, keep AI-readable state in a shared store or context.

### Using React Context

```jsx
import { createContext, useContext, useState } from "react";

const AIContext = createContext(null);

export function AIProvider({ children }) {
  const [pageContext, setPageContext] = useState({});

  return (
    <AIContext.Provider value={{ pageContext, setPageContext }}>
      {children}
    </AIContext.Provider>
  );
}

export function useAIContext() {
  return useContext(AIContext);
}
```

Wrap your app:

```jsx
<AIProvider>
  <App />
</AIProvider>
```

Then each page updates what AI should know:

```jsx
function CustomerPage() {
  const { setPageContext } = useAIContext();
  const [selectedTab, setSelectedTab] = useState("overview");

  const customer = {
    id: "123",
    name: "Acme Corp",
    healthScore: 72,
  };

  useEffect(() => {
    setPageContext({
      page: "customer_detail",
      customer,
      selectedTab,
    });
  }, [customer, selectedTab, setPageContext]);

  return <div>...</div>;
}
```

And the global chat widget reads it:

```jsx
function ChatWidget() {
  const { pageContext } = useAIContext();

  const sendMessage = async (message) => {
    await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        pageContext,
      }),
    });
  };

  return <button onClick={() => sendMessage("Summarize this page")}>Ask</button>;
}
```

---

## 3. If state is in Redux or Zustand
Same idea: read from store, then send selected pieces.

### Redux example
```jsx
const customer = useSelector((state) => state.customer.current);
const selectedTab = useSelector((state) => state.ui.selectedTab);
const filters = useSelector((state) => state.ui.filters);

const pageContext = {
  page: "customer_detail",
  customer: {
    id: customer.id,
    name: customer.name,
    healthScore: customer.healthScore,
  },
  selectedTab,
  filters,
};
```

Then send `pageContext` in your API request.

---

## 4. Only pass serializable data
Your request body must be JSON, so pass:
- strings
- numbers
- booleans
- arrays
- plain objects

Do **not** pass:
- functions
- DOM nodes
- class instances
- circular objects
- huge raw store dumps

Bad:
```js
{
  setSelectedTab,
  elementRef,
  wholeReduxStore
}
```

Good:
```js
{
  selectedTab: "billing",
  customerId: "123",
  visibleTicketCount: 4
}
```

---

## 5. Best practice
Create a function that converts UI state into AI-safe context.

```jsx
function buildAIContext({ customer, selectedTab, filters }) {
  return {
    page: "customer_detail",
    customer: {
      id: customer.id,
      name: customer.name,
      healthScore: customer.healthScore,
    },
    selectedTab,
    filters,
  };
}
```

Then:

```jsx
const pageContext = buildAIContext({ customer, selectedTab, filters });
```

This is better than passing raw state because you control:
- what the AI sees
- privacy
- token size
- consistency across pages

---

## 6. Backend side
Your server receives it like this:

```js
app.post("/api/chat", async (req, res) => {
  const { message, pageContext } = req.body;

  const prompt = `
User message: ${message}
Page context: ${JSON.stringify(pageContext)}
  `;

  // send to model
});
```

---

## Rule of thumb
Pass **derived context from state**, not the entire state itself.

A good shape is:

```js
{
  page: "invoice_detail",
  route: "/invoices/42",
  selectedTab: "payments",
  invoice: {
    id: "42",
    status: "overdue",
    total: 12000
  },
  filters: {
    showFailedOnly: true
  }
}
```

If you want, I can give you a **full working React + Express example** for a global AI chat widget.
