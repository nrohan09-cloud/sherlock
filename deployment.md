# Render Deployment Steps For `deep_analyst_agent`

This project already has a root-level `Dockerfile` and `langgraph.json`, so Render can deploy it as a Docker web service from the repository root.

## Current repo shape

- `Dockerfile` is at the repo root.
- `langgraph.json` is at the repo root.
- The served assistant ID is `my_agent`.
- The Docker image starts from `langchain/langgraph-api:3.11`.
- The Dockerfile currently uses `ADD . /deps/deep_analyst_agent`, so the full repo becomes part of the Docker build context.

## Important blockers before deploying

Do these before pushing the repo to GitHub. The current code is not Render-safe as-is.

1. Fix the hardcoded local filesystem path in [main.py](/Users/rohan/Desktop/projects/deep_analyst_agent/main.py:172).

Current code:

```python
base_dir = "/Users/rohan/Desktop/projects/deep_analyst_agent/knowledge_base"
```

This path only exists on your laptop. It will not exist inside the Render container.

Change it to something container-safe, for example:

```python
base_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "knowledge_base")
```

2. Fix the hardcoded database URI in [main.py](/Users/rohan/Desktop/projects/deep_analyst_agent/main.py:176).

Current code:

```python
db = SQLDatabase.from_uri(
    "postgresql+psycopg://...",
    sample_rows_in_table_info=3
)
```

This should come from an environment variable, not from source code.

A better version is:

```python
if not settings.sql_database_url:
    raise ValueError("Set SQL_DATABASE_URL before starting the agent.")

db = SQLDatabase.from_uri(
    settings.sql_database_url,
    sample_rows_in_table_info=3,
)
```

3. Remove or rotate any real credential files before pushing.

The repo currently contains `BigQuery Test.json`. If that file contains a real service-account key, do not push it to GitHub. Remove it from the repo or replace it with a sanitized placeholder.

4. Add a `.dockerignore`.

This is strongly recommended because the Dockerfile currently uses:

```dockerfile
ADD . /deps/deep_analyst_agent
```

Without a `.dockerignore`, the full tracked repo is copied into the image build context. At minimum, exclude:

```text
.venv
.env
.langgraph_api
__pycache__
*.pyc
*.egg-info
.git
.vscode
node_modules
```

## Step-by-step deployment flow

1. Make the two code fixes above in `main.py`.
2. Add a `.dockerignore`.
3. Make sure `.env` stays local only and is not committed.
4. Commit the repo to git.
5. Push the repo to GitHub.
6. Open Render.
7. Create a new `Web Service`.
8. Connect the GitHub repo.
9. Select the branch you want Render to deploy.
10. Set the runtime to `Docker`.
11. Leave `Root Directory` empty because this project’s `Dockerfile` is already at the repo root.
12. Set `Dockerfile Path` to `./Dockerfile`.
13. Set `Docker Build Context` to `.`.
14. Leave `Start Command` empty.
15. Leave `Docker Command` empty.
16. Choose the region closest to your users. `Singapore` is a reasonable match if you want parity with your other project.
17. Turn on auto-deploy if you want pushes to redeploy automatically.
18. Add the required environment variables in Render.
19. Create the service and wait for the first deploy to finish.

## Environment variables to add in Render

Render will not use your local `.env` file. Add these in the Render dashboard manually.

Required:

- `OPENAI_API_KEY`
- `DEFAULT_LLM_PROVIDER`
- `DEFAULT_LLM_MODEL`
- `SECRET_KEY`

Usually needed:

- `SQL_DATABASE_URL`
- `DATABASE_URLS_JSON`
- `LLM_TEMPERATURE`
- `RECURSION_LIMIT`
- `DEBUG`
- `API_HOST`
- `API_PORT`

Optional:

- `ANTHROPIC_API_KEY`
- `POSTGRES_URI`
- `LANGSMITH_TRACING`
- `LANGSMITH_ENDPOINT`
- `LANGSMITH_API_KEY`
- `LANGSMITH_PROJECT`

## Host-selected query databases

The agent can now choose the query database per run from a host-provided `database_id`.

Use `DATABASE_URLS_JSON` on the agent deployment to map logical IDs to real database URLs:

```bash
DATABASE_URLS_JSON='{"rms_main":"postgresql://user:password@host:5432/db"}'
```

The host app should pass only the logical ID:

```ts
run_context={{
  database_id: "rms_main",
}}
```

The agent backend resolves `database_id` to the real `sql_database_url` server-side and lazily initializes SQL tools only for databases that are actually used. `SQL_DATABASE_URL` remains supported as the default fallback database when no `database_id` is provided.

Do not send `config.configurable.database_id` together with `context`. Current LangGraph APIs reject requests that include both `configurable` and `context`. The React package temporarily migrates `run_config.configurable` values into `context` before submitting, but new consumers should use `run_context`.

## Why `OPENAI_API_KEY` is required even if you change the chat model

The Dockerfile sets this store configuration:

```dockerfile
ENV LANGGRAPH_STORE='{"index": {"embed": "openai:text-embedding-3-small", "dims": 1536, "fields": ["$"]}}'
```

That means OpenAI embeddings are used for the LangGraph store. So `OPENAI_API_KEY` is required unless you also change that Dockerfile store configuration.

## Exact Render settings for this repo

Use these values:

- Service type: `Web Service`
- Runtime: `Docker`
- Root Directory: empty
- Dockerfile Path: `./Dockerfile`
- Docker Build Context: `.`
- Docker Command: empty
- Branch: whichever branch you push
- Auto Deploy: your choice

## How Render will read this project

Because the Dockerfile is at the repo root, Render will effectively do the equivalent of:

```bash
git clone <your-repo>
cd <repo-root>
docker build -f ./Dockerfile .
```

Inside the built container, the LangGraph graph that gets served is:

```json
{
  "my_agent": "./main.py:agent"
}
```

and the Dockerfile maps that to:

```dockerfile
ENV LANGSERVE_GRAPHS='{"my_agent": "/deps/deep_analyst_agent/main.py:agent"}'
```

## Post-deploy checks

After the service is live:

1. Open the Render URL in the browser.
2. Open `/docs` on that same base URL and confirm the LangGraph API is up.
3. Confirm the assistant ID is `my_agent` when connecting any frontend or client.
4. Test one real request that touches the SQL toolkit.
5. Check Render logs for missing env vars or path errors.

## Likely failure modes on the first deploy

- `knowledge_base` path failure because of the current absolute path in `main.py`
- database connection failure because the SQL URI is currently hardcoded instead of injected
- missing `OPENAI_API_KEY`
- pushing credential files by accident because `BigQuery Test.json` is currently in the repo
- bloated Docker context because there is no `.dockerignore`

## Recommended order

1. Fix `main.py`.
2. Add `.dockerignore`.
3. Remove or sanitize credential files.
4. Push to GitHub.
5. Create the Render web service.
6. Add env vars.
7. Deploy.
