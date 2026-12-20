import { beforeEach, describe, expect, it, vi } from "vitest";

// Server actions of "Ustawienia": gate first (session, rate limit, step-up), then validation, then the use case.
// savePaymentLimitsAction's amount parsing has its own file (ustawienia-payment-limits.test.ts).
const m = vi.hoisted(() => {
  class ThresholdValidationError extends Error {
    constructor(public fieldErrors: Record<string, string>) {
      super("Popraw progi.");
    }
  }
  return {
    ctx: { actor: { type: "admin", userId: "adm1" } },
    openGate: vi.fn(),
    revalidatePath: vi.fn(),
    changeChannelOwner: vi.fn(),
    findChannelOwnerCandidates: vi.fn(),
    resyncSubscribers: vi.fn(),
    updateAdminChannelSettings: vi.fn(),
    removeDefaultThumbnail: vi.fn(),
    updatePaymentSettings: vi.fn(),
    saveAlertThresholds: vi.fn(),
    resetAlertThresholds: vi.fn(),
    ThresholdValidationError,
  };
});

vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@admin/lib/actions/gate", () => ({ openGate: m.openGate }));
vi.mock("@/lib/modules/channel", () => ({
  changeChannelOwner: m.changeChannelOwner,
  findChannelOwnerCandidates: m.findChannelOwnerCandidates,
  resyncSubscribers: m.resyncSubscribers,
  updateAdminChannelSettings: m.updateAdminChannelSettings,
}));
vi.mock("@/lib/modules/admin-content", () => ({ removeDefaultThumbnail: m.removeDefaultThumbnail }));
vi.mock("@/lib/modules/payments", () => ({ updatePaymentSettings: m.updatePaymentSettings }));
vi.mock("@/lib/modules/admin-overview", () => ({
  resetAlertThresholds: m.resetAlertThresholds,
  saveAlertThresholds: m.saveAlertThresholds,
  THRESHOLD_FIELDS: [{ key: "disk" }, { key: "swap" }],
  ThresholdValidationError: m.ThresholdValidationError,
  warsawOffsetMinutes: () => 60,
}));

import {
  changeChannelOwnerAction,
  lookupChannelOwnerAction,
  removeDefaultThumbnailAction,
  resetThresholdsAction,
  resyncSubscribersAction,
  saveChannelAction,
  savePaymentLimitsAction,
  saveThresholdsAction,
} from "@admin/app/(panel)/ustawienia/actions";
import { RATE } from "@admin/lib/actions/rate-limit";
import { SUPPORTED_CURRENCIES } from "@/lib/constants";

const refused = { ok: false as const, result: { ok: false as const, message: "Brak dostępu" } };
const fd = (values: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, v);
  return form;
};

beforeEach(() => {
  vi.resetAllMocks();
  m.openGate.mockResolvedValue({ ok: true, viewer: { userId: "adm1" }, ctx: m.ctx });
});

describe("changeChannelOwnerAction (step-up, typed confirmation)", () => {
  const input = { userId: "u2", typedEmail: "New.Owner@example.com", reason: "Przekazanie kanału" };
  const candidate = { id: "u2", email: "new.owner@example.com" };

  it("opens the gate with the money rate limit AND step-up, and stops when the gate refuses", async () => {
    m.openGate.mockResolvedValueOnce(refused);
    expect(await changeChannelOwnerAction(input)).toEqual({ ok: false, message: "Brak dostępu" });
    expect(m.openGate).toHaveBeenCalledWith({ path: "/ustawienia", rate: RATE.money, stepUp: true });
    expect(m.findChannelOwnerCandidates).not.toHaveBeenCalled();
    expect(m.changeChannelOwner).not.toHaveBeenCalled();
  });

  it("validates the form before looking anything up", async () => {
    const r = await changeChannelOwnerAction({ ...input, reason: "ab" });
    expect(r).toMatchObject({ ok: false, message: "Popraw zaznaczone pola.", fieldErrors: { reason: "Podaj powód (co najmniej 3 znaki)." } });
    expect(m.findChannelOwnerCandidates).not.toHaveBeenCalled();
    expect(m.changeChannelOwner).not.toHaveBeenCalled();
  });

  it("refuses when the retyped e-mail belongs to a different account than the chosen one", async () => {
    m.findChannelOwnerCandidates.mockResolvedValue([{ id: "other", email: "new.owner@example.com" }]);
    const r = await changeChannelOwnerAction(input);
    expect(r).toMatchObject({ ok: false, code: "TYPED_MISMATCH", fieldErrors: { typedEmail: expect.any(String) } });
    expect(m.changeChannelOwner).not.toHaveBeenCalled();
  });

  it("refuses when the typed e-mail finds no candidate at all", async () => {
    m.findChannelOwnerCandidates.mockResolvedValue([]);
    expect(await changeChannelOwnerAction(input)).toMatchObject({ ok: false, code: "TYPED_MISMATCH" });
    expect(m.changeChannelOwner).not.toHaveBeenCalled();
  });

  it("refuses when the typed e-mail only partly matches the account (substring search is not confirmation)", async () => {
    m.findChannelOwnerCandidates.mockResolvedValue([{ id: "u2", email: "new.owner@example.com.pl" }]);
    expect(await changeChannelOwnerAction(input)).toMatchObject({ ok: false, code: "TYPED_MISMATCH" });
    expect(m.changeChannelOwner).not.toHaveBeenCalled();
  });

  it("changes the owner when the retyped e-mail matches case-insensitively, and revalidates", async () => {
    m.findChannelOwnerCandidates.mockResolvedValue([candidate]);
    m.changeChannelOwner.mockResolvedValue({ ok: true, data: { owner: { email: "new.owner@example.com" } } });
    const r = await changeChannelOwnerAction(input);
    expect(r).toEqual({ ok: true, message: "Konto kanału: new.owner@example.com." });
    expect(m.changeChannelOwner).toHaveBeenCalledWith(m.ctx, { userId: "u2", reason: "Przekazanie kanału" });
    expect(m.revalidatePath).toHaveBeenCalledWith("/ustawienia");
  });

  it("maps a use case error to a Polish message and does not revalidate", async () => {
    m.findChannelOwnerCandidates.mockResolvedValue([candidate]);
    m.changeChannelOwner.mockResolvedValue({ ok: false, error: { code: "CHANNEL_OWNER_CONFLICT", message: "conflict" } });
    const r = await changeChannelOwnerAction(input);
    expect(r).toEqual({ ok: false, code: "CHANNEL_OWNER_CONFLICT", message: "Konto kanału zmieniło się w międzyczasie. Odśwież stronę." });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("lookupChannelOwnerAction", () => {
  it("needs at least 3 characters and does not search for less", async () => {
    expect(await lookupChannelOwnerAction({ query: " ab " })).toMatchObject({ ok: false });
    expect(m.findChannelOwnerCandidates).not.toHaveBeenCalled();
  });

  it("returns the candidates for a trimmed query", async () => {
    m.findChannelOwnerCandidates.mockResolvedValue([{ id: "u1", email: "a@b.pl" }]);
    expect(await lookupChannelOwnerAction({ query: "  a@b  " })).toEqual({ ok: true, data: { candidates: [{ id: "u1", email: "a@b.pl" }] } });
    expect(m.findChannelOwnerCandidates).toHaveBeenCalledWith(m.ctx, "a@b");
  });

  it("does not search when the gate refuses", async () => {
    m.openGate.mockResolvedValueOnce(refused);
    expect(await lookupChannelOwnerAction({ query: "someone" })).toMatchObject({ ok: false, message: "Brak dostępu" });
    expect(m.findChannelOwnerCandidates).not.toHaveBeenCalled();
  });
});

describe("savePaymentLimitsAction (gate and use case)", () => {
  const limitsForm = () => fd(Object.fromEntries(SUPPORTED_CURRENCIES.map((c) => [c, "5"])));

  it("writes nothing when the gate refuses", async () => {
    m.openGate.mockResolvedValueOnce(refused);
    expect(await savePaymentLimitsAction(null, limitsForm())).toMatchObject({ ok: false, message: "Brak dostępu" });
    expect(m.updatePaymentSettings).not.toHaveBeenCalled();
  });

  it("refuses an amount above the per-currency maximum", async () => {
    const r = await savePaymentLimitsAction(null, fd({ ...Object.fromEntries(SUPPORTED_CURRENCIES.map((c) => [c, "5"])), PLN: "999999" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { PLN: expect.stringContaining("Nie więcej niż maksimum") } });
    expect(m.updatePaymentSettings).not.toHaveBeenCalled();
  });

  it("shows a use case failure as a Polish message and revalidates only on success", async () => {
    m.updatePaymentSettings.mockResolvedValueOnce({ ok: false, error: { message: "db down" } });
    expect(await savePaymentLimitsAction(null, limitsForm())).toMatchObject({ ok: false, message: "Nie udało się zapisać. Spróbuj ponownie." });
    expect(m.revalidatePath).not.toHaveBeenCalled();

    m.updatePaymentSettings.mockResolvedValueOnce({ ok: true, data: undefined });
    expect((await savePaymentLimitsAction(null, limitsForm())).ok).toBe(true);
    expect(m.revalidatePath).toHaveBeenCalledWith("/ustawienia");
  });
});

describe("saveThresholdsAction / resetThresholdsAction", () => {
  const good = { "disk.warnAt": "70", "disk.critAt": "90", "swap.warnAt": "30", "swap.critAt": "60" };

  it("turns the form into per-key thresholds and revalidates the settings and the overview", async () => {
    m.saveAlertThresholds.mockResolvedValue({ ok: true, data: undefined });
    expect((await saveThresholdsAction(null, fd(good))).ok).toBe(true);
    expect(m.saveAlertThresholds).toHaveBeenCalledWith(m.ctx, { disk: { warnAt: 70, critAt: 90 }, swap: { warnAt: 30, critAt: 60 } });
    expect(m.revalidatePath).toHaveBeenCalledWith("/ustawienia");
    expect(m.revalidatePath).toHaveBeenCalledWith("/");
  });

  it.each([["abc"], ["1.5"], ["1000"], [""], ["-5"]])("rejects %j as a percentage before reaching the use case", async (value) => {
    const r = await saveThresholdsAction(null, fd({ ...good, "disk.warnAt": value }));
    expect(r).toMatchObject({ ok: false, message: "Popraw zaznaczone progi.", fieldErrors: { "disk.warnAt": expect.any(String) } });
    expect(m.saveAlertThresholds).not.toHaveBeenCalled();
  });

  it("passes the domain's field errors through (warning must be below error)", async () => {
    m.saveAlertThresholds.mockResolvedValue({ ok: false, error: new m.ThresholdValidationError({ "disk.critAt": "Próg błędu musi być wyższy niż próg ostrzeżenia." }) });
    const r = await saveThresholdsAction(null, fd({ ...good, "disk.warnAt": "95" }));
    expect(r).toEqual({ ok: false, message: "Popraw progi.", fieldErrors: { "disk.critAt": "Próg błędu musi być wyższy niż próg ostrzeżenia." } });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });

  it("does nothing when the gate refuses", async () => {
    m.openGate.mockResolvedValue(refused);
    expect(await saveThresholdsAction(null, fd(good))).toMatchObject({ ok: false, message: "Brak dostępu" });
    expect(await resetThresholdsAction()).toMatchObject({ ok: false, message: "Brak dostępu" });
    expect(m.saveAlertThresholds).not.toHaveBeenCalled();
    expect(m.resetAlertThresholds).not.toHaveBeenCalled();
  });

  it("reset says whether anything was actually reset", async () => {
    m.resetAlertThresholds.mockResolvedValueOnce({ ok: true, data: { reset: true } }).mockResolvedValueOnce({ ok: true, data: { reset: false } });
    expect(await resetThresholdsAction()).toEqual({ ok: true, message: "Przywrócono progi domyślne." });
    expect(await resetThresholdsAction()).toEqual({ ok: true, message: "Progi już są domyślne." });
  });
});

describe("channel texts, subscriber recount, default thumbnail", () => {
  it("saveChannelAction trims, turns an empty bio into null and refuses an empty name", async () => {
    m.updateAdminChannelSettings.mockResolvedValue(undefined);
    expect((await saveChannelAction(null, fd({ name: "  Polutek  ", bio: "   " }))).ok).toBe(true);
    expect(m.updateAdminChannelSettings).toHaveBeenCalledWith(m.ctx, { name: "Polutek", bio: null });

    m.updateAdminChannelSettings.mockClear();
    const r = await saveChannelAction(null, fd({ name: "   ", bio: "x" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { name: "Podaj nazwę kanału." } });
    expect(m.updateAdminChannelSettings).not.toHaveBeenCalled();
  });

  it("saveChannelAction turns a thrown error into a failed result instead of crashing the action", async () => {
    m.updateAdminChannelSettings.mockRejectedValue(new Error("boom"));
    expect(await saveChannelAction(null, fd({ name: "Polutek", bio: "" }))).toMatchObject({ ok: false, message: "Nie udało się zapisać. Spróbuj ponownie." });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });

  it("resyncSubscribersAction reports the recounted number, 0 when nothing was updated", async () => {
    m.resyncSubscribers.mockResolvedValueOnce({ ok: true, data: { updated: [{ subscribersCount: 42 }] } });
    expect(await resyncSubscribersAction()).toEqual({ ok: true, message: "Przeliczono subskrybentów: 42.", data: { count: 42 } });
    m.resyncSubscribers.mockResolvedValueOnce({ ok: true, data: { updated: [] } });
    expect(await resyncSubscribersAction()).toMatchObject({ ok: true, data: { count: 0 } });
    m.resyncSubscribers.mockResolvedValueOnce({ ok: false, error: new Error("x") });
    expect(await resyncSubscribersAction()).toMatchObject({ ok: false });
  });

  it("removeDefaultThumbnailAction tells whether there was a thumbnail to remove", async () => {
    m.removeDefaultThumbnail.mockResolvedValueOnce({ ok: true, data: { deleted: true } }).mockResolvedValueOnce({ ok: true, data: { deleted: false } });
    expect(await removeDefaultThumbnailAction()).toEqual({ ok: true, message: "Domyślna miniatura usunięta." });
    expect(await removeDefaultThumbnailAction()).toEqual({ ok: true, message: "Nie było domyślnej miniatury." });
    expect(m.openGate).toHaveBeenCalledWith({ path: "/ustawienia", rate: RATE.upload });
  });
});
