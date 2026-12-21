"use client";
// Hand-off from the playlist's tip gate card to the tip checkout (SupportModal): the typed amount becomes the modal's preset.
// Nothing starts while the server does not accept tips (the card itself shows a note then; this is the second lock).
import { useCallback, useState } from "react";
import type { SupportedCurrency } from "@/lib/constants";

export interface TipPreset {
  amount: number;
  currency: SupportedCurrency;
}

export function useTipGateStart(tipsEnabled: boolean, openCheckout: (open: boolean) => void) {
  const [preset, setPreset] = useState<TipPreset | undefined>(undefined);
  const start = useCallback(
    (amount: number, currency: SupportedCurrency) => {
      if (!tipsEnabled) return;
      setPreset({ amount, currency });
      openCheckout(true);
    },
    [tipsEnabled, openCheckout],
  );
  const clear = useCallback(() => setPreset(undefined), []);
  return { preset, start, clear };
}
