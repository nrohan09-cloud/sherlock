# Agent UI Vite Example

This is a small consumer app for the reusable React package in [`packages/agent-ui`](/Users/rohan/Desktop/projects/deep_analyst_agent/packages/agent-ui).

It demonstrates:

- host-owned `deployment_url` and `assistant_id`
- passing `Authorization: Bearer <token>` when you want to test Supabase user auth propagation
- passing static headers and a token resolver into `AgentProvider`
- rendering the drop-in `AgentWidget`
- registering a host-side custom renderer for future `chart` UI blocks

## Run

```bash
cd examples/agent-ui-vite
npm install
npm run dev
```

The Vite config aliases `@deep-analyst-agent/agent-ui` to the local source package so you can exercise the consumer shape before publishing the package.

This example also needs `@langchain/core` installed because the LangGraph SDK uses it as an optional peer in places that are exercised by the React integration.
