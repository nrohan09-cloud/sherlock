"use client";

import { useAgent } from "./agent-provider";

export function AgentFilesPanel() {
  const { files } = useAgent();
  const entries = Object.entries(files);

  return (
    <aside className="da-panel da-files-panel">
      <div className="da-panel__header">
        <div>
          <div className="da-panel__eyebrow">Files</div>
          <h2 className="da-panel__title">Agent workspace</h2>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="da-empty">No files available for this thread.</div>
      ) : (
        <div className="da-files-panel__items">
          {entries.map(([path, content]) => (
            <details key={path} className="da-file-card">
              <summary className="da-file-card__summary">{path}</summary>
              <pre className="da-file-card__content">{content}</pre>
            </details>
          ))}
        </div>
      )}
    </aside>
  );
}
