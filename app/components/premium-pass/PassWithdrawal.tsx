"use client";
// patron zone (docs/architecture/patron-zone.md, "Odstąpienie od umowy"): the 14-day withdrawal in "My account".
// A quiet link, one confirmation with the sums, then the acknowledgement. The server decides and computes everything.
import React, { useCallback, useEffect, useState } from "react";
import type { Tx } from "@/lib/i18n/ui";
import type { Locale } from "@/lib/i18n/routing";
import type { WithdrawalQuote } from "@/lib/modules/payments/application/withdraw-premium.use-case";
import { passDate, price } from "./pass-copy";

const URL = "/api/user/premium-pass/withdrawal";
const primary = "inline-flex min-h-11 w-full items-center justify-center rounded-[12px] bg-[var(--chan-ink)] px-4 text-[13px] font-bold text-white disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chan-blue)] focus-visible:ring-offset-2";
const secondary = "inline-flex min-h-11 w-full items-center justify-center rounded-[12px] border border-[var(--chan-line)] px-4 text-[13px] font-bold disabled:opacity-60";

export function PassWithdrawal({ tx, language, onWithdrawn }: { tx: Tx; language: Locale; onWithdrawn?: () => void }) {
  const [quote, setQuote] = useState<WithdrawalQuote | null>(null);
  const [step, setStep] = useState<"link" | "confirm" | "done">("link");
  const [done, setDone] = useState<{ refundMinor: number; currency: string; at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(URL, { cache: "no-store", credentials: "same-origin" });
      const data = res.ok ? ((await res.json()) as { quote?: WithdrawalQuote | null }) : null;
      setQuote(data?.quote ?? null);
    } catch {
      setQuote(null);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const confirm = async () => {
    if (!quote) return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(URL, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refundMinor: quote.refundMinor, language }),
      });
      const data = (await res.json().catch(() => null)) as { quote?: WithdrawalQuote; at?: string; code?: string } | null;
      if (res.ok && data?.quote && data.at) {
        setDone({ refundMinor: data.quote.refundMinor, currency: data.quote.currency, at: data.at });
        setStep("done");
        onWithdrawn?.();
      } else if (data?.code === "QUOTE_CHANGED" && data.quote) {
        setQuote(data.quote); // the new sum is shown before anything happens
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  if (step === "done" && done) {
    return (
      <div role="status" className="rounded-[12px] border border-[var(--chan-line)] p-3">
        <p className="font-bold">{tx("Przyjęliśmy Twoje odstąpienie", "We received your withdrawal")}</p>
        <p className="text-[13px] text-[var(--chan-muted)]">
          {passDate(language, done.at, true)}. {tx("Zwrot: {0}, w ciągu 14 dni.", "Refund: {0}, within 14 days.", price(language, done.refundMinor, done.currency))} {tx("Potwierdzenie wysłaliśmy na Twój e-mail.", "We sent a confirmation to your e-mail.")}
        </p>
      </div>
    );
  }
  if (!quote) return null;
  if (step === "link") {
    return (
      <button type="button" className="block min-h-11 text-[13px] text-[var(--chan-muted)] underline" onClick={() => setStep("confirm")}>
        {tx("Odstąp od umowy", "Withdraw from the contract")}
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-[12px] border border-[var(--chan-line)] p-3">
      <p className="font-bold">{tx("Odstąpić od umowy?", "Withdraw from the contract?")}</p>
      <dl className="space-y-1 text-[13px]">
        <div className="flex justify-between gap-3"><dt>{tx("Zapłacono", "Paid")}</dt><dd className="font-bold">{price(language, quote.paidMinor, quote.currency)}</dd></div>
        <div className="flex justify-between gap-3"><dt>{tx("Wykorzystane dni: {0}", "Days used: {0}", quote.usedDays)}</dt><dd className="font-bold">{price(language, quote.feeMinor, quote.currency)}</dd></div>
        <div className="flex justify-between gap-3"><dt>{tx("Wróci do Ciebie", "You get back")}</dt><dd className="font-bold">{price(language, quote.refundMinor, quote.currency)}</dd></div>
      </dl>
      <p className="text-[13px] text-[var(--chan-muted)]">{tx("Dostęp z tej płatności wyłączy się od razu. Pieniądze oddamy tą samą metodą w ciągu 14 dni. Powodu nie musisz podawać.", "The access from this payment ends at once. We return the money the same way within 14 days. No reason needed.")}</p>
      {failed && <p role="alert" className="text-[13px] font-bold text-red-700">{tx("Nie udało się. Spróbuj ponownie albo napisz na support@polutek.com.", "It did not work. Try again or write to support@polutek.com.")}</p>}
      <button type="button" className={primary} disabled={busy} onClick={confirm}>{tx("Potwierdzam odstąpienie", "Confirm withdrawal")}</button>
      <button type="button" className={secondary} disabled={busy} onClick={() => setStep("link")}>{tx("Zostaję", "Keep my access")}</button>
    </div>
  );
}
