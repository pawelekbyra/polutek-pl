"use client";

// The way to set up TOTP without scanning: on a phone the QR code is on the same screen as the authenticator app.
import React, { useState } from "react";
import type { Tx } from "@/lib/i18n/ui";

export function TotpKey({ uri, tx }: { uri: string; tx: Tx }) {
  const [copied, setCopied] = useState(false);
  const secret = /[?&]secret=([^&]+)/.exec(uri)?.[1];

  async function copy() {
    try {
      await navigator.clipboard.writeText(secret ?? "");
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-1.5 text-[12px]">
      <a href={uri} className="block font-bold underline">{tx("Otwórz w aplikacji uwierzytelniającej", "Open in your authenticator app")}</a>
      {secret && (
        <>
          <p className="text-[var(--chan-muted)]">{tx("Albo przepisz ten klucz:", "Or type this key into the app:")}</p>
          <p className="break-all rounded-lg bg-[var(--chan-surface)] px-3 py-2 font-mono">{secret}</p>
          <button type="button" onClick={copy} className="font-bold underline">
            {copied ? tx("Skopiowano", "Copied") : tx("Kopiuj klucz", "Copy the key")}
          </button>
        </>
      )}
    </div>
  );
}
