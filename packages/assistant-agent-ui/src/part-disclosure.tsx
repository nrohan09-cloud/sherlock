"use client";

import type { PropsWithChildren, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScrollLock } from "@assistant-ui/react";

export type AssistantDisclosureKind = "reasoning" | "tool";

type AssistantDisclosureStatus = {
  type: string;
};

const SCROLL_LOCK_DURATION_MS = 160;

export interface AssistantDisclosureProps extends PropsWithChildren {
  kind: AssistantDisclosureKind;
  title: string;
  subtitle?: ReactNode;
  active?: boolean;
  highlighted?: boolean;
  defaultOpen?: boolean;
  showIcon?: boolean;
  className?: string;
  contentClassName?: string;
}

export function isAssistantDisclosureStatusActive(
  status: AssistantDisclosureStatus | undefined,
): boolean {
  return status?.type === "running" || status?.type === "requires-action";
}

function DisclosureIcon({ kind }: { kind: AssistantDisclosureKind }) {
  if (kind === "tool") {
    return (
      <svg
        aria-hidden="true"
        className="aaui-part-disclosure__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.2-3.2a6 6 0 0 1-7.8 7.8L7 20l-3-3 6.1-6.1a6 6 0 0 1 7.8-7.8Z" />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className="aaui-part-disclosure__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3a6 6 0 0 0-4 10.5V17a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-3.5A6 6 0 0 0 12 3Z" />
      <path d="M9.5 21h5" />
      <path d="M10 14h4" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      aria-hidden="true"
      className="aaui-part-disclosure__chevron"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function AssistantDisclosure({
  kind,
  title,
  subtitle,
  active = false,
  highlighted = false,
  defaultOpen = false,
  showIcon = true,
  className,
  contentClassName,
  children,
}: AssistantDisclosureProps) {
  const autoOpen = active || highlighted || defaultOpen;
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const disclosureRef = useRef<HTMLElement>(null);
  const lockScroll = useScrollLock(disclosureRef, SCROLL_LOCK_DURATION_MS);

  useEffect(() => {
    if (active) {
      setManualOpen(null);
    }
  }, [active]);

  const open = manualOpen ?? autoOpen;
  const handleToggle = useCallback(() => {
    if (open) {
      lockScroll();
    }

    setManualOpen(!open);
  }, [lockScroll, open]);

  const rootClassName = useMemo(
    () =>
      [
        "aaui-part-disclosure",
        `aaui-part-disclosure--${kind}`,
        open ? "aaui-part-disclosure--open" : "aaui-part-disclosure--closed",
        active ? "aaui-part-disclosure--active" : "",
        showIcon ? "" : "aaui-part-disclosure--no-icon",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" "),
    [active, className, kind, open, showIcon],
  );

  return (
    <section
      ref={disclosureRef}
      className={rootClassName}
      data-kind={kind}
      data-state={open ? "open" : "closed"}
      data-active={active ? "true" : "false"}
    >
      <button
        type="button"
        className="aaui-part-disclosure__trigger"
        aria-expanded={open}
        onClick={handleToggle}
      >
        {showIcon ? <DisclosureIcon kind={kind} /> : null}
        <span className="aaui-part-disclosure__label">
          <span>{title}</span>
          {subtitle ? (
            <span className="aaui-part-disclosure__subtitle">{subtitle}</span>
          ) : null}
        </span>
        <ChevronIcon />
      </button>
      {open ? (
        <div
          className={[
            "aaui-part-disclosure__content",
            contentClassName ?? "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}
