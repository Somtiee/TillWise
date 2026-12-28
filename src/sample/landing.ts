/**
 * PRESENTATION DATA ONLY, for the public page. One invented shop on one invented day, shown only inside <SampleFrame>.
 *
 * Every figure is worked out here from the same few integers, so the scenes on the page always agree with each other.
 * Imported by the server page alone; the browser receives finished strings.
 */
import { money } from "@/core/money";

const naira = (major: number) => money(major * 100, "NGN");
const show = (major: number) => naira(major).display;

const morning = { sales: 312_500, cost: 241_300, expenses: 12_000, moneyIn: 262_500, owed: 84_000 };
const sale = { bags: 2, price: 78_000, cost: 69_500, paid: 100_000 };
const fuel = 18_000;

const saleTotal = sale.bags * sale.price;
const saleCost = sale.bags * sale.cost;
const credit = saleTotal - sale.paid;

function position(sold: boolean, fuelled: boolean) {
  const sales = morning.sales + (sold ? saleTotal : 0);
  const cost = morning.cost + (sold ? saleCost : 0);
  const expenses = morning.expenses + (fuelled ? fuel : 0);
  return {
    sales: show(sales),
    cost: show(cost),
    gross: show(sales - cost),
    expenses: show(expenses),
    net: show(sales - cost - expenses),
    moneyIn: show(morning.moneyIn + (sold ? sale.paid : 0)),
    owed: show(morning.owed + (sold ? credit : 0)),
    todayBar: sales / 5_000,
    rice: sold ? 9 : 11,
  };
}

export type Position = ReturnType<typeof position>;

const opening = position(false, false);
const afterSale = position(true, false);
const closing = position(true, true);

export const day = {
  shop: "Harbour Street Stores",
  /** One entry per beat of the hero scene. */
  beats: [
    { caption: "Mid-morning. The till is already adding up the day.", at: opening },
    { caption: "Nkechi buys two bags of rice and pays part of it.", at: afterSale },
    { caption: "Rice drops below its reorder level, so you hear about it.", at: afterSale },
    { caption: "The copilot drafts a fuel expense and waits for you.", at: afterSale },
    { caption: "You approve it. Only now does the profit change.", at: closing },
  ],
  /** Six earlier days, as a share of the tallest bar. */
  week: [58, 74, 46, 82, 66, 90],
  sale: { number: "Sale 148", customer: "Nkechi A.", item: "Rice 50kg, 2 bags", total: show(saleTotal), paid: show(sale.paid), credit: show(credit), profit: show(saleTotal - saleCost) },
  fuel: show(fuel),
  closing,
};
export type SampleDay = typeof day;

export const stock = [
  { name: "Rice 50kg", unit: "bags", left: 9, reorder: 10, full: 40 },
  { name: "Sugar 1kg", unit: "packs", left: 31, reorder: 24, full: 130 },
  { name: "Vegetable oil 5L", unit: "bottles", left: 88, reorder: 15, full: 130 },
  { name: "Brown beans", unit: "kg", left: 214, reorder: 40, full: 310 },
];

const debts = [
  { name: "Mrs Bello", owes: 52_000, since: "12 days" },
  { name: "Nkechi A.", owes: credit, since: "today" },
  { name: "Corner Canteen", owes: morning.owed - 52_000, since: "3 days" },
].sort((a, b) => b.owes - a.owes);
export const owing = debts.map((debt) => ({ name: debt.name, since: debt.since, owes: show(debt.owes), share: debt.owes / debts[0]!.owes }));

/** Ninety days of made-up trade: a weekly rhythm with a quiet Sunday, and rent on the first. */
export function cashDays() {
  const last = Date.UTC(2026, 10, 30);
  return Array.from({ length: 90 }, (_, index) => {
    const date = new Date(last - (89 - index) * 86_400_000);
    const weekday = date.getUTCDay();
    const wave = ((index * 37) % 23) * 6_500;
    const cashIn = weekday === 0 ? 0 : 140_000 + weekday * 21_000 + wave;
    const cashOut = (date.getUTCDate() === 1 ? 180_000 : 0) + (index % 4 === 1 ? 34_000 + ((index * 13) % 9) * 9_000 : 0);
    return { date: date.toISOString().slice(0, 10), cashIn: naira(cashIn), cashOut: naira(cashOut) };
  });
}

const month = { sales: 4_182_000, cost: 3_214_500, rent: 180_000, transport: 96_000, utilities: 74_500 };
const monthGross = month.sales - month.cost;
const held = [
  { name: "Rice 50kg", detail: "9 bags at ₦69,500", value: 9 * 69_500 },
  { name: "Vegetable oil 5L", detail: "88 bottles at ₦9,800", value: 88 * 9_800 },
  { name: "Brown beans", detail: "214 kg at ₦1,450", value: 214 * 1_450 },
  { name: "Sugar 1kg", detail: "31 packs at ₦1,350", value: 31 * 1_350 },
];
export const reports = [
  {
    name: "Monthly profit and loss",
    covers: "November 2026",
    why: "What you sold, what it cost and what was left.",
    lines: [
      { label: "Sales", value: show(month.sales) },
      { label: "Cost of goods", value: show(month.cost) },
      { label: "Gross profit", value: show(monthGross), strong: true },
      { label: "Rent", value: show(month.rent) },
      { label: "Transport", value: show(month.transport) },
      { label: "Utilities", value: show(month.utilities) },
    ],
    total: { label: "Net profit", value: show(monthGross - month.rent - month.transport - month.utilities) },
    bars: [52, 61, 48, 70, 66, 84],
  },
  {
    name: "Stock valuation",
    covers: "30 November 2026",
    why: "What is on the shelves, at what you paid for it.",
    lines: held.map((item) => ({ label: item.name, note: item.detail, value: show(item.value) })),
    total: { label: "Stock at cost", value: show(held.reduce((sum, item) => sum + item.value, 0)) },
    bars: [80, 74, 88, 69, 77, 62],
  },
  {
    name: "Customer statement",
    covers: "Mrs Bello, November",
    why: "Every sale and payment behind a balance, ready to send.",
    lines: [
      { label: "Sale 121", note: "4 Nov", value: show(71_500) },
      { label: "Payment, transfer", note: "9 Nov", value: `−${show(40_000)}` },
      { label: "Sale 137", note: "18 Nov", value: show(20_500) },
    ],
    total: { label: "Balance owed", value: show(71_500 - 40_000 + 20_500) },
    bars: [20, 72, 32, 32, 52, 52],
  },
];
export type SampleReport = (typeof reports)[number] & { lines: { label: string; value: string; note?: string; strong?: boolean }[] };

const invoice = [
  { item: "Rice 50kg", qty: 20, each: 69_500 },
  { item: "Brown beans, 25kg", qty: 4, each: 36_250 },
];
export const paper = {
  from: "Northgate Grains",
  number: "0412",
  due: "14 December",
  rows: invoice.map((row) => ({ item: row.item, qty: String(row.qty), total: show(row.qty * row.each) })),
  total: show(invoice.reduce((sum, row) => sum + row.qty * row.each, 0)),
};
