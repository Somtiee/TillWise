import { describe, expect, it } from "vitest";
import { formatQuantity, lineTotal, money, parseAmount, parseQuantity } from "@/core/money";

describe("money", () => {
  it("parses decimals exactly", () => {
    expect(parseAmount("1500.50", "NGN")).toBe(150050);
    expect(parseAmount("0.1", "USD")).toBe(10);
    expect(parseAmount("1.10", "USD")).toBe(110);
    expect(parseAmount("500", "JPY")).toBe(500);
    expect(parseAmount("1.250", "KWD")).toBe(1250);
  });

  it("refuses precision the currency does not have", () => {
    expect(() => parseAmount("1.005", "USD")).toThrow(/2 decimal/);
    expect(() => parseAmount("1.5", "JPY")).toThrow(/0 decimal/);
  });

  it("rounds a line half up, without floating point", () => {
    expect(lineTotal(1500, 1001)).toBe(1502); // 1.5 × 10.01 = 15.015
    expect(lineTotal(333, 100)).toBe(33);
    expect(lineTotal(1_000, 8_999_999_999_999_99)).toBe(8_999_999_999_999_99);
  });

  it("refuses totals beyond exact integer range", () => {
    expect(() => lineTotal(999_999_999_999, 99_999_999_999)).toThrow(/too large/);
  });

  it("formats for people", () => {
    expect(money(150050, "NGN").display).toBe("₦1,500.50");
    expect(money(-5, "USD").display).toBe("-$0.05");
    expect(formatQuantity(parseQuantity("10"))).toBe("10");
    expect(formatQuantity(parseQuantity("2.50"))).toBe("2.5");
    expect(formatQuantity(0)).toBe("0");
  });
});
