"use client";

import { startTransition, useMemo } from "react";
import { useAgent } from "./agent-provider";
import { formatTimestamp } from "./utils";

const STATUS_LABELS = {
  idle: "Idle",
  busy: "Busy",
  interrupted: "Interrupted",
  error: "Error",
} as const;

export function AgentThreadList() {
  const { thread_id, set_thread_id, threads, threads_error, threads_loading } = useAgent();

  const orderedThreads = useMemo(() => {
    return [...threads].sort((left, right) => right.updated_at.localeCompare(left.updated_at));
  }, [threads]);

  return (
    <aside className="da-panel da-thread-list">
      <div className="da-panel__header">
        <div>
          <div className="da-panel__eyebrow">Threads</div>
          <h2 className="da-panel__title">Conversation history</h2>
        </div>
      </div>

      {threads_loading ? <div className="da-empty">Loading threads...</div> : null}
      {threads_error ? <div className="da-empty da-empty--error">{threads_error}</div> : null}

      {!threads_loading && !threads_error && orderedThreads.length === 0 ? (
        <div className="da-empty">No threads yet.</div>
      ) : null}

      <div className="da-thread-list__items">
        {orderedThreads.map((thread: (typeof orderedThreads)[number]) => (
          <button
            key={thread.id}
            type="button"
            className={`da-thread-card${thread.id === thread_id ? " is-active" : ""}`}
            onClick={() => {
              startTransition(() => {
                set_thread_id(thread.id);
              });
            }}
          >
            <div className="da-thread-card__row">
              <strong className="da-thread-card__title">{thread.title}</strong>
              <span className={`da-status da-status--${thread.status}`}>{STATUS_LABELS[thread.status]}</span>
            </div>
            {thread.description ? <p className="da-thread-card__description">{thread.description}</p> : null}
            <div className="da-thread-card__meta">{formatTimestamp(thread.updated_at)}</div>
          </button>
        ))}
      </div>
    </aside>
  );
}
