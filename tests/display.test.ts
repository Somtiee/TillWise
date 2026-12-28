import { describe, expect, it } from "vitest";
import { changePercent, monthOf, sameDaysBefore } from "@/app/period";
import { compactMoney, roundUp } from "@/components/charts/format";

describe("months", () => {
  it("runs from the first to today for the current month, and to the last day for earlier ones", () => {
    expect(monthOf(undefined, "2026-12-28")).toMatchObject({ from: "2026-12-01", to: "2026-12-28", previous: "2026-11", next: null });
    expect(monthOf("2024-02", "2026-12-28")).toMatchObject({ from: "2024-02-01", to: "2024-02-29", next: "2024-03", label: "February 2024" });
  });
  it("ignores future and malformed months", () => {
    for (const value of ["2027-01", "2026-13", "nope"]) expect(monthOf(value, "2026-12-28").key).toBe("2026-12");
  });
  it("compares with the same days, cut short by a shorter month and across a new year", () => {
    expect(sameDaysBefore(monthOf(undefined, "2026-12-28"))).toEqual({ from: "2026-11-01", to: "2026-11-28" });
    expect(sameDaysBefore(monthOf(undefined, "2026-03-31"))).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(sameDaysBefore(monthOf(undefined, "2027-01-15"))).toEqual({ from: "2026-12-01", to: "2026-12-15" });
  });
  it("gives no change when there was nothing before", () => {
    expect(changePercent(500, 0)).toBeNull();
    expect(changePercent(90, 100)).toBe(-10);
  });
});

describe("chart labels", () => {
  it("rounds the axis up to a clean number", () => {
    expect([0, 1, 1800, 2100, 26_000, 730_000].map(roundUp)).toEqual([0, 1, 2000, 2500, 50_000, 1_000_000]);
  });
  it("shortens money the same way everywhere", () => {
    expect(compactMoney(500_000_00, "NGN")).toBe("₦500K");
    expect(compactMoney(2_500_000_00, "USD")).toBe("$2.5M");
    expect(compactMoney(75_000, "UGX")).toContain("75K");
  });
});
