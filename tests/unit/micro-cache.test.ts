import { describe, expect, it, vi } from "vitest";
import { createMicroCache } from "@/lib/utils/micro-cache";

describe("createMicroCache", () => {
  it("asks once for a burst and again after the time is up", async () => {
    let t = 0;
    const cache = createMicroCache({ ttlMs: 100, now: () => t });
    const load = vi.fn(async () => "x");
    expect(await Promise.all([cache("k", load), cache("k", load), cache("k", load)])).toEqual(["x", "x", "x"]);
    expect(load).toHaveBeenCalledTimes(1);
    t = 100;
    await cache("k", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not repeat a failure or an answer not worth keeping", async () => {
    const cache = createMicroCache({ ttlMs: 1000 });
    await expect(cache("k", async () => { throw new Error("db"); })).rejects.toThrow("db");
    expect(await cache("k", async () => "", Boolean)).toBe("");
    expect(await cache("k", async () => "ok", Boolean)).toBe("ok");
  });

  it("keeps keys apart and stays small", async () => {
    const cache = createMicroCache({ ttlMs: 1000, maxEntries: 1 });
    const a = vi.fn(async () => "a");
    await cache("a", a);
    expect(await cache("b", async () => "b")).toBe("b");
    await cache("a", a);
    expect(a).toHaveBeenCalledTimes(2);
  });
});
