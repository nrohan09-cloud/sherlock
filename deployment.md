# Render Deployment Guide

This repository deploys to Render as a Docker-backed web service from the repo root.

The current deployment contract is:

- Dockerfile: `./Dockerfile`
- LangGraph config: `./langgraph.json`
- Graph id: `my_agent`
- Graph entrypoint: `./main.py:agent`
- Base image: `langchain/langgraph-api:3.11-wolfi`

Use this file as the canonical deployment reference for later developers.

## How This Service Is Structured

- Render builds the root `Dockerfile`.
- The Docker image copies the repo into `/deps/deep_analyst_agent`.
- The Docker image sets `LANGSERVE_GRAPHS='{"my_agent": "/deps/deep_analyst_agent/main.py:agent"}'`.
- The Docker image also sets `LANGGRAPH_STORE` to use OpenAI embeddings.
- The Docker entrypoint starts LangGraph on `127.0.0.1:8123` and exposes `proxy.py` on Render's public port.
- The public proxy verifies `Authorization: Bearer <Supabase access token>`, injects `context.user_id`, and scopes thread metadata by `user_id`.
- The root URL should respond with `{"ok": true}` once the service is healthy.

## Prerequisites

Before creating or updating the Render service, make sure:

- The repo is pushed to GitHub.
- `.env` is not committed.
- Real credential files are not committed.
- `.dockerignore` excludes local-only files such as `.venv`, `.env`, `.git`, and large local artifacts
- you have the required runtime secrets ready

## Render Service Settings

Create a `Web Service` in Render with these settings:

- Runtime: `Docker`
- Root Directory: leave empty
- Dockerfile Path: `./Dockerfile`
- Docker Build Context: `.`
- Start Command: leave empty
- Docker Command: leave empty
- Auto Deploy: recommended
- Branch: whichever branch you want Render to deploy

The service uses this repository's Docker `ENTRYPOINT`; do not add a Render start command unless you are intentionally replacing the proxy runtime model.

## Environment Variables

Render does not read your local `.env`. Add environment variables in the Render dashboard.

Required for startup:

- `OPENAI_API_KEY`
- `SUPABASE_AUTH_CONFIGS_JSON`

Query database configuration:

- Use `SQL_DATABASE_URL` for a single default database when the service should query one database.
- Use `DATABASE_URLS_JSON` for a server-side mapping of `database_id` to database URL when the caller chooses the database per run.
- Each `DATABASE_URLS_JSON` key should have a matching `SUPABASE_AUTH_CONFIGS_JSON` key when RLS is enforced with Supabase user tokens.

Recommended explicit production settings:

- `DEFAULT_LLM_PROVIDER`
- `DEFAULT_LLM_MODEL`
- `SECRET_KEY`

Optional but commonly useful:

- `LLM_TEMPERATURE`
- `RECURSION_LIMIT`
- `DATABASE_TOOL_CACHE_SIZE`
- `DEBUG`
- `LANGSMITH_TRACING`
- `LANGSMITH_API_KEY`
- `LANGSMITH_ENDPOINT`
- `LANGSMITH_PROJECT`
- `ANTHROPIC_API_KEY`

Currently not required by the active deployment path:

- `POSTGRES_URI`

`POSTGRES_URI` exists in the app settings, but the custom store/checkpointer initialization is currently not active in `main.py`, so the deployed path does not require it.

## Database URL Rules

The project canonicalizes SQLAlchemy Postgres URLs to the `psycopg` v3 driver.

Accepted input forms:

- `postgresql://...`
- `postgresql+psycopg://...`
- `postgresql+psycopg2://...`

The settings layer normalizes these to:

```text
postgresql+psycopg://...
```

Prefer storing the canonical `postgresql+psycopg://...` form in Render going forward.

## Single-Database Deployment

If the service should always query one database, set:

```bash
SQL_DATABASE_URL=postgresql+psycopg://user:password@host:5432/dbname
```

In this mode the agent uses that database as the default query target.

## Multi-Database Deployment

If the host app chooses the database per request, set:

```bash
DATABASE_URLS_JSON='{"rms_main":"postgresql+psycopg://user:password@host:5432/dbname"}'
```

Then the caller should pass a logical `database_id` in runtime context, not a raw database URL.

Example:

```json
{
  "database_id": "rms_main"
}
```

This keeps real database URLs server-side and out of client-visible payloads.

## Supabase Auth for RLS

If RMS sends Supabase user session tokens to the agent, configure the backend so it can verify those tokens server-side for the same `database_id` selected from `DATABASE_URLS_JSON`.

Use one canonical JSON map:

```bash
SUPABASE_AUTH_CONFIGS_JSON='{
  "rms_dev": {
    "supabase_url": "https://<dev-project-ref>.supabase.co",
    "supabase_anon_key": "<dev-anon-key>"
  },
  "rms_prod": {
    "supabase_url": "https://<prod-project-ref>.supabase.co",
    "supabase_anon_key": "<prod-anon-key>"
  }
}'
```

Each key must match a `database_id` from `DATABASE_URLS_JSON`. Add more entries to support more databases.

Supported per-database keys:

```json
{
  "supabase_url": "https://<project-ref>.supabase.co",
  "supabase_anon_key": "<anon-key>",
  "supabase_publishable_key": "<publishable-key>",
  "supabase_jwt_secret": "<legacy-jwt-secret>",
  "supabase_jwks_url": "https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json",
  "supabase_jwt_issuer": "https://<project-ref>.supabase.co/auth/v1",
  "supabase_jwt_audience": "authenticated"
}
```

The host app should send:

```http
Authorization: Bearer <supabase-user-access-token>
X-Database-Id: <database_id>
```

When a valid Supabase token is present, the backend derives the RLS and memory identity from the verified token `sub`, not from a client-supplied `user_id`.

## Why `OPENAI_API_KEY` Is Mandatory

The Dockerfile sets:

```dockerfile
ENV LANGGRAPH_STORE='{"index": {"embed": "openai:text-embedding-3-small", "dims": 1536, "fields": ["$"]}}'
```

That means the LangGraph store uses OpenAI embeddings at startup. Even if you change the chat model, the deployment still needs `OPENAI_API_KEY` unless you also change the store configuration in the Dockerfile.

## Deployment Steps

1. Confirm the repo is in a deployable state and all needed changes are committed.
2. Push the branch to GitHub.
3. Open the Render dashboard.
4. Create or update the Docker web service using the settings above.
5. Add or update the environment variables in Render.
6. Trigger a deploy or let auto-deploy pick up the new commit.
7. Watch the build logs until the image is built and the service enters runtime startup.
8. Confirm the deploy reaches `live`.

## What Success Looks Like

After a successful deploy:

- Render marks the deploy as `live`
- `https://<service>.onrender.com/` returns `{"ok":true}`
- `https://<service>.onrender.com/docs` loads
- the graph id remains `my_agent`

## Recommended Validation After Deploy

Run these checks:

1. Open the service root and confirm it returns a healthy response.
2. Open `/docs`.
3. Send one real request that exercises the SQL path.
4. If using multi-database mode, verify that a request with `database_id` resolves correctly.
5. Check the Render logs for startup warnings or repeated reconnect loops.

## Troubleshooting

### `No module named 'psycopg2'`

This happened previously when SQLAlchemy tried to use the wrong Postgres driver. The project now normalizes `SQL_DATABASE_URL` to `postgresql+psycopg://...`, but if you override connection handling elsewhere, keep the canonical driver form.

### `No open ports detected on 0.0.0.0`

Render can print this message transiently during startup before the LangGraph API finishes booting. If it persists and the deploy fails, the application likely died during startup. Check the logs immediately above the port warning for the real exception.

### Missing `OPENAI_API_KEY`

If the service stalls or fails during embedding initialization, verify `OPENAI_API_KEY` is present and valid. The store configuration requires it at startup.

### Query database not configured

If the agent cannot reach a query database, verify one of these is set correctly:

- `SQL_DATABASE_URL`
- `DATABASE_URLS_JSON`

If you use `DATABASE_URLS_JSON`, make sure the caller passes a valid `database_id`.

### Supabase / pooled Postgres issues

If startup or query execution fails with connection-pool or prepared-statement errors, inspect the exact Postgres endpoint you supplied. Pooler endpoints and direct database endpoints do not behave the same way under all drivers and pooling modes.

## Operational Notes

- The repo itself does not define an application-level Redis URI.
- Render and the LangGraph runtime may show Redis-related configuration in runtime logs, but that is not configured in this repo.
- Keep `Dockerfile` and `langgraph.json` aligned if you change the graph entrypoint or image behavior.

## Files To Review Before Changing Deployment Behavior

- `Dockerfile`
- `langgraph.json`
- `main.py`
- `settings.py`
- `.dockerignore`

## Maintenance Rule

If you change the deployment contract, update this file in the same PR so the repository keeps one canonical Render deployment guide.
