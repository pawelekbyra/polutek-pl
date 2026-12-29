import { describe, expect, it } from "vitest";
import { usedPart, withdrawalLastDay } from "@/lib/modules/payments/application/withdraw-premium.use-case";

const DAY = 86_400_000;
const start = new Date("2027-01-04T10:00:00Z");
const end = new Date(start.getTime() + 30 * DAY);
const at = (days: number) => usedPart({ amountMinor: 1499, periodStart: start, periodEnd: end, now: new Date(start.getTime() + days * DAY) });

describe("withdrawal from a Premium purchase", () => {
  it("charges only the full days used (the example of § 11: 6 days of 30)", () => {
    expect(at(6)).toEqual({ usedDays: 6, feeMinor: 300 });
    expect(at(5.9)).toEqual({ usedDays: 5, feeMinor: 250 });
  });

  it("charges nothing on the first day or for a period that has not started (an extension)", () => {
    expect(at(0.5).feeMinor).toBe(0);
    expect(at(-10).feeMinor).toBe(0);
  });

  it("never charges more than was paid", () => {
    expect(at(90)).toEqual({ usedDays: 30, feeMinor: 1499 });
  });

  it("gives 14 days after the purchase day, and moves a weekend deadline to Monday", () => {
    expect(withdrawalLastDay(new Date("2027-01-05T12:00:00Z"))).toBe("2027-01-19"); // Tuesday
    expect(withdrawalLastDay(new Date("2027-01-02T12:00:00Z"))).toBe("2027-01-18"); // 14th day is Saturday
    expect(withdrawalLastDay(new Date("2027-01-03T12:00:00Z"))).toBe("2027-01-18"); // 14th day is Sunday
  });
});
