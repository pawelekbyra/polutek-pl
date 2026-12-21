"use client";
// The tip gate ("Bramka napiwkowa"): a separate card under the playlist panel of the video page, rendered for a viewer with
// an active Premium pass. While the server does not accept tips (`tipsOff`, lib/payments/tips-availability.ts) a click only
// shows a calm note and starts nothing; the server enforces tips-on and Premium again on /api/checkout/create-intent.
// The click hands the typed amount to the existing tip checkout (SupportModal), whose first step asks for the consent to
// the Terms and Privacy Policy before anything is paid, so the card itself carries no legal text.
import React, { useState } from "react";
import { MAX_PAYMENT_BY_CURRENCY, MIN_PAYMENT_BY_CURRENCY, type SupportedCurrency } from "@/lib/constants";
import { TIP_CURRENCIES } from "../support/tip-flow-config";
import { useOptionalTx } from "@/lib/i18n/language-context";
import type { Locale } from "@/lib/i18n/routing";

export interface SidebarTipGateProps {
  language: Locale;
  /** Receives a locally valid amount; the server stays the authority on minimum, maximum and currency. */
  onStart: (amount: number, currency: SupportedCurrency) => void;
  /** Tips are switched off on the server: the click starts nothing and shows a note instead. */
  tipsOff?: boolean;
  className?: string;
}

const DEFAULT_AMOUNT = "10";

export function SidebarTipGate({ language, onStart, tipsOff = false, className }: SidebarTipGateProps) {
  const tx = useOptionalTx(language);
  const [amount, setAmount] = useState(DEFAULT_AMOUNT);
  const [currency, setCurrency] = useState<SupportedCurrency>("PLN");
  const [invalid, setInvalid] = useState(false);
  const [notice, setNotice] = useState(false);

  const submit = () => {
    if (tipsOff) {
      setNotice(true);
      return;
    }
    const value = Number(amount.replace(",", "."));
    if (!Number.isFinite(value) || value < MIN_PAYMENT_BY_CURRENCY[currency] || value > MAX_PAYMENT_BY_CURRENCY[currency]) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onStart(value, currency);
  };

  return (
    <section
      data-testid="sidebar-tip-gate"
      aria-label={tx("Bramka napiwkowa", "Tip Gateway")}
      className={`rounded-[22px] border border-[#dee3f0] bg-white p-4 shadow-[0_1px_2px_rgba(23,23,23,0.03),0_10px_24px_-18px_rgba(23,23,23,0.12)] ${className ?? ""}`}
    >
      <div className="mb-2.5 flex items-center gap-2">
        <span aria-hidden="true" className="inline-flex h-1.5 w-1.5 rounded-full bg-[#7c5ce6] shadow-[0_0_0_3px_rgba(124,92,230,0.2)]" />
        <h3 className="font-brand text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--chan-muted-2)]">
          {tx("Bramka napiwkowa", "Tip Gateway")}
        </h3>
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="relative flex h-[30px] min-w-0 flex-1 items-center rounded-[10px] border border-[var(--cm-line-80)] bg-white px-2.5 focus-within:border-[#7c5ce6]">
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              setInvalid(false);
            }}
            aria-label={tx("Kwota", "Amount")}
            aria-invalid={invalid}
            data-testid="sidebar-tip-amount"
            className="w-full min-w-0 bg-transparent font-mono text-[13px] font-bold tabular-nums text-[var(--chan-ink)] outline-none"
          />
          <span aria-hidden="true" className="ml-1 shrink-0 text-[11px] font-bold text-[var(--chan-muted)]">
            {currency} &darr;
          </span>
          <select
            aria-label={tx("Waluta", "Currency")}
            value={currency}
            onChange={(event) => {
              setCurrency(event.target.value as SupportedCurrency);
              setInvalid(false);
            }}
            className="absolute inset-y-0 right-0 w-14 cursor-pointer appearance-none opacity-0"
          >
            {TIP_CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          data-testid="sidebar-tip-submit"
          className="h-[30px] shrink-0 whitespace-nowrap rounded-[10px] bg-[#fbbf24] px-3 text-[12px] font-bold text-[#3c2300] transition-[filter] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {tx("Wyślij napiwek", "Send tip")}
        </button>
      </form>
      {notice && (
        <p role="status" data-testid="sidebar-tip-soon" className="mt-2 text-[11px] font-semibold text-[var(--chan-muted)]">
          {tx("Napiwki ruszą wraz ze startem sprzedaży.", "Tips will open when sales start.")}
        </p>
      )}
      {invalid && (
        <p role="alert" className="mt-2 text-[11px] font-semibold text-[var(--chan-amber-strong)]">
          {tx("Sprawdź kwotę napiwku.", "Check the tip amount.")}
        </p>
      )}
    </section>
  );
}
