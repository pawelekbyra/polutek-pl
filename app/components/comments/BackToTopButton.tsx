"use client";

import React, { useRef } from "react";
import { createPortal } from "react-dom";
import { useFooterLift } from "./back-to-top-lift";

/** The round "back up" button, fixed in the bottom-right corner; it rides above the footer instead of covering it. */
export function BackToTopButton({
  visible,
  label,
  onClick,
}: {
  visible: boolean;
  label: string;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  useFooterLift(wrapperRef, visible);
  if (!visible) return null;
  // In the body, so "fixed" is the screen corner whatever transforms the comments column has.
  return createPortal(
    // The bottom offset follows the footer's top edge (useFooterLift), so the button never covers footer text.
    <div
      ref={wrapperRef}
      style={{ bottom: "max(var(--btt-base), calc(var(--footer-lift, 0px) + 16px))" }}
      className="fixed right-4 z-50 [--btt-base:max(16px,env(safe-area-inset-bottom))] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-200 sm:right-6 sm:[--btt-base:24px]"
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="group flex h-12 w-12 items-center justify-center rounded-full bg-[var(--chan-blue)] text-white shadow-[0_10px_30px_var(--cm-blue-35)] ring-1 ring-white/20 transition hover:-translate-y-0.5 hover:bg-[var(--cm-blue-86-black)] hover:shadow-[0_14px_36px_var(--cm-blue-42)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chan-blue)] focus-visible:ring-offset-2 active:translate-y-0 active:scale-95 motion-reduce:transition-none"
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="-translate-y-px transition-transform group-hover:-translate-y-1"
        >
          <path d="M6 14l6-6 6 6" />
        </svg>
      </button>
    </div>,
    document.body,
  );
}
