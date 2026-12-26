import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { SUPPORTED_LOCALES as locales } from "@/lib/i18n/routing";

const source = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");

type Request = { mode: string; method: string; url: string };

function loadWorker(fetchImpl: () => Promise<unknown>, languages = ["pl-PL"]) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const self = {
    navigator: { languages },
    addEventListener: (name: string, fn: (event: unknown) => void) => { listeners[name] = fn; },
  };
  vm.runInNewContext(source, { self, fetch: fetchImpl, Response, URL, caches: {} });
  return async (request: Request) => {
    let answer: Promise<Response> | undefined;
    listeners.fetch({ request, preloadResponse: Promise.resolve(undefined), respondWith: (p: Promise<Response>) => { answer = p; } });
    return answer;
  };
}
const page = (path: string): Request => ({ mode: "navigate", method: "GET", url: `https://example.test${path}` });
const offline = () => Promise.reject(new TypeError("offline"));

describe("no internet screen (public/sw.js)", () => {
  it("online: a page comes straight from the network", async () => {
    const live = new Response("live");
    expect(await loadWorker(async () => live)(page("/pl"))).toBe(live);
  });

  it("offline: every site language has its own screen", async () => {
    const titles = new Set<string>();
    for (const locale of locales) {
      const response = await loadWorker(offline)(page(`/${locale}/channel/x`));
      const html = await response!.text();
      expect(response!.status).toBe(503);
      expect(html).toContain(`<html lang="${locale}">`);
      expect(html).toContain('aria-label="POLUTEK.COM"');
      titles.add(/<h1>(.*?)<\/h1>/.exec(html)![1]);
    }
    expect(titles.size).toBe(locales.length);
  });

  it("offline without a language in the address: the browser's language, then English", async () => {
    expect(await (await loadWorker(offline, ["de-AT"])(page("/")))!.text()).toContain('lang="de"');
    expect(await (await loadWorker(offline, ["ja"])(page("/channel/polutek")))!.text()).toContain('lang="en"');
  });

  it("never touches films, API calls or forms, and stores nothing", async () => {
    const fetchSpy = vi.fn(offline);
    const worker = loadWorker(fetchSpy);
    expect(await worker({ mode: "cors", method: "GET", url: "https://example.test/api/x" })).toBeUndefined();
    expect(await worker({ mode: "navigate", method: "POST", url: "https://example.test/pl" })).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(source).not.toMatch(/caches\.open|cache\.put|\.addAll/);
  });
});

it("the home-screen name is POLUTEK.COM on Android and iPhone", () => {
  const manifest = JSON.parse(readFileSync(join(process.cwd(), "public/manifest.json"), "utf8"));
  expect([manifest.name, manifest.short_name]).toEqual(["POLUTEK.COM", "POLUTEK.COM"]);
  expect(readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8")).toMatch(/appleWebApp: \{[^}]*title: "POLUTEK\.COM"/);
});
