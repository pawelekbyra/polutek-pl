/** @vitest-environment jsdom */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PlayerWatermark } from "@/app/components/player/PlayerWatermark";
import { SHOW_PLAYER_WATERMARK } from "@/lib/brand";

afterEach(cleanup);

describe("the address overlay in the player is off (owner 2026-12-18)", () => {
  it("is switched off in lib/brand.ts and renders nothing", () => {
    expect(SHOW_PLAYER_WATERMARK).toBe(false);
    const view = render(<PlayerWatermark />);
    expect(view.container.innerHTML).toBe("");
    expect(view.queryByTestId("player-watermark")).toBeNull();
  });
});
