import { useEffect, useState } from "react";
import {
  AgentProvider,
  AgentWidget,
  type AgentRendererProps,
} from "@nrohan09/agent-ui";

type ExampleConfig = {
  deployment_url: string;
  assistant_id: string;
  database_id: string;
  api_key: string;
  bearer_token: string;
  auth_scheme: string;
};

const STORAGE_KEY = "agent-ui-vite-example-config";

const defaultConfig: ExampleConfig = {
  deployment_url: "https://deep-analyst-agent.onrender.com",
  assistant_id: "my_agent",
  database_id: "rms_dev",
  api_key: "",
  bearer_token: "",
  auth_scheme: "langsmith",
};

function loadConfig(): ExampleConfig {
  if (typeof window === "undefined") {
    return defaultConfig;
  }

  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (!stored) {
    return defaultConfig;
  }

  try {
    return { ...defaultConfig, ...(JSON.parse(stored) as Partial<ExampleConfig>) };
  } catch {
    return defaultConfig;
  }
}

function ChartPreviewRenderer({ block }: AgentRendererProps) {
  const title = typeof block.title === "string" ? block.title : "Chart preview";
  const chartType =
    typeof block.chart_type === "string" ? block.chart_type.toUpperCase() : "CHART";
  const summary =
    typeof block.summary === "string"
      ? block.summary
      : "This is where a host app can mount a chart renderer later.";

  return (
    <section className="host-chart-card">
      <div className="host-chart-card__badge">{chartType}</div>
      <strong>{title}</strong>
      <p>{summary}</p>
    </section>
  );
}

export default function App() {
  const [config, setConfig] = useState<ExampleConfig>(defaultConfig);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setConfig(loadConfig());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) {
      return;
    }

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  }, [config, hydrated]);

  const canConnect = Boolean(config.deployment_url.trim() && config.assistant_id.trim());

  return (
    <main className="host-app-shell">
      <section className="host-app-shell__hero">
        <div>
          <p className="host-app-shell__eyebrow">Example consumer</p>
          <h1>Agent UI embedded in a regular React app</h1>
          <p className="host-app-shell__copy">
            This app owns its own connection state and passes it into the package.
            That is the contract we want other consuming apps to follow.
          </p>
        </div>
      </section>

      <section className="host-settings-panel">
        <div className="host-settings-panel__header">
          <div>
            <p className="host-app-shell__eyebrow">Host-owned config</p>
            <h2>Connection settings</h2>
          </div>
          <button
            type="button"
            className="host-button host-button--ghost"
            onClick={() => setConfig(defaultConfig)}
          >
            Reset
          </button>
        </div>

        <div className="host-settings-grid">
          <label className="host-field">
            <span>Deployment URL</span>
            <input
              value={config.deployment_url}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  deployment_url: event.target.value,
                }))
              }
              placeholder="http://127.0.0.1:2024"
            />
          </label>

          <label className="host-field">
            <span>Assistant ID</span>
            <input
              value={config.assistant_id}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  assistant_id: event.target.value,
                }))
              }
              placeholder="my_agent"
            />
          </label>

          <label className="host-field">
            <span>Database ID</span>
            <input
              value={config.database_id}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  database_id: event.target.value,
                }))
              }
              placeholder="rms_dev"
            />
          </label>

          <label className="host-field">
            <span>API key</span>
            <input
              value={config.api_key}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  api_key: event.target.value,
                }))
              }
              placeholder="lsv2_pt_..."
            />
          </label>

          <label className="host-field">
            <span>Bearer token</span>
            <input
              value={config.bearer_token}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  bearer_token: event.target.value,
                }))
              }
              placeholder="eyJ..."
            />
          </label>

          <label className="host-field">
            <span>Auth scheme header</span>
            <input
              value={config.auth_scheme}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  auth_scheme: event.target.value,
                }))
              }
              placeholder="langsmith"
            />
          </label>
        </div>
      </section>

      <section className="host-embed-panel">
        {canConnect ? (
          <AgentProvider
            deployment_url={config.deployment_url}
            assistant_id={config.assistant_id}
            run_context={
              config.database_id.trim()
                ? { database_id: config.database_id.trim() }
                : undefined
            }
            headers={
              config.auth_scheme
                ? { "x-auth-scheme": config.auth_scheme }
                : undefined
            }
            resolve_headers={
              config.api_key.trim() || config.bearer_token.trim()
                ? async () => {
                    const nextHeaders: Record<string, string> = {};
                    if (config.api_key.trim()) {
                      nextHeaders["X-Api-Key"] = config.api_key.trim();
                    }
                    if (config.bearer_token.trim()) {
                      nextHeaders.Authorization = `Bearer ${config.bearer_token.trim()}`;
                    }
                    return nextHeaders;
                  }
                : undefined
            }
            renderers={{
              chart: ChartPreviewRenderer,
            }}
          >
            <AgentWidget />
          </AgentProvider>
        ) : (
          <div className="host-empty-state">
            Enter a deployment URL and assistant ID to mount the widget.
          </div>
        )}
      </section>
    </main>
  );
}
