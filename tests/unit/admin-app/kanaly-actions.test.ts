import { beforeEach, describe, expect, it, vi } from "vitest";

// Server actions of "Kanały" (channel status, strikes, trust level, reports, video moderation).
// resolveAppealAction has its own file (tests/unit/admin-phase3/appeal-action.test.ts).
const m = vi.hoisted(() => ({
  ctx: { actor: { type: "admin", userId: "adm1" } },
  openGate: vi.fn(),
  revalidatePath: vi.fn(),
  issueChannelStrike: vi.fn(),
  revokeChannelStrike: vi.fn(),
  setChannelStatus: vi.fn(),
  setChannelTrustLevel: vi.fn(),
  resolveContentReport: vi.fn(),
  setVideoModerationStatus: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@admin/lib/actions/gate", () => ({ openGate: m.openGate }));
vi.mock("@/lib/modules/admin-overview", () => ({ warsawOffsetMinutes: () => 60 }));
vi.mock("@/lib/modules/channel", () => ({
  issueChannelStrike: m.issueChannelStrike,
  resolveContentReport: m.resolveContentReport,
  resolveModerationAppeal: vi.fn(),
  revokeChannelStrike: m.revokeChannelStrike,
  setChannelStatus: m.setChannelStatus,
  setChannelTrustLevel: m.setChannelTrustLevel,
  setVideoModerationStatus: m.setVideoModerationStatus,
}));

import {
  issueStrikeAction,
  resolveReportAction,
  revokeStrikeAction,
  setChannelStatusAction,
  setTrustLevelAction,
  setVideoModerationAction,
} from "@admin/app/(panel)/kanaly/actions";
import { RATE } from "@admin/lib/actions/rate-limit";

const refused = { ok: false as const, result: { ok: false as const, message: "Brak dostępu" } };
const fd = (values: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, v);
  return form;
};

beforeEach(() => {
  vi.resetAllMocks();
  m.openGate.mockResolvedValue({ ok: true, ctx: m.ctx });
});

describe("setChannelStatusAction", () => {
  const base = { channelId: "ch1", status: "LIMITED", reason: "Powtarzające się naruszenia" };

  it.each([
    ["ACTIVE", false],
    ["LIMITED", false],
    ["SUSPENDED", true],
    ["BANNED", true],
  ])("status %s asks the gate for step-up: %s", async (status, stepUp) => {
    m.setChannelStatus.mockResolvedValue({ ok: true, data: undefined });
    await setChannelStatusAction(null, fd({ ...base, status }));
    expect(m.openGate).toHaveBeenCalledWith({ path: "/kanaly", rate: RATE.security, stepUp });
  });

  it("changes nothing when the gate (step-up) refuses a ban", async () => {
    m.openGate.mockResolvedValueOnce(refused);
    expect(await setChannelStatusAction(null, fd({ ...base, status: "BANNED" }))).toMatchObject({ ok: false, message: "Brak dostępu" });
    expect(m.setChannelStatus).not.toHaveBeenCalled();
  });

  it("requires a reason of at least 5 characters and a known status", async () => {
    expect(await setChannelStatusAction(null, fd({ ...base, reason: "abc" }))).toMatchObject({ ok: false, fieldErrors: { reason: "Podaj powód (co najmniej 5 znaków)." } });
    expect(await setChannelStatusAction(null, fd({ ...base, status: "DELETED" }))).toMatchObject({ ok: false, message: "Popraw zaznaczone pola." });
    expect(m.setChannelStatus).not.toHaveBeenCalled();
  });

  it("passes trimmed data through (an empty public reason becomes undefined) and revalidates the list and the channel", async () => {
    m.setChannelStatus.mockResolvedValue({ ok: true, data: undefined });
    const r = await setChannelStatusAction(null, fd({ ...base, status: "SUSPENDED", reason: "  Powód zawieszenia  ", reasonPublic: "" }));
    expect(r).toEqual({ ok: true, message: "Status kanału zmieniony." });
    expect(m.setChannelStatus).toHaveBeenCalledWith(m.ctx, { channelId: "ch1", status: "SUSPENDED", reason: "Powód zawieszenia", reasonPublic: undefined });
    expect(m.revalidatePath).toHaveBeenCalledWith("/kanaly");
    expect(m.revalidatePath).toHaveBeenCalledWith("/kanaly/ch1");
  });

  it("returns the use case error and does not revalidate", async () => {
    m.setChannelStatus.mockResolvedValue({ ok: false, error: { code: "X", message: "Nie można zmienić tego kanału." } });
    expect(await setChannelStatusAction(null, fd(base))).toMatchObject({ ok: false, message: "Nie można zmienić tego kanału." });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("strikes", () => {
  const strike = { channelId: "ch1", policy: "spam", reason: "Spam w komentarzach", expiresInDays: "30" };

  it("issueStrikeAction defaults the expiry to 90 days and passes a number to the use case", async () => {
    m.issueChannelStrike.mockResolvedValue({ ok: true, data: undefined });
    const { expiresInDays: _omit, ...withoutDays } = strike;
    expect((await issueStrikeAction(null, fd(withoutDays))).ok).toBe(true);
    expect(m.issueChannelStrike).toHaveBeenLastCalledWith(m.ctx, { channelId: "ch1", policy: "spam", reason: "Spam w komentarzach", expiresInDays: 90 });

    await issueStrikeAction(null, fd(strike));
    expect(m.issueChannelStrike).toHaveBeenLastCalledWith(m.ctx, expect.objectContaining({ expiresInDays: 30 }));
    expect(m.revalidatePath).toHaveBeenCalledWith("/kanaly/ch1");
  });

  it.each([["0"], ["366"], ["1.5"], ["abc"]])("issueStrikeAction refuses an expiry of %j", async (expiresInDays) => {
    const r = await issueStrikeAction(null, fd({ ...strike, expiresInDays }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { expiresInDays: expect.any(String) } });
    expect(m.issueChannelStrike).not.toHaveBeenCalled();
  });

  it("issueStrikeAction needs a policy and a reason, and the gate", async () => {
    expect(await issueStrikeAction(null, fd({ ...strike, policy: "" }))).toMatchObject({ ok: false, fieldErrors: { policy: "Podaj zasadę." } });
    expect(await issueStrikeAction(null, fd({ ...strike, reason: "x" }))).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(String) } });
    m.openGate.mockResolvedValueOnce(refused);
    expect(await issueStrikeAction(null, fd(strike))).toMatchObject({ ok: false, message: "Brak dostępu" });
    expect(m.issueChannelStrike).not.toHaveBeenCalled();
  });

  it("issueStrikeAction shows a use case error and does not revalidate", async () => {
    m.issueChannelStrike.mockResolvedValue({ ok: false, error: { message: "Kanał jest już zbanowany." } });
    expect(await issueStrikeAction(null, fd(strike))).toMatchObject({ ok: false, message: "Kanał jest już zbanowany." });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });

  it("revokeStrikeAction sends only the strike id and the reason to the use case", async () => {
    m.revokeChannelStrike.mockResolvedValue({ ok: true, data: undefined });
    const r = await revokeStrikeAction(null, fd({ channelId: "ch1", strikeId: "s9", reason: "Pomyłka moderatora" }));
    expect(r).toEqual({ ok: true, message: "Ostrzeżenie cofnięte." });
    expect(m.revokeChannelStrike).toHaveBeenCalledWith(m.ctx, { strikeId: "s9", reason: "Pomyłka moderatora" });
    expect(m.revalidatePath).toHaveBeenCalledWith("/kanaly/ch1");
  });

  it("revokeStrikeAction requires a reason and a strike id", async () => {
    expect(await revokeStrikeAction(null, fd({ channelId: "ch1", strikeId: "s9", reason: "no" }))).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(String) } });
    expect(await revokeStrikeAction(null, fd({ channelId: "ch1", strikeId: "", reason: "Pomyłka moderatora" }))).toMatchObject({ ok: false, fieldErrors: { strikeId: expect.any(String) } });
    expect(m.revokeChannelStrike).not.toHaveBeenCalled();
  });

  it("revokeStrikeAction shows a use case error", async () => {
    m.revokeChannelStrike.mockResolvedValue({ ok: false, error: { message: "Ostrzeżenie już nie istnieje." } });
    expect(await revokeStrikeAction(null, fd({ channelId: "ch1", strikeId: "s9", reason: "Pomyłka moderatora" }))).toMatchObject({ ok: false, message: "Ostrzeżenie już nie istnieje." });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("setTrustLevelAction", () => {
  it.each([["0"], ["1"], ["2"]])("accepts trust level %s", async (trustLevel) => {
    m.setChannelTrustLevel.mockResolvedValue({ ok: true, data: undefined });
    expect((await setTrustLevelAction(null, fd({ channelId: "ch1", trustLevel }))).ok).toBe(true);
    expect(m.setChannelTrustLevel).toHaveBeenLastCalledWith(m.ctx, { channelId: "ch1", trustLevel: Number(trustLevel) });
  });

  it.each([["3"], ["-1"], ["1.5"], ["high"]])("refuses trust level %j", async (trustLevel) => {
    expect(await setTrustLevelAction(null, fd({ channelId: "ch1", trustLevel }))).toMatchObject({ ok: false, message: "Popraw zaznaczone pola." });
    expect(m.setChannelTrustLevel).not.toHaveBeenCalled();
  });

  it("does nothing when the gate refuses", async () => {
    m.openGate.mockResolvedValueOnce(refused);
    expect(await setTrustLevelAction(null, fd({ channelId: "ch1", trustLevel: "1" }))).toMatchObject({ ok: false, message: "Brak dostępu" });
    expect(m.setChannelTrustLevel).not.toHaveBeenCalled();
  });
});

describe("resolveReportAction", () => {
  const report = { reportId: "r1", outcome: "ACTION_TAKEN", reasonPublic: "Film łamie regulamin" };

  it("reads the removeVideo checkbox (\"on\") as a boolean and trims the reasons", async () => {
    m.resolveContentReport.mockResolvedValue({ ok: true, data: undefined });
    await resolveReportAction(null, fd({ ...report, removeVideo: "on", reasonInternal: " notatka " }));
    expect(m.resolveContentReport).toHaveBeenLastCalledWith(m.ctx, { reportId: "r1", outcome: "ACTION_TAKEN", reasonPublic: "Film łamie regulamin", reasonInternal: "notatka", removeVideo: true });
    await resolveReportAction(null, fd(report));
    expect(m.resolveContentReport).toHaveBeenLastCalledWith(m.ctx, expect.objectContaining({ removeVideo: false, reasonInternal: undefined }));
    expect(m.revalidatePath).toHaveBeenCalledWith("/kanaly");
  });

  it("refuses an unknown outcome and a missing public reason", async () => {
    expect(await resolveReportAction(null, fd({ ...report, outcome: "IGNORED" }))).toMatchObject({ ok: false, message: "Popraw zaznaczone pola." });
    expect(await resolveReportAction(null, fd({ ...report, reasonPublic: "" }))).toMatchObject({ ok: false, fieldErrors: { reasonPublic: expect.any(String) } });
    expect(m.resolveContentReport).not.toHaveBeenCalled();
  });

  it("shows a use case error (for example an already resolved report) without revalidating", async () => {
    m.resolveContentReport.mockResolvedValue({ ok: false, error: { code: "REPORT_RESOLVED", message: "Zgłoszenie jest już rozstrzygnięte." } });
    expect(await resolveReportAction(null, fd(report))).toMatchObject({ ok: false, message: "Zgłoszenie jest już rozstrzygnięte.", code: "REPORT_RESOLVED" });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("setVideoModerationAction", () => {
  const video = { channelId: "ch1", videoId: "v1", status: "REMOVED", reason: "Treści niedozwolone" };

  it("does not pass channelId to the use case (the video id is enough) and revalidates the channel page", async () => {
    m.setVideoModerationStatus.mockResolvedValue({ ok: true, data: undefined });
    expect((await setVideoModerationAction(null, fd(video))).ok).toBe(true);
    expect(m.setVideoModerationStatus).toHaveBeenCalledWith(m.ctx, { videoId: "v1", status: "REMOVED", reason: "Treści niedozwolone" });
    expect(m.revalidatePath).toHaveBeenCalledWith("/kanaly/ch1");
  });

  it("refuses an unknown status and a short reason", async () => {
    expect(await setVideoModerationAction(null, fd({ ...video, status: "DELETED" }))).toMatchObject({ ok: false });
    expect(await setVideoModerationAction(null, fd({ ...video, reason: "abc" }))).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(String) } });
    expect(m.setVideoModerationStatus).not.toHaveBeenCalled();
  });

  it("shows a use case error", async () => {
    m.setVideoModerationStatus.mockResolvedValue({ ok: false, error: { message: "Film już nie istnieje." } });
    expect(await setVideoModerationAction(null, fd(video))).toMatchObject({ ok: false, message: "Film już nie istnieje." });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });
});
