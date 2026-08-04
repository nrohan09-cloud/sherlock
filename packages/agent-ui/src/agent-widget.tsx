"use client";

import { useEffect } from "react";
import { useAgent } from "./agent-provider";
import { AgentChatPanel } from "./agent-chat-panel";
import { AgentFilesPanel } from "./agent-files-panel";
import { AgentThreadList } from "./agent-thread-list";

export interface AgentWidgetProps {
  show_threads?: boolean;
  show_files?: boolean;
  show_tool_display_mode_toggle?: boolean;
}

export function AgentToolDisplayModeToggle() {
  const { allow_tool_display_mode_toggle, set_tool_display_mode, tool_display_mode } = useAgent();

  if (!allow_tool_display_mode_toggle) {
    return null;
  }

  return (
    <div className="da-segmented-control" role="group" aria-label="Tool display mode">
      <button
        type="button"
        className={tool_display_mode === "hidden" ? "is-active" : ""}
        aria-pressed={tool_display_mode === "hidden"}
        onClick={() => set_tool_display_mode("hidden")}
      >
        Hidden
      </button>
      <button
        type="button"
        className={tool_display_mode === "summary" ? "is-active" : ""}
        aria-pressed={tool_display_mode === "summary"}
        onClick={() => set_tool_display_mode("summary")}
      >
        Summary
      </button>
      <button
        type="button"
        className={tool_display_mode === "raw" ? "is-active" : ""}
        aria-pressed={tool_display_mode === "raw"}
        onClick={() => set_tool_display_mode("raw")}
      >
        Raw
      </button>
    </div>
  );
}

export function AgentWidget({
  show_threads = true,
  show_files = true,
  show_tool_display_mode_toggle = true,
}: AgentWidgetProps) {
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
          {show_tool_display_mode_toggle ? <AgentToolDisplayModeToggle /> : null}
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
