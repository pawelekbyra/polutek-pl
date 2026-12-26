"use client";

import React, { useState } from "react";
import type { Tx } from "@/lib/i18n/ui";
import { isInAppBrowser } from "./in-app-browser";

/** Shown above the sign-in buttons only inside another app's browser, where Google sign-in ends on Google's error page. */
export function InAppBrowserNotice({ tx }: { tx: Tx }) {
  // The sign-in window exists only after a click, so the first render is already in the browser.
  const [inApp] = useState(() => typeof navigator !== "undefined" && isInAppBrowser(navigator.userAgent));
  const [copied, setCopied] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  if (!inApp) return null;

  async function copyLink() {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Some of these browsers block the clipboard: show the address to copy by hand.
      setAddress(url);
    }
  }

  return (
    <div data-testid="in-app-browser-notice" className="rounded-lg bg-[var(--chan-blue-soft)] px-3 py-2.5 text-[13px] text-[var(--chan-ink)]">
      <p className="font-bold">{tx("Otwórz stronę w Safari lub Chrome", "Open this page in Safari or Chrome")}</p>
      <p className="mt-1">{tx("W przeglądarce tej aplikacji logowanie przez Google może nie działać. Skopiuj link i otwórz go w zwykłej przeglądarce albo użyj adresu e-mail.", "Google sign-in may not work in this app's browser. Copy the link and open it in a regular browser, or use your email address.")}</p>
      <button type="button" onClick={copyLink} className="mt-1 min-h-[44px] font-bold text-[var(--chan-blue)] underline">
        <span aria-live="polite">{copied ? tx("Skopiowano!", "Copied!") : tx("Kopiuj link", "Copy link")}</span>
      </button>
      {address && <p className="select-all break-all">{address}</p>}
    </div>
  );
}
