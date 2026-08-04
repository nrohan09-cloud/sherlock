"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const remarkPlugins = [remarkGfm];

export function AssistantMarkdownText({
  children,
  className,
}: {
  children: string;
  className: string;
}) {
  if (!children) {
    return null;
  }

  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={remarkPlugins}>{children}</ReactMarkdown>
    </div>
  );
}
