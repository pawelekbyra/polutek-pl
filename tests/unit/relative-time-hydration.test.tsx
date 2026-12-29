// @vitest-environment jsdom
import React, { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { formatDistance } from "date-fns";
import { pl } from "date-fns/locale";
import { RenderClockProvider, useRenderClock } from "@/app/components/RenderClock";
import { formatAge, formatShortAge } from "@/lib/i18n/relative-time";

const ORIGINAL_TZ = process.env.TZ;
// 75 days and 30 minutes: the edge between "2 months" and "3 months", with a DST change in between.
const PUBLISHED = new Date("2026-10-14T20:30:00Z");
const RENDERED_AT = "2026-12-28T21:00:00.000Z";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Server render in UTC (the production container), hydration in the visitor's zone. */
async function hydrationErrors(format: (published: Date, now: Date) => string): Promise<string[]> {
  function Age() {
    const now = useRenderClock();
    return <span>{now ? format(PUBLISHED, now) : ""}</span>;
  }
  const tree = <RenderClockProvider renderedAt={RENDERED_AT}><Age /></RenderClockProvider>;
  const container = document.createElement("div");
  process.env.TZ = "UTC";
  container.innerHTML = renderToString(tree);
  process.env.TZ = "Europe/Warsaw";
  const errors: string[] = [];
  const root = await act(async () => hydrateRoot(container, tree, { onRecoverableError: (error) => errors.push(String(error)) }));
  act(() => root.unmount());
  return errors;
}

describe("relative time hydrates without React error #418", () => {
  afterEach(() => {
    if (ORIGINAL_TZ === undefined) delete process.env.TZ;
    else process.env.TZ = ORIGINAL_TZ;
  });

  it("reproduces the mismatch with date-fns alone", async () => {
    const errors = await hydrationErrors((published, now) => formatDistance(published, now, { addSuffix: true, locale: pl }));
    expect(errors.join()).toMatch(/Hydration failed|did(n't| not) match/);
  });

  it("formatAge renders the same text on both sides", async () => {
    expect(await hydrationErrors((published, now) => formatAge(published, now, "pl"))).toEqual([]);
  });

  it("formatShortAge gives one text in every zone across a month edge", () => {
    const texts = ["UTC", "Europe/Warsaw", "America/Los_Angeles", "Pacific/Auckland"].map((zone) => {
      process.env.TZ = zone;
      return formatShortAge(new Date("2026-10-31T23:30:00Z"), new Date(RENDERED_AT), "en");
    });
    expect(new Set(texts).size).toBe(1);
  });

  it("formatShortAge renders the same text on both sides", async () => {
    expect(await hydrationErrors((published, now) => formatShortAge(published, now, "pl"))).toEqual([]);
  });
});

describe("formatShortAge counts elapsed time, not calendar days", () => {
  afterEach(() => {
    if (ORIGINAL_TZ === undefined) delete process.env.TZ;
    else process.env.TZ = ORIGINAL_TZ;
  });

  const NOW = new Date("2026-06-15T01:00:00Z");
  const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);
  const HOUR = 3600;
  const DAY = 24 * HOUR;

  it.each(["UTC", "Europe/Warsaw", "America/Los_Angeles", "Pacific/Auckland"])(
    "a reply from 23:00 UTC read at 01:00 UTC is 2 hours old in %s",
    (zone) => {
      process.env.TZ = zone;
      const posted = new Date("2026-06-14T23:00:00Z");
      expect(formatShortAge(posted, NOW, "pl")).toBe("2 godz. temu");
      expect(formatAge(posted, NOW, "pl")).toContain("2 godziny temu");
    },
  );

  it.each([
    [59, -59, "second"],
    [60, -1, "minute"],
    [HOUR - 1, -59, "minute"],
    [HOUR, -1, "hour"],
    [DAY - 1, -23, "hour"],
    [DAY, -1, "day"],
    [7 * DAY - 1, -6, "day"],
    [7 * DAY, -1, "week"],
    [30 * DAY - 1, -4, "week"],
    [30 * DAY, -1, "month"],
    [365 * DAY - 1, -11, "month"],
    [365 * DAY, -1, "year"],
  ] as const)("%i seconds ago reads as %i %s", (seconds, value, unit) => {
    const expected = new Intl.RelativeTimeFormat("en", { style: "short", numeric: "always" }).format(value, unit);
    expect(formatShortAge(ago(seconds), NOW, "en")).toBe(expected);
  });
});
