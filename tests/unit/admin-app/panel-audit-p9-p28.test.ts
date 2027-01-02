import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { biggestLoss, buildFunnel, workerLimitForecast } from "@/lib/modules/admin-analytics";
import { summarizeRevenue } from "@/lib/modules/admin-revenue";
import { buildIntegrationChecks } from "@/lib/modules/admin-overview/application/integrations";
import { stepUpHint } from "@admin/lib/config";

describe("audit 2026-12-28, panel P9-P28", () => {
  it("P13: a full refund counts its amount", () => {
    const s = summarizeRevenue([{ amountMinor: 2000, refundedAmountMinor: 2000, currency: "PLN", status: "REFUNDED", createdAt: new Date() }]);
    expect(s).toMatchObject({ refundCount: 1, refundedPln: 20, count: 0 });
  });

  it("P14: a step with a basis is a share of that step", () => {
    const steps = buildFunnel([
      { key: "accounts", label: "A", count: 10 },
      { key: "commenters", label: "B", count: 1 },
      { key: "tippers", basis: "accounts", label: "C", count: 5 },
    ]);
    expect(steps[2].pctOfPrevious).toBe(50);
    expect(biggestLoss(steps)).toEqual({ index: 1, lostPct: 90 });
  });

  it("P15: a signed-in session cannot read the TOTP secret", () => {
    expect(readFileSync("apps/admin/lib/auth/auth.ts", "utf8")).toContain('"/two-factor/get-totp-uri",');
  });

  it("P27: the hour in progress is left out of the pace", () => {
    const hourly = ["06", "07", "08", "09"].map((h) => ({ hour: `2026-10-05T${h}:00:00Z`, requests: h === "09" ? 100 : 9000 }));
    const f = workerLimitForecast(
      { available: true, fetchedAt: "2026-10-05T09:05:00Z", day: "2026-10-05", workerRequests: 60_000, workerLimit: 100_000, workerHourly: hourly, cacheHitPct: null, status403: null, status404: null, status5xx: null },
      new Date("2026-10-05T10:00:00Z"),
    )!;
    expect(f.exhaustAt?.toISOString().slice(0, 13)).toBe("2026-10-05T14");
  });

  it("P28: the mail card follows EMAIL_PROVIDER", () => {
    const last = { stripeEventAt: null, emailEventAt: null, paymentAt: null, broadcastAt: null };
    const card = buildIntegrationChecks({ EMAIL_PROVIDER: "ses", SES_SMTP_USER: "u", SES_SMTP_PASS: "p" }, last).find((c) => c.id === "resend")!;
    expect(card).toMatchObject({ label: "Amazon SES (e-mail)", kind: "ok" });
  });

  it("P11: the confirmation hint names the window of the active mode", () => {
    expect(stepUpHint({})).toContain("12 godzin");
    expect(stepUpHint({ ADMIN_AUTH_MODE: "passkey" })).toContain("10 minut");
  });
});
