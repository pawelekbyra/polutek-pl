/** @vitest-environment jsdom */

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidebarTipGate } from "@/app/components/channel/SidebarTipGate";

afterEach(cleanup);

describe("SidebarTipGate card", () => {
  it("is a separate card with the heading, an amount field defaulting to 10 and the amber button; no checkbox, no legal line", () => {
    render(<SidebarTipGate language="pl" onStart={vi.fn()} />);
    const gate = screen.getByTestId("sidebar-tip-gate");
    expect(gate.tagName).toBe("SECTION");
    expect(gate.querySelector("h3")?.textContent).toBe("Bramka napiwkowa");
    expect(screen.getByRole("button", { name: "Wyślij napiwek" })).toBeTruthy();
    expect(gate.querySelector('input[type="checkbox"], [role="checkbox"], a')).toBeNull();
    expect(gate.textContent).not.toContain("akceptujesz");
    expect((screen.getByTestId("sidebar-tip-amount") as HTMLInputElement).value).toBe("10");
  });

  it("starts the tip with the typed amount and currency", () => {
    const onStart = vi.fn();
    render(<SidebarTipGate language="pl" onStart={onStart} />);
    fireEvent.change(screen.getByTestId("sidebar-tip-amount"), { target: { value: "25,5" } });
    fireEvent.click(screen.getByTestId("sidebar-tip-submit"));
    expect(onStart).toHaveBeenCalledWith(25.5, "PLN");
  });

  it("shows a short inline error, without a printed minimum, for an invalid amount", () => {
    const onStart = vi.fn();
    render(<SidebarTipGate language="pl" onStart={onStart} />);
    for (const bad of ["", "abc", "1"]) {
      fireEvent.change(screen.getByTestId("sidebar-tip-amount"), { target: { value: bad } });
      fireEvent.click(screen.getByTestId("sidebar-tip-submit"));
      expect(screen.getByRole("alert").textContent).not.toMatch(/\d/);
    }
    expect(onStart).not.toHaveBeenCalled();
  });

  it("with tips off, a click shows a calm note and starts nothing", () => {
    const onStart = vi.fn();
    render(<SidebarTipGate language="pl" onStart={onStart} tipsOff />);
    fireEvent.click(screen.getByTestId("sidebar-tip-submit"));
    const note = screen.getByTestId("sidebar-tip-soon");
    expect(note.textContent).toBe("Napiwki ruszą wraz ze startem sprzedaży.");
    expect(note.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onStart).not.toHaveBeenCalled();
  });
});
