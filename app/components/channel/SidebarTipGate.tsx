"use client";
// The compact tip gate ("Bramka napiwkowa"): the last section of the video page's playlist. It is only rendered for a viewer
// with an active Premium pass while the server accepts tips (ChannelHome decides, lib/payments/tips-availability.ts); the
// server enforces both again on /api/checkout/create-intent. The click hands the typed amount to the existing tip checkout
// (SupportModal), which starts the payment in one step. Consent is the legal line under the button, there is no checkbox.
import React, { useState } from "react";
import { MAX_PAYMENT_BY_CURRENCY, MIN_PAYMENT_BY_CURRENCY, type SupportedCurrency } from "@/lib/constants";
import { TIP_CURRENCIES } from "../support/tip-flow-config";
import { LegalLink } from "../legal/legal-sheet-context";
import { useOptionalTx } from "@/lib/i18n/language-context";
import { txRich } from "@/lib/i18n/rich";
import type { Locale } from "@/lib/i18n/routing";

export interface SidebarTipGateProps {
  language: Locale;
  /** Receives a locally valid amount; the server stays the authority on minimum, maximum and currency. */
  onStart: (amount: number, currency: SupportedCurrency) => void;
  /** The section heading, drawn by the playlist so it matches the other sections. */
  header: React.ReactNode;
}

const DEFAULT_AMOUNT = "10";

export function SidebarTipGate({ language, onStart, header }: SidebarTipGateProps) {
  const tx = useOptionalTx(language);
  const [amount, setAmount] = useState(DEFAULT_AMOUNT);
  const [currency, setCurrency] = useState<SupportedCurrency>("PLN");
  const [invalid, setInvalid] = useState(false);

  const submit = () => {
    const value = Number(amount.replace(",", "."));
    if (!Number.isFinite(value) || value < MIN_PAYMENT_BY_CURRENCY[currency] || value > MAX_PAYMENT_BY_CURRENCY[currency]) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onStart(value, currency);
  };

  const legal = (doc: "terms" | "privacy", label: string) => (
    <LegalLink doc={doc} language={language} className="underline underline-offset-2">
      {label}
    </LegalLink>
  );

  return (
    <div className="mb-0.5 last:mb-0 lg:mb-0" data-testid="sidebar-tip-gate">
      {header}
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
      {invalid && (
        <p role="alert" className="mt-1 text-[11px] font-semibold text-[var(--chan-amber-strong)]">
          {tx("Sprawdź kwotę napiwku.", "Check the tip amount.")}
        </p>
      )}
      <p className="mt-1 text-[10px] leading-[1.4] text-[var(--chan-muted)]">
        {txRich(
          tx,
          "Wysyłając napiwek akceptujesz {0} i {1}.",
          "By sending a tip you accept the {0} and the {1}.",
          legal("terms", tx("Regulamin", "Terms")),
          legal("privacy", tx("Politykę prywatności", "Privacy Policy")),
        )}
      </p>
    </div>
  );
}
