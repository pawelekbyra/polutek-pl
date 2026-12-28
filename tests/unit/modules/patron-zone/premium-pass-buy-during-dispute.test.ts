// A purchase made while a dispute holds an earlier payment must still give the buyer the whole period from now on.
import { describe, expect, it, vi } from "vitest";
import { grantPatronAccessForPayment } from "@/lib/modules/patron-zone/application/patron-grant";
import { readEffectivePass } from "@/lib/modules/patron-zone/application/effective-pass";
import { patronPrice } from "@/lib/modules/patron-zone/domain/config";

const DAY = 86_400_000;
const NOW = new Date("2026-11-25T12:00:00.000Z");

describe("grant while an earlier payment is disputed", () => {
  it.each([["still running by its stored end", 18], ["already past its stored end", -5]])("%s: 30 days from now", async (_name, daysLeft) => {
    let value = JSON.stringify({
      v: 3, provider: "STRIPE", ref: "pay_a", productId: "ACCESS_30D", priceMinor: 1499, totalMinor: 1499, currency: "PLN", method: "card",
      paymentIds: ["pay_a"], lifetime: false, lifetimePaymentId: null,
      grantedAt: new Date(NOW.getTime() - 12 * DAY).toISOString(),
      expiresAt: new Date(NOW.getTime() + daysLeft * DAY).toISOString(),
      consents: { termsVersion: "t", waiverAt: NOW.toISOString() },
    });
    const tx = {
      $queryRaw: vi.fn(),
      appSetting: { findUnique: vi.fn(async () => ({ value })), upsert: vi.fn(async (args: { update: { value: string } }) => { value = args.update.value; }) },
      payment: { findMany: vi.fn(async () => [{ id: "pay_a", metadata: { productId: "ACCESS_30D" } }]) },
    } as never;
    await grantPatronAccessForPayment(tx, { userId: "u", paymentId: "pay_b", productId: "ACCESS_30D", amountMinor: patronPrice("ACCESS_30D", "PLN")!, currency: "PLN", now: NOW });
    const effective = await readEffectivePass(tx, "u", NOW);
    expect(effective?.expiresAt).toBe(new Date(NOW.getTime() + 30 * DAY).toISOString());
  });
});
