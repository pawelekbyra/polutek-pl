/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { InAppBrowserNotice } from "@/app/components/auth/InAppBrowserNotice";
import { isInAppBrowser } from "@/app/components/auth/in-app-browser";
import { createTx } from "@/lib/i18n/ui";

const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const INSTAGRAM = `${IOS} Mobile/15E148 Instagram 350.0.0.0`;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("in-app browser", () => {
  it.each([
    INSTAGRAM,
    `${IOS} Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]`,
    "Mozilla/5.0 (Linux; Android 14; SM-S911B; wv) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
    `${IOS} musical_ly_36.0 BytedanceWebview/d8a21c6`,
  ])("recognises %s", (ua) => expect(isInAppBrowser(ua)).toBe(true));

  it.each([
    `${IOS} Version/18.1 Mobile/15E148 Safari/604.1`,
    `${IOS} CriOS/130.0 Mobile/15E148 Safari/604.1`,
    "Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36 OnlineShop/1.0",
  ])("leaves %s alone", (ua) => expect(isInAppBrowser(ua)).toBe(false));

  it("shows nothing in a regular browser", () => {
    render(<InAppBrowserNotice tx={createTx("pl")} />);
    expect(screen.queryByTestId("in-app-browser-notice")).toBeNull();
  });

  it("shows the address when the app blocks the clipboard", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(INSTAGRAM);
    render(<InAppBrowserNotice tx={createTx("pl")} />);
    fireEvent.click(screen.getByRole("button", { name: "Kopiuj link" }));
    expect(await screen.findByText(window.location.href)).toBeInTheDocument();
  });
});
