# Agent UI Vite Example

This is a small consumer app for the reusable React package in [`packages/agent-ui`](/Users/rohan/Desktop/projects/deep_analyst_agent/packages/agent-ui).

It demonstrates:

- host-owned `deployment_url` and `assistant_id`
- Supabase email/password auth for RLS-backed agent runs
- passing `Authorization: Bearer <token>` from the active Supabase session
- passing static headers and a token resolver into `AgentProvider`
- rendering the drop-in `AgentWidget`
- registering a host-side custom renderer for future `chart` UI blocks

## Run

```bash
cd examples/agent-ui-vite
npm install
npm run dev
```

Optional Supabase defaults can be set before starting the app:

```bash
VITE_SUPABASE_URL=https://project.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
```

The example stores only connection settings in local storage. Supabase manages the auth session, and the app forwards `session.access_token` as `Authorization: Bearer <token>` so the proxy can verify the user and inject `context.user_id` for RLS.

The Vite config aliases `@deep-analyst-agent/agent-ui` to the local source package so you can exercise the consumer shape before publishing the package.

This example also needs `@langchain/core` installed because the LangGraph SDK uses it as an optional peer in places that are exercised by the React integration.
