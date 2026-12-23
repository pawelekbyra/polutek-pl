#!/usr/bin/env node
// Login helper for Playwright (docs/operations/DEVICE-TESTING.md): signs a SEEDED local test account in through Better Auth's
// own endpoint (POST /api/auth/sign-in/email) and saves the browser storage state, so device-shots.mjs can load logged-in pages.
//   node scripts/dev/playwright-login.mjs [--role premium|user|admin] [--base http://localhost:3000] [--out .local-dev/auth-premium.json]
// Credentials are read from .env.local (LOCAL_TEST_PASSWORD, LOCAL_*_EMAIL) and are never printed. It refuses any base URL that
// is not a loopback host: real accounts and real passwords do not belong here.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { request } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROLE_EMAIL_KEY = { premium: "LOCAL_PREMIUM_EMAIL", user: "LOCAL_USER_EMAIL", admin: "LOCAL_ADMIN_EMAIL" };
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function readLocalEnv() {
  const file = [path.join(root, ".env.local"), path.join(root, ".env.local.example")].find(existsSync);
  const env = {};
  if (!file) return env;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return env;
}

export function authStatePath(role) {
  return path.join(root, ".local-dev", `auth-${role}.json`);
}

/** Signs `role` in against a LOCAL app and writes the storage state; returns the file path. Throws when the sign-in fails. */
export async function createStorageState({ role = "premium", base = "http://localhost:3000", out } = {}) {
  const baseUrl = new URL(base);
  if (!LOOPBACK.has(baseUrl.hostname)) throw new Error(`login helper only works against localhost (got ${baseUrl.hostname}); seeded test accounts do not exist elsewhere`);
  const emailKey = ROLE_EMAIL_KEY[role];
  if (!emailKey) throw new Error(`unknown role "${role}" (premium | user | admin)`);
  const env = readLocalEnv();
  const email = env[emailKey];
  const password = env.LOCAL_TEST_PASSWORD;
  if (!email || !password) throw new Error("LOCAL_TEST_PASSWORD / LOCAL_*_EMAIL missing: run `npm run dev:local-premium` once (it creates .env.local)");

  const file = out ?? authStatePath(role);
  mkdirSync(path.dirname(file), { recursive: true });
  const api = await request.newContext({ baseURL: baseUrl.origin, extraHTTPHeaders: { Origin: baseUrl.origin } });
  try {
    const res = await api.post("/api/auth/sign-in/email", { data: { email, password }, failOnStatusCode: false, timeout: 180_000 });
    if (!res.ok()) throw new Error(`sign-in as ${role} failed with HTTP ${res.status()} (is the local app running and seeded?)`);
    const body = await res.json().catch(() => ({}));
    if (body?.twoFactorRedirect) throw new Error(`sign-in as ${role} asks for a second factor; the seeded accounts have none`);
    await api.storageState({ path: file });
  } finally {
    await api.dispose();
  }
  return file;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const argv = process.argv.slice(2);
  const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
  createStorageState({ role: opt("--role", "premium"), base: opt("--base", "http://localhost:3000"), out: opt("--out") })
    .then((file) => console.log(`storage state written: ${path.relative(root, file)}`))
    .catch((error) => {
      console.error(error.message);
      process.exit(1);
    });
}
