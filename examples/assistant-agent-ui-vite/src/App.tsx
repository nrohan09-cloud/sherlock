import { useEffect, useMemo, useState } from "react";
import { createClient, type Session } from "@supabase/supabase-js";
import {
  AssistantAgentProvider,
  AssistantAgentThread,
  AssistantAgentWidget,
  useAssistantAgentPageContext,
} from "@nrohan09/assistant-agent-ui";

type ExampleConfig = {
  deployment_url: string;
  assistant_id: string;
  database_id: string;
  supabase_url: string;
  supabase_anon_key: string;
  api_key: string;
  bearer_token: string;
  auth_scheme: string;
};

type AuthForm = {
  email: string;
  password: string;
};

type DemoOrder = {
  id: string;
  table: string;
  status: string;
  total: number;
};

type WidgetMode = "primitives" | "lightweight";

const STORAGE_KEY = "assistant-agent-ui-vite-example-config";

const defaultConfig: ExampleConfig = {
  deployment_url: "https://deep-analyst-agent.onrender.com",
  assistant_id: "my_agent",
  database_id: "rms_dev",
  supabase_url: import.meta.env.VITE_SUPABASE_URL ?? "",
  supabase_anon_key: import.meta.env.VITE_SUPABASE_ANON_KEY ?? "",
  api_key: "",
  bearer_token: "",
  auth_scheme: "langsmith",
};

const defaultAuthForm: AuthForm = {
  email: "",
  password: "",
};

const demoOrders: DemoOrder[] = [
  { id: "order_101", table: "A4", status: "preparing", total: 840 },
  { id: "order_102", table: "B1", status: "ready", total: 1240 },
  { id: "order_103", table: "C2", status: "served", total: 620 },
];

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

function createSupabaseAuthClient(config: ExampleConfig) {
  const supabaseUrl = config.supabase_url.trim();
  const supabaseAnonKey = config.supabase_anon_key.trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: true,
    },
  });
}

function getSessionLabel(session: Session | null): string {
  if (!session) {
    return "Not signed in";
  }

  return session.user.email ?? session.user.id;
}

function DemoOrdersDisplay({ selectedOrderId }: { selectedOrderId: string }) {
  return (
    <div className="host-orders" data-ai-context="demo-orders">
      {demoOrders.map((order) => (
        <div
          key={order.id}
          className={
            order.id === selectedOrderId
              ? "host-order host-order--selected"
              : "host-order"
          }
        >
          <span>{order.table}</span>
          <strong>{order.status}</strong>
          <em>Rs {order.total}</em>
        </div>
      ))}
    </div>
  );
}

function DemoOrdersContext({
  selectedOrderId,
  billingType,
}: {
  selectedOrderId: string;
  billingType: string;
}) {
  useAssistantAgentPageContext("table_orders", () => ({
    page_type: "demo_orders",
    selected_billing_type: billingType,
    selected_order_id: selectedOrderId,
    visible_orders: demoOrders,
  }));

  return null;
}

export default function App() {
  const [config, setConfig] = useState<ExampleConfig>(defaultConfig);
  const [authForm, setAuthForm] = useState<AuthForm>(defaultAuthForm);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState(demoOrders[0]!.id);
  const [billingType, setBillingType] = useState("dine_in");
  const [widgetMode, setWidgetMode] = useState<WidgetMode>("primitives");

  const supabase = useMemo(
    () => createSupabaseAuthClient(config),
    [config.supabase_anon_key, config.supabase_url],
  );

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

  useEffect(() => {
    setAuthError(null);
    setSession(null);

    if (!supabase) {
      return;
    }

    let isMounted = true;
    setAuthLoading(true);

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!isMounted) {
          return;
        }
        if (error) {
          setAuthError(error.message);
        }
        setSession(data.session ?? null);
      })
      .finally(() => {
        if (isMounted) {
          setAuthLoading(false);
        }
      });

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthError(null);
    });

    return () => {
      isMounted = false;
      data.subscription.unsubscribe();
    };
  }, [supabase]);

  const handleSignIn = async () => {
    if (!supabase) {
      setAuthError("Set Supabase URL and anon key first.");
      return;
    }

    setAuthLoading(true);
    setAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({
      email: authForm.email.trim(),
      password: authForm.password,
    });
    if (error) {
      setAuthError(error.message);
    } else {
      setAuthForm((current) => ({ ...current, password: "" }));
    }
    setAuthLoading(false);
  };

  const handleSignUp = async () => {
    if (!supabase) {
      setAuthError("Set Supabase URL and anon key first.");
      return;
    }

    setAuthLoading(true);
    setAuthError(null);
    const { error } = await supabase.auth.signUp({
      email: authForm.email.trim(),
      password: authForm.password,
    });
    if (error) {
      setAuthError(error.message);
    } else {
      setAuthForm((current) => ({ ...current, password: "" }));
    }
    setAuthLoading(false);
  };

  const handleSignOut = async () => {
    if (!supabase) {
      return;
    }

    setAuthLoading(true);
    setAuthError(null);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setAuthError(error.message);
    }
    setAuthLoading(false);
  };

  const sessionAccessToken = session?.access_token;
  const manualBearerToken = config.bearer_token.trim();
  const agentBearerToken = sessionAccessToken ?? manualBearerToken;
  const databaseId = config.database_id.trim();
  const canConnect = Boolean(config.deployment_url.trim() && config.assistant_id.trim());
  const runContext = useMemo(
    () => (databaseId ? { database_id: databaseId } : undefined),
    [databaseId],
  );

  return (
    <main className="host-app-shell">
      <section className="host-app-shell__hero">
        <div>
          <p className="host-app-shell__eyebrow">assistant-ui SDK example</p>
          <h1>LangGraph agent with page context and generated UI</h1>
          <p className="host-app-shell__copy">
            The host app owns deployment, auth, database selection, page context,
            and custom renderers. The package owns the assistant-ui runtime bridge.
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

          <label className="host-field host-field--wide">
            <span>Supabase URL</span>
            <input
              value={config.supabase_url}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  supabase_url: event.target.value,
                }))
              }
              placeholder="https://project.supabase.co"
            />
          </label>

          <label className="host-field host-field--wide">
            <span>Supabase anon key</span>
            <input
              value={config.supabase_anon_key}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  supabase_anon_key: event.target.value,
                }))
              }
              placeholder="eyJ..."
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
            <span>Manual bearer token</span>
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

        <div className="host-auth-panel">
          <div className="host-auth-panel__header">
            <div>
              <p className="host-app-shell__eyebrow">Supabase auth</p>
              <h3>RLS session</h3>
            </div>
            <div className={session ? "host-auth-status is-signed-in" : "host-auth-status"}>
              {getSessionLabel(session)}
            </div>
          </div>

          <form
            className="host-auth-form"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSignIn();
            }}
          >
            <label className="host-field">
              <span>Email</span>
              <input
                type="email"
                autoComplete="email"
                value={authForm.email}
                onChange={(event) =>
                  setAuthForm((current) => ({
                    ...current,
                    email: event.target.value,
                  }))
                }
                placeholder="user@example.com"
              />
            </label>

            <label className="host-field">
              <span>Password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={authForm.password}
                onChange={(event) =>
                  setAuthForm((current) => ({
                    ...current,
                    password: event.target.value,
                  }))
                }
                placeholder="********"
              />
            </label>

            <div className="host-auth-form__actions">
              <button
                type="submit"
                className="host-button"
                disabled={authLoading || !authForm.email.trim() || !authForm.password}
              >
                {authLoading ? "Working..." : "Sign in"}
              </button>
              <button
                type="button"
                className="host-button host-button--ghost"
                disabled={authLoading || !authForm.email.trim() || !authForm.password}
                onClick={() => void handleSignUp()}
              >
                Sign up
              </button>
              <button
                type="button"
                className="host-button host-button--ghost"
                disabled={authLoading || !session}
                onClick={() => void handleSignOut()}
              >
                Sign out
              </button>
            </div>
          </form>

          {authError ? <div className="host-auth-error">{authError}</div> : null}
        </div>
      </section>

      <section className="host-demo-context">
        <div>
          <p className="host-app-shell__eyebrow">Registered page context</p>
          <h2>Demo orders</h2>
        </div>
        <div className="host-demo-controls">
          <select value={billingType} onChange={(event) => setBillingType(event.target.value)}>
            <option value="dine_in">Dine in</option>
            <option value="takeaway">Takeaway</option>
            <option value="delivery">Delivery</option>
          </select>
          <select
            value={selectedOrderId}
            onChange={(event) => setSelectedOrderId(event.target.value)}
          >
            {demoOrders.map((order) => (
              <option key={order.id} value={order.id}>
                {order.table} · {order.id}
              </option>
            ))}
          </select>
        </div>
        <DemoOrdersDisplay selectedOrderId={selectedOrderId} />
      </section>

      <section className="host-embed-panel">
        <div className="host-widget-mode">
          <div>
            <p className="host-app-shell__eyebrow">Widget variant</p>
            <h2>{widgetMode === "primitives" ? "assistant-ui primitives" : "lightweight widget"}</h2>
          </div>
          <div className="host-segmented-control" role="group" aria-label="Widget variant">
            <button
              type="button"
              className={widgetMode === "primitives" ? "is-active" : ""}
              onClick={() => setWidgetMode("primitives")}
            >
              Primitives
            </button>
            <button
              type="button"
              className={widgetMode === "lightweight" ? "is-active" : ""}
              onClick={() => setWidgetMode("lightweight")}
            >
              Lightweight
            </button>
          </div>
        </div>
        {canConnect ? (
          <AssistantAgentProvider
            deployment_url={config.deployment_url}
            assistant_id={config.assistant_id}
            run_context={runContext}
            auto_page_context
            dom_context={{
              selectors: ["[data-ai-context]"],
              max_text_chars: 1200,
            }}
            resolve_page_context={() => ({
              app_name: "assistant-agent-ui-vite",
              route: window.location.pathname,
              selected_order_id: selectedOrderId,
            })}
            headers={
              {
                ...(config.auth_scheme ? { "x-auth-scheme": config.auth_scheme } : {}),
                ...(databaseId ? { "x-database-id": databaseId } : {}),
              }
            }
            resolve_headers={
              config.api_key.trim() || agentBearerToken
                ? async () => {
                    const nextHeaders: Record<string, string> = {};
                    if (config.api_key.trim()) {
                      nextHeaders["X-Api-Key"] = config.api_key.trim();
                    }
                    if (agentBearerToken) {
                      nextHeaders.Authorization = `Bearer ${agentBearerToken}`;
                    }
                    return nextHeaders;
                  }
                : undefined
            }
          >
            <DemoOrdersContext selectedOrderId={selectedOrderId} billingType={billingType} />
            {widgetMode === "primitives" ? (
              <AssistantAgentThread title="Analyst assistant" show_context_preview />
            ) : (
              <AssistantAgentWidget title="Analyst assistant" show_context_preview />
            )}
          </AssistantAgentProvider>
        ) : (
          <div className="host-empty-state">
            Enter a deployment URL and assistant ID to mount the widget.
          </div>
        )}
      </section>
    </main>
  );
}
