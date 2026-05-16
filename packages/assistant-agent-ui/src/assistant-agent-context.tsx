"use client";

import { createContext, useContext } from "react";
import type { AssistantAgentContextValue } from "./types";

export const AssistantAgentContext =
  createContext<AssistantAgentContextValue | null>(null);

export function useAssistantAgent(): AssistantAgentContextValue {
  const context = useContext(AssistantAgentContext);

  if (!context) {
    throw new Error("useAssistantAgent must be used within an AssistantAgentProvider.");
  }

  return context;
}
