import { describe, expect, it } from "vitest";
import { allocate, parseRate, share } from "@/core/money";
import { averageCost, refundDue, returnValue, type ReturnedSoFar, saleTotals } from "@/core/sale-math";

describe("sale totals", () => {
  it("is subtotal, less discount, plus configured taxes on what is left", () => {
    const totals = saleTotals({
      lines: [{ quantityMilli: 2_000, unitPriceMinor: 1_500_00 }, { quantityMilli: 1_500, unitPriceMinor: 999 }],
      discountMinor: 200_00,
      taxRates: [{ name: "VAT", rateMilli: parseRate("7.5") }, { name: "Levy", rateMilli: parseRate("1") }],
    });
    expect(totals).toEqual({
      subtotalMinor: 3_014_99, // 3000.00 + 14.985 rounded half up
      discountMinor: 200_00,
      taxLines: [{ name: "VAT", rateMilli: 7500, amountMinor: 211_12 }, { name: "Levy", rateMilli: 1000, amountMinor: 28_15 }],
      taxMinor: 239_27,
      totalMinor: 3_054_26,
    });
  });

  it("adds no tax unless the business set one up, and refuses a discount above the subtotal", () => {
    const lines = [{ quantityMilli: 1_000, unitPriceMinor: 100 }];
    expect(saleTotals({ lines, discountMinor: 0, taxRates: [] })).toMatchObject({ taxMinor: 0, totalMinor: 100 });
    expect(() => saleTotals({ lines, discountMinor: 101, taxRates: [] })).toThrow(/discount is more/);
  });
});

describe("splitting amounts", () => {
  it("never loses or invents a unit", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([33, 34, 33]);
    expect(allocate(5, [0, 0])).toEqual([0, 0]);
    expect(share(1, 1, 2)).toBe(1);
    for (let run = 0; run < 200; run++) {
      const weights = Array.from({ length: 1 + (run % 7) }, (_, index) => 1 + ((run * 7919 + index * 104729) % 9973));
      expect(allocate(run * 31 + 7, weights).reduce((a, b) => a + b, 0)).toBe(run * 31 + 7);
    }
  });
});

describe("returns", () => {
  const sale = { discountMinor: 100, taxMinor: 77 };
  const sold = [
    { id: "a", quantityMilli: 3_000, lineTotalMinor: 1_000, lineCostMinor: 700 },
    { id: "b", quantityMilli: 1_000, lineTotalMinor: 333, lineCostMinor: 100 },
  ];

  it("gives back exactly the sale's total when everything comes back, however many goes it takes", () => {
    const soFar = new Map<string, ReturnedSoFar>();
    let total = 0;
    for (const [id, quantityMilli] of [["a", 1_000], ["b", 500], ["a", 1_000], ["a", 1_000], ["b", 500]] as const) {
      const value = returnValue(sale, sold, soFar, [{ id, quantityMilli, restock: true }]);
      const [item] = value.items;
      const before = soFar.get(id) ?? { quantityMilli: 0, netMinor: 0, taxMinor: 0 };
      soFar.set(id, { quantityMilli: before.quantityMilli + quantityMilli, netMinor: before.netMinor + item!.netMinor, taxMinor: before.taxMinor + item!.taxMinor });
      total += value.totalMinor;
    }
    expect(total).toBe(1_333 - 100 + 77);
    expect(() => returnValue(sale, sold, soFar, [{ id: "a", quantityMilli: 1, restock: true }])).toThrow(/More is being returned/);
  });

  it("only takes cost off when the goods can be sold again", () => {
    const [kept, lost] = [true, false].map((restock) => returnValue(sale, sold, new Map(), [{ id: "b", quantityMilli: 1_000, restock }]).costMinor);
    expect([kept, lost]).toEqual([100, 0]);
  });

  it("refunds only what was paid beyond the sale's new worth", () => {
    const at = (paidMinor: number, refundedMinor = 0, returnedMinor = 0) => refundDue({ totalMinor: 1_000, returnedMinor, paidMinor, refundedMinor }, 400);
    expect([at(1_000), at(800), at(600), at(0), at(1_000, 100, 100)]).toEqual([400, 200, 0, 0, 400]);
  });
});

describe("average cost", () => {
  it("weighs what is on the shelf against what arrives, and undoes it", () => {
    expect(averageCost(10_000, 1_000, 10_000, 2_000)).toBe(1_500);
    expect(averageCost(20_000, 1_500, -10_000, 2_000)).toBe(1_000);
    expect(averageCost(0, 1_000, 5_000, 2_000)).toBe(2_000);
    expect(averageCost(-3_000, 1_000, 5_000, 2_000)).toBe(2_000);
    expect(averageCost(5_000, 1_000, -5_000, 2_000)).toBe(1_000);
  });
});
