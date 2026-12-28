/**
 * The arithmetic of sales, returns and stock cost. Pure integer functions, used by the server to record and by the
 * browser to preview, so what someone sees before pressing the button is what gets written.
 *
 * Cost method: weighted average. A product carries the average cost of one unit on the shelf. Receiving stock at a
 * new price moves that average; selling never does. Each sale line keeps the cost it had on the day, so past profit
 * stays put whatever happens to the product later.
 */
import { AppError } from "./errors";
import { allocate, lineTotal, safeInteger, share } from "./money";

export interface TaxLine {
  name: string;
  /** Thousandths of a percent. Absent when the amount was typed in instead of worked out from a rate. */
  rateMilli?: number;
  amountMinor: number;
}

export interface SaleTotals {
  subtotalMinor: number;
  discountMinor: number;
  taxLines: TaxLine[];
  taxMinor: number;
  totalMinor: number;
}

const add = (values: readonly number[]) => safeInteger(values.reduce((sum, value) => sum + value, 0));

/** Subtotal, less the discount, plus each tax worked out on what is left. */
export function saleTotals(input: {
  lines: readonly { quantityMilli: number; unitPriceMinor: number }[];
  discountMinor: number;
  taxRates: readonly { name: string; rateMilli: number }[];
  /** A tax amount someone typed in, for a business that has not set up its rates. */
  typedTaxMinor?: number;
}): SaleTotals {
  const subtotalMinor = add(input.lines.map((line) => lineTotal(line.quantityMilli, line.unitPriceMinor)));
  const { discountMinor } = input;
  if (discountMinor > subtotalMinor) throw new AppError("invalid", "The discount is more than the subtotal");
  const base = subtotalMinor - discountMinor;
  const taxLines: TaxLine[] = input.taxRates.map(({ name, rateMilli }) => ({ name, rateMilli, amountMinor: share(base, rateMilli, 100_000) }));
  if (input.typedTaxMinor) taxLines.push({ name: "Tax", amountMinor: input.typedTaxMinor });
  const taxMinor = add(taxLines.map((line) => line.amountMinor));
  return { subtotalMinor, discountMinor, taxLines, taxMinor, totalMinor: safeInteger(base + taxMinor) };
}

export interface SoldLine {
  id: string;
  quantityMilli: number;
  lineTotalMinor: number;
  lineCostMinor: number;
}
/** What has already come back from one sale line. */
export interface ReturnedSoFar {
  quantityMilli: number;
  netMinor: number;
  taxMinor: number;
}
export interface ReturnRequest {
  id: string;
  quantityMilli: number;
  restock: boolean;
}

/**
 * Values goods being returned at what the customer really paid: each line bears its share of the sale's discount and
 * tax. Working from running totals means that returning everything, in any number of goes, gives back exactly the sale.
 */
export function returnValue(
  sale: { discountMinor: number; taxMinor: number },
  sold: readonly SoldLine[],
  returned: ReadonlyMap<string, ReturnedSoFar>,
  request: readonly ReturnRequest[],
) {
  const discounts = allocate(sale.discountMinor, sold.map((line) => line.lineTotalMinor));
  const nets = sold.map((line, index) => line.lineTotalMinor - discounts[index]!);
  const taxes = allocate(sale.taxMinor, nets);
  const items = request.map((item) => {
    const index = sold.findIndex((line) => line.id === item.id);
    if (index < 0) throw new AppError("not_found", "That item is not part of this sale");
    const line = sold[index]!;
    const before = returned.get(item.id) ?? { quantityMilli: 0, netMinor: 0, taxMinor: 0 };
    const quantity = before.quantityMilli + item.quantityMilli;
    if (quantity > line.quantityMilli) throw new AppError("conflict", "More is being returned than was sold");
    return {
      saleItemId: item.id,
      quantityMilli: item.quantityMilli,
      restocked: item.restock,
      netMinor: share(nets[index]!, quantity, line.quantityMilli) - before.netMinor,
      taxMinor: share(taxes[index]!, quantity, line.quantityMilli) - before.taxMinor,
      // Goods that can't be sold again stay a cost of the sale.
      costMinor: item.restock ? share(line.lineCostMinor, item.quantityMilli, line.quantityMilli) : 0,
    };
  });
  const netMinor = add(items.map((item) => item.netMinor));
  const taxMinor = add(items.map((item) => item.taxMinor));
  return { items, netMinor, taxMinor, totalMinor: netMinor + taxMinor, costMinor: add(items.map((item) => item.costMinor)) };
}

/** Money the customer has paid beyond what the sale is still worth after a return. */
export const refundDue = (sale: { totalMinor: number; returnedMinor: number; paidMinor: number; refundedMinor: number }, returnMinor: number) =>
  Math.max(0, sale.paidMinor - sale.refundedMinor - (sale.totalMinor - sale.returnedMinor - returnMinor));

/**
 * Average cost of one unit after stock arrives (positive quantity) or an arrival is reversed (negative). Falls back to
 * the incoming or current cost when the shelf was empty, or recorded below zero, and there is nothing to average.
 */
export function averageCost(onHandMilli: number, costMinor: number, quantityMilli: number, unitCostMinor: number): number {
  const after = onHandMilli + quantityMilli;
  if (quantityMilli > 0 && onHandMilli <= 0) return unitCostMinor;
  if (after <= 0) return costMinor;
  const value = BigInt(onHandMilli) * BigInt(costMinor) + BigInt(quantityMilli) * BigInt(unitCostMinor);
  if (value < 0n) return costMinor;
  return safeInteger((value * 2n + BigInt(after)) / (2n * BigInt(after)));
}
