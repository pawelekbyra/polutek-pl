import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getAuthorBadge } from "@/app/components/comments/types";
import { CREATOR_AVATAR_RING, isRoleBadgeKind, pickRoleBadge, roleRingClass, ROLE_RING_COLOR } from "@/lib/role-badge";
import { roleLabel } from "@/lib/role-label";
import { txFor } from "./i18n/mock-language";

describe("shared role rule (comments and top bar)", () => {
  it("Creator beats VIP beats Base, always exactly one role", () => {
    expect(pickRoleBadge({ isCreator: true, isVip: true, isBase: true })).toBe("AUTHOR");
    expect(pickRoleBadge({ isCreator: false, isVip: true, isBase: true })).toBe("VIP");
    expect(pickRoleBadge({ isCreator: false, isVip: false, isBase: true })).toBe("BASE");
    expect(pickRoleBadge({ isCreator: false, isVip: false, isBase: false })).toBeNull();
  });

  it("the comment section uses the same rule", () => {
    const author = (badges: Array<"ADMIN" | "AUTHOR" | "VIP" | "BASE">) => ({ id: "a", displayName: "A", username: null, imageUrl: null, badges });
    expect(getAuthorBadge(author(["ADMIN", "AUTHOR", "VIP"]))).toBe("AUTHOR");
    expect(getAuthorBadge(author(["VIP"]))).toBe("VIP");
    expect(getAuthorBadge(author(["BASE"]))).toBe("BASE");
    expect(getAuthorBadge(author([]))).toBeNull();
  });

  it("VIP and BASE rings share one width and offset and differ only in colour; the Creator ring is its own box-shadow class", () => {
    expect(ROLE_RING_COLOR).toEqual({
      AUTHOR: "role-ring-author",
      VIP: "ring-[var(--chan-amber-bright)]",
      BASE: "ring-[var(--chan-muted)]",
    });
    for (const kind of ["VIP", "BASE"] as const) {
      expect(roleRingClass(kind)).toContain("ring-2 ring-offset-2 ring-offset-[var(--chan-card)]");
    }
    expect(roleRingClass("AUTHOR")).toBe("border-transparent role-ring-author");
    expect(roleRingClass("AUTHOR")).not.toContain("ring-2");
    // the photo reaches the ring for everyone; the Creator has its own rule for it
    for (const kind of ["VIP", "BASE"] as const) expect(roleRingClass(kind)).toContain("role-ring-fill");
  });

  it("the role-ring-author class keeps the card-colour gap, the Subscribe-blue glow and the 135deg near-black gradient ring (plain hex/rgba)", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    const rule = css.match(/\.role-ring-author\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("0 0 0 2px var(--chan-card, #ffffff)");
    expect(rule).toContain("0.75px 1.25px 3.75px 5px rgba(37, 99, 235, 0.95)");
    expect(css.match(/\.role-ring-author-lg\s*\{([^}]*)\}/)?.[1]).toContain("2.5px 3.75px 11.25px 5px rgba(37, 99, 235, 0.95)");
    expect(rule).toContain("overflow: visible !important");
    expect(rule).toContain("border-width: 0 !important");
    const ring = css.match(/\.role-ring-author::before\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(ring).toContain("inset: -5px");
    expect(ring).toContain("linear-gradient(135deg, #050505, #2b2f38)");
    expect(ring).toContain("-webkit-mask-image: radial-gradient(farthest-side, transparent calc(100% - 2.5px)");
    expect(rule + ring).not.toContain("color-mix");
  });

  it("a channel avatar gets the very same Creator ring as the Creator role ring, border kept", () => {
    expect(CREATOR_AVATAR_RING).toBe(ROLE_RING_COLOR.AUTHOR);
    expect(CREATOR_AVATAR_RING).not.toContain("ring-2");
    expect(CREATOR_AVATAR_RING).not.toContain("border-transparent");
    expect(roleRingClass("AUTHOR")).toContain(CREATOR_AVATAR_RING);
  });

  it("validates a role coming from the network", () => {
    expect(isRoleBadgeKind("VIP")).toBe(true);
    expect(isRoleBadgeKind("ADMIN")).toBe(false);
    expect(isRoleBadgeKind(undefined)).toBe(false);
  });

  it("names the roles with the comment badge texts", () => {
    expect(roleLabel("AUTHOR", txFor("pl"))).toBe("Twórca");
    expect(roleLabel("VIP", txFor("pl"))).toBe("Użytkownik VIP");
    expect(roleLabel("BASE", txFor("pl"))).toBe("Normik");
    expect(roleLabel("BASE", txFor("en"))).toBe("Base");
  });
});
