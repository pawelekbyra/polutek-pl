// Global setup of the device matrix smoke: checks that the LOCAL seeded app answers, signs the seeded accounts in once (Better
// Auth endpoint, same helper as scripts/ops/device-shots.mjs) and warms the routes so a cold `next dev` compile never lands
// inside a test. Credentials come from .env.local / .env.local.example and are never printed.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { FullConfig } from "@playwright/test";
import { AUTH_ROLES, WARMUP_PATHS, authFile } from "./env";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

type CreateStorageState = (options: { role: string; base: string; out: string }) => Promise<string>;

/** Playwright compiles specs to CommonJS, which cannot `import` an ES module statically: load the shared login helper natively. */
async function loadLoginHelper(): Promise<CreateStorageState> {
  const file = pathToFileURL(path.resolve(process.cwd(), "scripts", "dev", "playwright-login.mjs")).href;
  const nativeImport = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<{ createStorageState: CreateStorageState }>;
  return (await nativeImport(file)).createStorageState;
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  const base = String(config.projects[0]?.use.baseURL ?? "http://localhost:3000");
  if (!LOOPBACK.has(new URL(base).hostname)) {
    throw new Error(`device smoke only runs against a loopback host (got ${base}): the seeded test accounts exist only in the local database`);
  }
  // A just-started `next dev` answers 5xx or refuses connections while it compiles the first route: poll, do not fail at once.
  const deadline = Date.now() + 180_000;
  let reachable = false;
  while (!reachable && Date.now() < deadline) {
    reachable = await fetch(base, { redirect: "manual", signal: AbortSignal.timeout(60_000) }).then(
      (res) => res.status < 500,
      () => false,
    );
    if (!reachable) await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  if (!reachable) {
    throw new Error(`no app at ${base}. Start it first: npm run dev:local-premium (see docs/operations/DEVICE-TESTING.md)`);
  }

  const createStorageState = await loadLoginHelper();
  for (const role of AUTH_ROLES) {
    await createStorageState({ role, base, out: authFile(role) });
  }

  const cookie = (JSON.parse(readFileSync(authFile("premium"), "utf8")) as { cookies: { name: string; value: string }[] }).cookies
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  // Sequential on purpose: one compile at a time keeps a cold dev server (and the machine) calm.
  for (const path of WARMUP_PATHS) {
    await fetch(new URL(path, base), { headers: { cookie }, redirect: "follow", signal: AbortSignal.timeout(240_000) }).catch(() => undefined);
  }
}
