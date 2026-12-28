import { describe, expect, it } from "vitest";
import { buildUpNext, pickUpNext } from "@/app/components/channel/up-next";

const film = (id: string, tier = "PUBLIC") => ({ id, slug: id, title: id, tier, thumbnailUrl: `/${id}.jpg` }) as never;
const layout = (free: unknown[], logged: unknown[] = []) =>
  ({ sections: [{ type: "FREE", items: free }, { type: "LOGGED_IN", items: logged }] }) as never;

describe("the next film on the end screen", () => {
  it("follows the list the viewer sees and goes round to the top", () => {
    const list = layout([film("a"), film("b")], [film("c", "LOGGED_IN")]);
    expect(pickUpNext({ layout: list, fallback: [], selectedId: "b" })?.id).toBe("c");
    expect(pickUpNext({ layout: list, fallback: [], selectedId: "c" })?.id).toBe("a");
  });

  it("offers nothing when there is no other film", () => {
    expect(pickUpNext({ layout: layout([film("a")]), fallback: [], selectedId: "a" })).toBeNull();
  });

  it("shows the sign-in wall to a guest and opens the film on a press", () => {
    const opened: string[] = [];
    const input = { layout: layout([film("a")], [film("c", "LOGGED_IN")]), fallback: [], selectedId: "a", queue: null, language: "pl" as const, open: (v: { videoId: string }) => opened.push(v.videoId) };
    expect(buildUpNext({ ...input, signedIn: true })?.wall).toBeNull();
    const guest = buildUpNext({ ...input, signedIn: false });
    expect(guest?.wall).toBe("login");
    guest?.onSelect();
    expect(opened).toEqual(["c"]);
  });
});
