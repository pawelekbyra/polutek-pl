// Whether the server may start a tip payment right now. Fail closed: tips run on the real (STRIPE_*) keys, so they need
// an explicit switch AND the same conditions as a live Premium sale (payments-mode.ts): the global sales gate open and the
// seller's registry numbers complete. With the placeholder zeros a tip can never take money, whatever the switch says.
// How to turn tips on again: docs/architecture/payments-and-tips.md, "Napiwki wyłączone". Server only.
import { getSellerRegistry, isSellerComplete } from "@/lib/legal/seller";
import { isGateOpen } from "@/lib/platform-gates";

export type TipsState =
  | { enabled: true }
  | { enabled: false; reason: "SWITCH_OFF" | "SALES_GATE_OFF" | "SELLER_INCOMPLETE" };

/** `TIPS_ENABLED=on` is the only value that switches tips on; missing or anything else is off. */
export function resolveTips(env: Readonly<Record<string, string | undefined>> = process.env): TipsState {
  if (env.TIPS_ENABLED?.trim().toLowerCase() !== "on") return { enabled: false, reason: "SWITCH_OFF" };
  if (!isGateOpen("sales", env)) return { enabled: false, reason: "SALES_GATE_OFF" };
  // The default env is process.env: read the seller through the inlined literal references (see getSellerRegistry).
  if (!isSellerComplete(getSellerRegistry(env === process.env ? undefined : env))) {
    return { enabled: false, reason: "SELLER_INCOMPLETE" };
  }
  return { enabled: true };
}
