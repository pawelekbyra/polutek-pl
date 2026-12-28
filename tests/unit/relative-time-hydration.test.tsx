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
});
