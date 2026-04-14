"use client";

import { useEffect } from "react";
import { useAgent } from "./agent-provider";
import { AgentChatPanel } from "./agent-chat-panel";
import { AgentFilesPanel } from "./agent-files-panel";
import { AgentThreadList } from "./agent-thread-list";

export interface AgentWidgetProps {
  show_threads?: boolean;
  show_files?: boolean;
}

export function AgentWidget({ show_threads = true, show_files = true }: AgentWidgetProps) {
  const { is_loading, new_thread, refresh_threads, thread_id } = useAgent();

  useEffect(() => {
    if (!is_loading) {
      void refresh_threads();
    }
  }, [is_loading, refresh_threads]);

  return (
    <div className="da-root">
      <header className="da-shell__header">
        <div>
          <div className="da-shell__eyebrow">Plug-and-play agent UI</div>
          <h1 className="da-shell__title">Agent workspace</h1>
        </div>
        <div className="da-shell__actions">
          <button type="button" className="da-button da-button--secondary" onClick={() => void refresh_threads()}>
            Refresh
          </button>
          <button type="button" className="da-button" onClick={() => new_thread()} disabled={!thread_id && is_loading}>
            New thread
          </button>
        </div>
      </header>

      <div className="da-shell__body">
        {show_threads ? <AgentThreadList /> : null}
        <AgentChatPanel />
        {show_files ? <AgentFilesPanel /> : null}
      </div>
    </div>
  );
}
