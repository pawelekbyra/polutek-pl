import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The browserslist in package.json is the machine-readable twin of the tier-2 column ("works correctly") in
// docs/operations/DEVICE-SUPPORT-POLICY.md. Changing the floor means changing both; this test fails otherwise.
// Tailwind's own CSS targets are hardcoded in @tailwindcss/node and are not governed by browserslist (see the policy, 1.1).
const ROOT = path.resolve(__dirname, "../../..");
const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { browserslist: string[] };

// Tier-2 minimum per browserslist engine.
const TIER2_FLOOR: Record<string, number[]> = {
  chrome: [100],
  and_chr: [100],
  edge: [100],
  firefox: [115],
  and_ff: [115],
  safari: [15, 4],
  ios_saf: [15, 4],
  samsung: [18],
};

function parseVersion(v: string): number[] {
  return v.split(".").map(Number);
}

function cmp(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function declaredMinima(): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const q of pkg.browserslist) {
    const m = /^([a-z_]+)\s*>=\s*([\d.]+)$/.exec(q.trim());
    if (!m) throw new Error(`browserslist entry "${q}" is not "<engine> >= <version>": extend this test deliberately`);
    out[m[1]] = parseVersion(m[2]);
  }
  return out;
}

describe("browserslist matches the device support policy (tier 2 floor)", () => {
  it("declares exactly the policy engines at exactly the tier-2 minimum", () => {
    const declared = declaredMinima();
    expect(Object.keys(declared).sort()).toEqual(
      [...Object.keys(TIER2_FLOOR), "opera"].sort(),
    );
    for (const [engine, floor] of Object.entries(TIER2_FLOOR)) {
      expect(cmp(declared[engine], floor), `${engine} floor`).toBe(0);
    }
    // Opera has no tier-2 row of its own: it follows Chromium (Opera 86 = Chromium 100).
    expect(declared.opera).toEqual([86]);
  });

  it("never drops iOS Safari below 15.4 (CSS @layer, hard floor for Tailwind 4)", () => {
    const d = declaredMinima();
    expect(cmp(d.ios_saf, [15, 4])).toBeGreaterThanOrEqual(0);
    expect(cmp(d.safari, [15, 4])).toBeGreaterThanOrEqual(0);
  });

  const docPath = path.join(ROOT, "docs/operations/DEVICE-SUPPORT-POLICY.md");
  // The policy doc lands via a separate PR; once it is on main this check is always active.
  it.skipIf(!existsSync(docPath))("policy table tier-2 column states the same minima", () => {
    const doc = readFileSync(docPath, "utf8");
    const rowCell = (label: RegExp): string => {
      const row = doc.split("\n").find((l) => l.startsWith("|") && label.test(l.split("|")[1] ?? ""));
      if (!row) throw new Error(`row ${label} missing in the policy tier table`);
      return row.split("|")[3] ?? "";
    };
    const first = (cell: string) => /(\d+(?:\.\d+)?)/.exec(cell.replace(/\*/g, ""))?.[1] ?? "";
    expect(parseVersion(first(rowCell(/^\s*Chrome \/ Edge/)))).toEqual(TIER2_FLOOR.chrome);
    expect(parseVersion(first(rowCell(/^\s*Firefox\s*$/)))).toEqual(TIER2_FLOOR.firefox);
    expect(parseVersion(first(rowCell(/^\s*Safari macOS/)))).toEqual(TIER2_FLOOR.safari);
    expect(parseVersion(first(rowCell(/^\s*Samsung Internet\s*$/)))).toEqual(TIER2_FLOOR.samsung);
  });
});
