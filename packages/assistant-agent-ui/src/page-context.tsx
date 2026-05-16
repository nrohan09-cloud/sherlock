"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react";
import type { DependencyList, MutableRefObject } from "react";
import type {
  AssistantAgentDomContextOptions,
  AssistantAgentPageContext,
  AssistantAgentRequestInput,
} from "./types";

export type AssistantAgentPageContextResolver = () =>
  | AssistantAgentPageContext
  | Promise<AssistantAgentPageContext>;

export interface AssistantAgentPageContextRegistry {
  register_page_context: (
    key: string,
    resolver: AssistantAgentPageContextResolver,
  ) => () => void;
}

export const AssistantAgentPageContextRegistryContext =
  createContext<AssistantAgentPageContextRegistry | null>(null);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function truncate(value: string, maxChars: number): string {
  return value.length > maxChars ? `${value.slice(0, maxChars)}...` : value;
}

function getSelectedText(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  const selected = window.getSelection()?.toString().trim();
  return selected || null;
}

export function getBrowserPageContext(): AssistantAgentPageContext {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {};
  }

  return {
    browser: {
      url: window.location.href,
      path: window.location.pathname,
      title: document.title,
      selected_text: getSelectedText(),
      locale: window.navigator.language,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
    },
  };
}

function isVisibleElement(element: Element): boolean {
  if (!(element instanceof HTMLElement)) {
    return false;
  }

  const style = window.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") {
    return false;
  }

  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function getDomPageContext(
  options: AssistantAgentDomContextOptions | undefined,
): AssistantAgentPageContext {
  if (!options) {
    return {};
  }

  if (typeof window === "undefined" || typeof document === "undefined") {
    return {};
  }

  const selectors = options.selectors?.length
    ? options.selectors
    : ["[data-ai-context]"];
  const maxChars = options.max_text_chars ?? 3000;
  const regions: Array<{
    selector: string;
    name?: string;
    text: string;
  }> = [];
  let remaining = maxChars;

  for (const selector of selectors) {
    if (remaining <= 0) {
      break;
    }

    for (const element of Array.from(document.querySelectorAll(selector))) {
      if (remaining <= 0) {
        break;
      }

      if (!isVisibleElement(element)) {
        continue;
      }

      const text = element.textContent?.replace(/\s+/g, " ").trim();
      if (!text) {
        continue;
      }

      const nextText = truncate(text, remaining);
      const name = element.getAttribute("data-ai-context") ?? undefined;
      regions.push({ selector, ...(name ? { name } : {}), text: nextText });
      remaining -= nextText.length;
    }
  }

  return regions.length > 0 ? { dom: { regions } } : {};
}

export async function resolveRegisteredPageContext(
  resolvers: ReadonlyMap<string, AssistantAgentPageContextResolver>,
): Promise<AssistantAgentPageContext> {
  const pageContext: AssistantAgentPageContext = {};

  for (const [key, resolver] of resolvers) {
    const value = await resolver();
    if (isPlainRecord(value)) {
      pageContext[key] = value;
    }
  }

  return pageContext;
}

export function createPageContextRegistry(
  resolversRef: MutableRefObject<
    Map<string, AssistantAgentPageContextResolver>
  >,
): AssistantAgentPageContextRegistry {
  return {
    register_page_context: (key, resolver) => {
      resolversRef.current.set(key, resolver);

      return () => {
        if (resolversRef.current.get(key) === resolver) {
          resolversRef.current.delete(key);
        }
      };
    },
  };
}

export function useAssistantAgentPageContext(
  key: string,
  resolver: AssistantAgentPageContextResolver,
  _deps?: DependencyList,
): void {
  const registry = useContext(AssistantAgentPageContextRegistryContext);
  const resolverRef = useRef(resolver);
  resolverRef.current = resolver;

  useEffect(() => {
    if (!registry) {
      throw new Error(
        "useAssistantAgentPageContext must be used within an AssistantAgentProvider.",
      );
    }

    return registry.register_page_context(key, () => resolverRef.current());
  }, [key, registry]);
}

export function usePageContextRegistryValue(
  resolversRef: MutableRefObject<
    Map<string, AssistantAgentPageContextResolver>
  >,
): AssistantAgentPageContextRegistry {
  return useMemo(
    () => createPageContextRegistry(resolversRef),
    [resolversRef],
  );
}

export function buildPageContextInput(
  input: AssistantAgentRequestInput,
): AssistantAgentRequestInput {
  return {
    deployment_url: input.deployment_url,
    assistant_id: input.assistant_id,
    thread_id: input.thread_id ?? null,
  };
}
