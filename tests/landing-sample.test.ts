import { expect, it } from "vitest";
import { day, owing, reports } from "@/sample/landing";

const amount = (display: string) => Number(display.replace(/[^\d.−]/g, "").replace("−", "-"));
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

it("keeps the public page's sample figures consistent with each other", () => {
  for (const { at } of day.beats) {
    expect(amount(at.sales) - amount(at.cost)).toBe(amount(at.gross));
    expect(amount(at.gross) - amount(at.expenses)).toBe(amount(at.net));
  }
  expect(sum(owing.map((row) => amount(row.owes)))).toBe(amount(day.closing.owed));
  const [profit, stock, statement] = reports;
  expect(amount(profit!.lines[2]!.value) - sum(profit!.lines.slice(3).map((line) => amount(line.value)))).toBe(amount(profit!.total.value));
  expect(sum(stock!.lines.map((line) => amount(line.value)))).toBe(amount(stock!.total.value));
  expect(sum(statement!.lines.map((line) => amount(line.value)))).toBe(amount(statement!.total.value));
});
