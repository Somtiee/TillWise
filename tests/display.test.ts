import { describe, expect, it } from "vitest";
import { catalogueFilters } from "@/app/filters";
import { changePercent, firstWeekday, monthOf, periodOf, sameDaysBefore } from "@/app/period";
import { toCsv } from "@/core/csv";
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

describe("periods", () => {
  const at = (period: string, more = {}) => {
    const { from, to } = periodOf({ period, ...more }, "2027-01-02", 1);
    return `${from} ${to}`;
  };
  it("covers each preset, across a new year", () => {
    expect(at("today")).toBe("2027-01-02 2027-01-02");
    expect(at("yesterday")).toBe("2027-01-01 2027-01-01");
    expect(at("week")).toBe("2026-12-28 2027-01-02");
    expect(at("month")).toBe("2027-01-01 2027-01-02");
    expect(at("last-month")).toBe("2026-12-01 2026-12-31");
  });
  it("takes chosen dates, and falls back to this month when they make no sense", () => {
    expect(at("custom", { from: "2026-11-05", to: "2026-11-09" })).toBe("2026-11-05 2026-11-09");
    expect(at("custom", { from: "2026-11-09", to: "2026-11-05" })).toBe("2027-01-01 2027-01-02");
    expect(at("custom", { from: "2026-02-31x", to: "';drop" })).toBe("2027-01-01 2027-01-02");
  });
  it("starts the week where the business's country does", () => {
    expect([firstWeekday("NG"), firstWeekday("US")]).toEqual([1, 7]);
    expect(periodOf({ period: "week" }, "2027-01-03", 7).from).toBe("2027-01-03");
  });
});

describe("spreadsheet export", () => {
  it("quotes what needs quoting and keeps currency signs readable in Excel", () => {
    expect(toCsv([["Name", "Price"], ['Rice, "long"', "₦1"]])).toBe('\uFEFFName,Price\r\n"Rice, ""long""",₦1\r\n');
  });
  it("never lets a name run as a formula, and leaves negative numbers as numbers", () => {
    expect(toCsv([["=1+1", "@SUM(A1)", "+cmd", "-2.5", null]])).toBe("\uFEFF'=1+1,'@SUM(A1),'+cmd,-2.5,\r\n");
  });
});

it("ignores catalogue filters it does not know", () => {
  expect(JSON.stringify(catalogueFilters({ show: "everything", sort: "random", status: "gone" }))).not.toMatch(/everything|random|gone/);
});
