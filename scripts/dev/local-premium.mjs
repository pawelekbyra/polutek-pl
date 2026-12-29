#!/usr/bin/env node
// One command for the local test environment with seeded users (docs/operations/DEVICE-TESTING.md):
//   npm run dev:local-premium            embedded PostgreSQL 17 + migrate + seed + `next dev` on http://localhost:3000
//   npm run dev:local-premium -- --db-only   the same without the dev server (the database stays up until Ctrl+C)
//   npm run dev:local-premium -- --stop      stop a database left running by a crashed run
// Extra arguments for next dev: LOCAL_NEXT_ARGS (for example "--webpack" when node_modules is a junction outside the repo).
//
// Needs no Docker and no installed Postgres. The PostgreSQL binaries come from the `embedded-postgres` package, which is
// installed on first use into the git-ignored .local-dev/tools (NOT a dependency of the app: package.json, the lockfile, CI
// and the production image are untouched). The server is started through `pg_ctl`, because postgres.exe refuses to run
// directly from an administrator account on Windows while pg_ctl drops the privileges itself.
//
// Safety: .env.local must point DATABASE_URL at a loopback host, and the child processes get the values of .env.local
// explicitly, so an exported production variable in your shell can never reach the local app or the seed.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const localDir = path.join(root, ".local-dev");
const toolsDir = path.join(localDir, "tools");
const dataDir = path.join(localDir, "pgdata");
const logFile = path.join(localDir, "postgres.log");
const PG_VERSION_PACKAGE = "embedded-postgres@17.12.0-beta.19";
const PG_PORT = 54329;
const isWin = process.platform === "win32";
const args = new Set(process.argv.slice(2));

const log = (message) => console.log(`[local-premium] ${message}`);
const fail = (message) => {
  console.error(`[local-premium] ${message}`);
  process.exit(1);
};

function parseEnvFile(file) {
  const env = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    env[match[1]] = match[2].replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
  return env;
}

function binDir() {
  const platform = { win32: "windows", linux: "linux", darwin: "darwin" }[process.platform];
  const pkg = path.join(toolsDir, "node_modules", "@embedded-postgres", `${platform}-${process.arch}`);
  return path.join(pkg, "native", "bin");
}

function ensureTools() {
  const bin = binDir();
  const pgCtl = path.join(bin, isWin ? "pg_ctl.exe" : "pg_ctl");
  if (existsSync(pgCtl)) return bin;
  log(`first run: installing ${PG_VERSION_PACKAGE} into .local-dev/tools (about 60 MB, once)`);
  mkdirSync(toolsDir, { recursive: true });
  writeFileSync(path.join(toolsDir, "package.json"), JSON.stringify({ name: "local-dev-tools", private: true }));
  const install = spawnSync(`npm install --no-audit --no-fund --foreground-scripts ${PG_VERSION_PACKAGE}`, { cwd: toolsDir, stdio: "inherit", shell: true });
  if (install.status !== 0 || !existsSync(pgCtl)) fail("could not install embedded-postgres (is there a binary for this platform? Otherwise point DATABASE_URL at your own PostgreSQL 17 and use --external).");
  if (!isWin) {
    // The binary packages ship symlinks as JSON (their postinstall); npm may have skipped the script.
    const hydrate = path.join(path.dirname(path.dirname(bin)), "scripts", "hydrate-symlinks.js");
    if (existsSync(hydrate)) spawnSync(process.execPath, [hydrate], { stdio: "inherit" });
  }
  return bin;
}

const pgBin = (bin, name) => path.join(bin, isWin ? `${name}.exe` : name);
const quiet = { stdio: "ignore", windowsHide: true };

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port }, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

function stopPostgres(bin) {
  if (!existsSync(path.join(dataDir, "PG_VERSION"))) return;
  spawnSync(pgBin(bin, "pg_ctl"), ["-D", dataDir, "stop", "-m", "fast"], quiet);
}

async function startPostgres(bin) {
  if (!existsSync(path.join(dataDir, "PG_VERSION"))) {
    log("initialising a new database cluster (.local-dev/pgdata, UTF8)");
    mkdirSync(localDir, { recursive: true });
    const pwFile = path.join(localDir, ".pgpass-init");
    writeFileSync(pwFile, "postgres\n");
    const init = spawnSync(pgBin(bin, "initdb"), ["-D", dataDir, "-U", "postgres", "--pwfile", pwFile, "-A", "password", "--encoding=UTF8", "--locale=C"], quiet);
    rmSync(pwFile, { force: true });
    if (init.status !== 0) fail("initdb failed (run it by hand to see why: " + pgBin(bin, "initdb") + ")");
  }
  if (await portOpen(PG_PORT)) {
    fail(`port ${PG_PORT} is already in use (a previous run? try: npm run dev:local-premium -- --stop)`);
  }
  log(`starting PostgreSQL on 127.0.0.1:${PG_PORT}`);
  const start = spawnSync(pgBin(bin, "pg_ctl"), ["-D", dataDir, "-o", `-p ${PG_PORT} -c listen_addresses=127.0.0.1 -c fsync=off`, "-l", logFile, "-w", "start"], quiet);
  if (start.status !== 0) fail(`PostgreSQL did not start, see ${logFile}`);
}

function run(label, command, commandArgs, env) {
  log(label);
  const result = spawnSync(command, commandArgs, { cwd: root, env, stdio: "inherit", shell: isWin });
  if (result.status !== 0) fail(`${label} failed`);
}

async function main() {
  const bin = args.has("--external") ? null : ensureTools();

  if (args.has("--stop")) {
    if (bin) stopPostgres(bin);
    log("stopped");
    return;
  }

  const envFile = path.join(root, ".env.local");
  if (!existsSync(envFile)) {
    copyFileSync(path.join(root, ".env.local.example"), envFile);
    log("created .env.local from .env.local.example (fake values only)");
  }
  const fileEnv = parseEnvFile(envFile);
  let host = "";
  try {
    host = new URL(fileEnv.DATABASE_URL ?? "").hostname;
  } catch {
    /* handled below */
  }
  if (!["localhost", "127.0.0.1", "[::1]", "::1"].includes(host)) fail("DATABASE_URL in .env.local must point at localhost/127.0.0.1. Refusing to continue.");
  if (/live|prod/i.test(`${fileEnv.STRIPE_SECRET_KEY ?? ""} ${fileEnv.NEXT_PUBLIC_APP_URL ?? ""}`) || /^sk_live/.test(fileEnv.STRIPE_SECRET_KEY ?? "")) {
    fail(".env.local looks like it holds a live Stripe key or a production URL. Refusing to continue.");
  }
  // Explicit env for every child: .env.local wins over anything exported in the shell.
  const env = { ...process.env, ...fileEnv, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1" };
  // Migrations connect through DATABASE_URL_UNPOOLED (prisma/schema.prisma): an old .env.local without it must not leave
  // the one exported in the shell (possibly production) in place.
  env.DATABASE_URL_UNPOOLED = fileEnv.DATABASE_URL_UNPOOLED || fileEnv.DATABASE_URL;
  let unpooledHost = "";
  try {
    unpooledHost = new URL(env.DATABASE_URL_UNPOOLED).hostname;
  } catch {
    /* handled below */
  }
  if (!["localhost", "127.0.0.1", "[::1]", "::1"].includes(unpooledHost)) fail("DATABASE_URL_UNPOOLED in .env.local must point at localhost/127.0.0.1. Refusing to continue.");
  const port = Number(env.PORT || 3000);

  let stopping = false;
  let devServer = null;
  const shutdown = (code = 0) => {
    if (stopping) return;
    stopping = true;
    if (devServer?.pid) {
      if (isWin) spawnSync("taskkill", ["/pid", String(devServer.pid), "/T", "/F"], quiet);
      else devServer.kill("SIGTERM");
    }
    if (bin) {
      log("stopping PostgreSQL");
      stopPostgres(bin);
    }
    process.exit(code);
  };
  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));

  if (bin) await startPostgres(bin);
  try {
    const prismaBin = path.join("node_modules", ".bin", "prisma");
    run("prisma migrate deploy (creates the database when missing)", prismaBin, ["migrate", "deploy"], env);
    run("seed (3 accounts, 6 videos, Premium pass)", path.join("node_modules", ".bin", "tsx"), ["scripts/dev/seed-local-premium.ts"], env);
  } catch (error) {
    console.error(error);
    shutdown(1);
  }

  if (args.has("--db-only")) {
    log(`database ready: ${fileEnv.DATABASE_URL}. Ctrl+C stops it.`);
    setInterval(() => {}, 1 << 30);
    return;
  }
  if (await portOpen(port)) {
    log(`port ${port} is already taken by another process`);
    shutdown(1);
  }
  log(`starting next dev on http://localhost:${port}  (accounts: see .env.local; sign in at /)`);
  devServer = spawn(process.execPath, [path.join("node_modules", "next", "dist", "bin", "next"), "dev", "-p", String(port), ...(env.LOCAL_NEXT_ARGS ? env.LOCAL_NEXT_ARGS.split(/\s+/).filter(Boolean) : [])], { cwd: root, env, stdio: "inherit" });
  devServer.on("exit", (code) => shutdown(code ?? 0));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
