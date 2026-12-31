/**
 * Answers without a model. Each question is matched to one of the plans below, which calls the same tools a model would,
 * through the same checks, and puts the figures they return into a sentence. It is how the copilot works while no paid
 * provider is switched on, and the way out when one fails. It understands far fewer ways of asking than a model does, and
 * it says so instead of guessing.
 */
import { randomUUID } from "node:crypto";
import type { Ctx } from "@/core/context";
import { hasRole } from "@/core/context";
import type { Outcome } from "@/core/operations";
import { evidenceFor, signed } from "./evidence";
import type { TurnEvent } from "./events";
import { type EvidenceCard, shortDate, showPeriod } from "./shown";
import { callTool } from "./tools";
import { amountIn, dayAhead, daysAfter, type Line, linesIn, methodIn, nameScore, nameWords, type Span, spanBefore, spanIn, thisMonth, todayFor, withDigits } from "./understand";

/** Tool results come back untyped. Each plan reads the fields of the one query it called. */
type Any = any;

export interface Reply {
  text: string;
  /** "test" is a question back or a fixed reply. "records" is an answer. */
  engine: "records" | "test";
  suggestions?: string[];
}
type Step<Result> = AsyncGenerator<TurnEvent, Result>;
type Plan = (s: Session) => Step<Reply>;

interface Session {
  ctx: Ctx;
  /** As typed, without the closing punctuation. */
  text: string;
  lower: string;
  used: Set<string>;
}

/** A tool said no, in words meant for the person. */
class Refused extends Error {}

const records = (text: string, suggestions?: string[]): Reply => ({ text, engine: "records", suggestions });
const ask = (text: string, suggestions: string[] = []): Reply => ({ text, engine: "test", suggestions });

async function* use(s: Session, name: string, input: object, card: boolean | ((value: Any) => EvidenceCard | null) = true): Step<Any> {
  const id = randomUUID();
  // A look-up made of several searches is one step to the reader.
  const show = !s.used.has(name);
  s.used.add(name);
  if (show) yield { type: "tool", id, name, state: "running" };
  const result = await callTool(s.ctx, { id, name, input });
  if (show || !result.ok) yield { type: "tool", id, name, state: result.ok ? "done" : "failed" };
  if (!result.ok) throw new Refused(result.message);
  const made = typeof card === "function" ? card(result.value) : card ? evidenceFor(s.ctx, name, input, result.value) : null;
  if (made) yield { type: "card", card: made };
  return result.value;
}

/** Files a change for a person to confirm. This never records anything itself. */
async function* propose(s: Session, name: string, input: object, lead = ""): Step<Reply> {
  const outcome = (yield* use(s, name, input, false)) as Outcome;
  if (outcome.status !== "pending_approval") throw new Error(`${name} ran without being confirmed`);
  yield { type: "approval", approval: { id: outcome.approvalId, summary: outcome.summary, level: outcome.level, preview: outcome.preview, requestedVia: "agent", requestedBy: "you", requestedByMe: true, canApprove: outcome.level === "confirm", canReject: true } };
  const wait = outcome.level === "owner" && s.ctx.role !== "owner" ? `It waits for the owner. ${outcome.reason}.` : "Nothing is recorded unless you confirm it below.";
  return records(`${lead ? `${lead} ` : ""}${wait}`);
}

const LISTS = {
  customer: { tool: "list_customers", all: "Which customer do you mean?" },
  supplier: { tool: "list_suppliers", all: "Which supplier do you mean?" },
  product: { tool: "list_products", all: "Which product do you mean?" },
} as const;
type Kind = keyof typeof LISTS;
interface Named { id: string; name: string; unit?: string; }

/** Records whose name best fits the words given: none, exactly one, or several that fit equally well. */
async function* named(s: Session, kind: Kind, words: string): Step<Named[]> {
  const found = new Map<string, Named>();
  for (const word of nameWords(words)) {
    for (const search of new Set([word, word.replace(/s$/, "")])) {
      for (const row of (yield* use(s, LISTS[kind].tool, { search, limit: 50 }, false)) as Named[]) found.set(row.id, row);
      if (found.size) break;
    }
  }
  const scored = [...found.values()].map((row) => ({ row, score: nameScore(row.name, words) })).filter(({ score }) => score > 0);
  const best = Math.max(0, ...scored.map(({ score }) => score));
  return scored.filter(({ score }) => score === best).map(({ row }) => row).slice(0, 6);
}

/** Exactly one record, or the question that settles which. `again` writes the sentence to send once it is settled. */
async function* one(s: Session, kind: Kind, words: string, again: (name: string) => string): Step<Named | Reply> {
  const rows = yield* named(s, kind, words);
  if (rows.length === 1) return rows[0]!;
  if (rows.length) return ask(LISTS[kind].all, rows.map((row) => again(row.name)));
  const some = ((yield* use(s, LISTS[kind].tool, { limit: 5 }, false)) as Named[]).map((row) => again(row.name));
  const about = nameWords(words).join(" ");
  return ask(some.length ? `${about ? `I can't find a ${kind} called "${about}". ` : ""}${LISTS[kind].all}` : `There are no ${kind}s on file yet.`, some);
}
const isReply = (value: Named | Reply): value is Reply => "engine" in value;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const when = (span: Span) => span.label;
const Upper = (text: string) => text[0]!.toUpperCase() + text.slice(1);
const range = ({ from, to }: Span) => ({ from, to });
const periodOr = (s: Session) => spanIn(s.ctx, s.text) ?? thisMonth(s.ctx);
const ledger = (type: string, span: Span) => `/transactions?type=${type}&period=custom&from=${span.from}&to=${span.to}`;

// ── Money ────────────────────────────────────────────────────────────────────

async function* salesPlan(s: Session): Step<Reply> {
  const span = periodOr(s);
  if (/\b(best|worst|busiest) day\b/.test(s.lower)) {
    const best = ((yield* use(s, "daily_totals", range(span))) as Any[]).reduce((top, day) => (day.revenue.minor > (top?.revenue.minor ?? 0) ? day : top), null);
    return records(best ? `Your best day ${when(span)} was ${shortDate(best.date)}, with net sales of **${best.revenue.display}**.` : `There were no sales ${when(span)}.`);
  }
  const v = yield* use(s, "business_summary", range(span), (total) => ({
    title: "Sales", period: range(span),
    figures: [{ label: "Net sales", value: total.revenue.display, strong: true }, { label: "Sales before discounts", value: total.grossSales.display }, { label: "Discounts", value: total.discounts.display }, { label: "Goods returned", value: total.returns.display }, { label: "Money received", value: total.cashIn.display, note: "includes payments for earlier sales" }],
    notes: ["Net sales are after discounts and returns and before tax. A sale counts on its day, paid or not."], link: { label: "See the sales", href: ledger("sale", span) },
  }));
  if (!v.salesCount) return records(`There are no sales recorded ${when(span)}.`, ["What are my sales this month?", "Which products sold best this month?"]);
  return records(`${Upper(when(span))} you made **${v.revenue.display}** in net sales from ${plural(v.salesCount, "sale")}. Money received in the same days was ${v.cashIn.display}, which can include payments for earlier sales.`, ["Which products sold best this month?", "How does this month compare with last month?"]);
}

async function* expensesPlan(s: Session): Step<Reply> {
  const span = periodOr(s);
  const biggest = /\b(biggest|largest|top|main|highest|most)\b/.test(s.lower);
  const v = yield* use(s, "business_summary", range(span), (total) => ({
    title: "Expenses by category", period: range(span), figures: [{ label: "All expenses", value: total.expenses.display, strong: true }],
    rows: total.expensesByCategory.map((row: Any) => ({ label: row.category, value: row.total.display })), empty: "No expenses were recorded.",
    notes: ["Running costs only. Paying a supplier for stock is not an expense: the stock becomes a cost when it is sold."], link: { label: "See the expenses", href: ledger("expense", span) },
  }));
  if (!v.expenses.minor) return records(`No expenses are recorded ${when(span)}.`);
  if (biggest) yield* use(s, "list_transactions", { ...range(span), types: ["expense"], status: "recorded", sort: "largest", pageSize: 5 }, (rows) => ({ ...evidenceFor(s.ctx, "list_transactions", range(span), rows)!, title: "Largest single expenses" }));
  const top = v.expensesByCategory.slice(0, 3).map((row: Any) => `${row.category.toLowerCase()} at ${row.total.display}`);
  return records(`You spent **${v.expenses.display}** ${when(span)}. The most went on ${listed(top)}.`, ["How does this month compare with last month?", "What is my estimated gross profit?"]);
}

async function* profitPlan(s: Session): Step<Reply> {
  const span = periodOr(s);
  const v = yield* use(s, "business_summary", range(span), (total) => ({
    title: "Estimated profit", period: range(span),
    figures: [{ label: "Net sales", value: total.revenue.display }, { label: "Cost of goods sold", value: total.costOfGoods.display }, { label: "Estimated gross profit", value: total.grossProfit.display, strong: true }, { label: "Expenses", value: total.expenses.display }, { label: "Stock written off", value: total.stockWrittenOff.display }, { label: "Estimated net profit", value: total.netProfit.display, strong: true }],
    notes: ["An estimate, from recorded sales and the average cost of what was sold. It is not the cash you hold.", `Customers still owe ${total.customersOweNow.display}, which is already counted in sales.`], link: { label: "Open finance", href: `/finance?period=custom&from=${span.from}&to=${span.to}` },
  }));
  return records(`Estimated gross profit ${when(span)} comes to **${v.grossProfit.display}**: net sales of ${v.revenue.display} less ${v.costOfGoods.display} for the goods sold. After expenses and stock written off, the estimated net profit is ${v.netProfit.display}.`, ["What is my current recorded cash position?", "What are my biggest operating expenses?"]);
}

async function* cashPlan(s: Session): Step<Reply> {
  const span = thisMonth(s.ctx);
  const accounts = (yield* use(s, "list_accounts", {})) as Any[];
  if (!accounts[0]?.balance) throw new Refused("This needs the manager role");
  const v = yield* use(s, "business_summary", range(span), false);
  return records(`You have **${v.cashHeldNow.display}** recorded in cash and bank right now, across ${plural(accounts.length, "account")}. That is recorded cash, not profit: customers still owe you ${v.customersOweNow.display} and you owe suppliers ${v.suppliersOwedNow.display}, and neither is in the figure.`, ["Who owes me money?", "Which supplier invoices are outstanding?"]);
}

async function* comparePlan(s: Session): Step<Reply> {
  // "this month with last month" is about this month. "last month with the one before" is about last month.
  const first = s.lower.split(/\b(?:with|to|and|than|versus|vs\.?|against|from|over)\b/)[0]!;
  const span = spanIn(s.ctx, first) ?? (/\bthis week\b|\blast week\b/.test(s.lower) ? spanIn(s.ctx, "this week")! : thisMonth(s.ctx));
  const v = yield* use(s, "compare_periods", { ...range(span), ...spanBefore(s.ctx, span) });
  const line = (key: string) => v.lines.find((row: Any) => row.key === key);
  const say = (key: string, word: string) => {
    const { now, change, changePercent } = line(key);
    return change.minor === 0 ? `${word} are the same at ${now.display}` : `${word} ${change.minor > 0 ? "rose" : "fell"} by ${change.display.replace(/^[-−]/, "")}${changePercent === null ? "" : ` (${Math.abs(changePercent)}%)`} to ${now.display}`;
  };
  return records(`Comparing ${showPeriod(v.period)} with ${showPeriod(v.before)}: ${say("revenue", "net sales")}, and ${say("expenses", "expenses")}. The estimated net profit is **${line("netProfit").now.display}**, against ${line("netProfit").before.display} before.`, ["What are my biggest operating expenses?", "Which products sold best this month?"]);
}

async function* overviewPlan(s: Session): Step<Reply> {
  if (!hasRole(s.ctx.role, "manager")) return yield* attentionPlan(s);
  const span = periodOr(s);
  const v = yield* use(s, "business_summary", range(span));
  const items = (yield* use(s, "needs_attention", {})) as Any[];
  return records(`${Upper(when(span))}, net sales are **${v.revenue.display}** from ${plural(v.salesCount, "sale")}, with an estimated net profit of ${v.netProfit.display} after ${v.expenses.display} of expenses. Recorded cash and bank stands at ${v.cashHeldNow.display}. ${items.length ? `${plural(items.length, "thing")} ${items.length === 1 ? "needs" : "need"} someone's attention.` : "Nothing is waiting for you."}`, ["How does this month compare with last month?", "Which products are running low?", "Who owes me money?"]);
}

async function* attentionPlan(s: Session): Step<Reply> {
  const items = (yield* use(s, "needs_attention", {})) as Any[];
  return records(items.length ? `${plural(items.length, "thing")} ${items.length === 1 ? "needs" : "need"} attention. The most pressing: ${items[0].title}, ${items[0].note[0].toLowerCase()}${items[0].note.slice(1)}.` : "Nothing needs you right now.");
}

// ── Stock ────────────────────────────────────────────────────────────────────

async function* lowPlan(s: Session): Step<Reply> {
  const rows = (yield* use(s, "list_products", { lowStockOnly: true, limit: 50 })) as Any[];
  if (!rows.length) return records("Nothing is at or below its reorder level.");
  return records(`**${plural(rows.length, "product")}** ${rows.length === 1 ? "is" : "are"} at or below the reorder level: ${listed(rows.slice(0, 4).map((row) => `${row.name} (${row.onHand} ${row.unit} left)`))}${rows.length > 4 ? ", and more below" : ""}.`, rows.slice(0, 2).map((row) => `Order 10 ${row.name}`));
}

async function* bestPlan(s: Session): Step<Reply> {
  const span = periodOr(s);
  const sort = /\bprofit/.test(s.lower) ? "profit" : /\b(quantity|units|most sold|moved most)\b/.test(s.lower) ? "quantity" : "sales";
  const v = yield* use(s, "product_performance", { ...range(span), sort, limit: 10 });
  const [top, second] = v.rows;
  if (!top) return records(`Nothing was sold ${when(span)}.`);
  const figure = (row: Any) => (sort === "profit" ? `${row.grossProfit.display} estimated gross profit` : sort === "quantity" ? `${row.quantity} ${row.unit}` : row.sales.display);
  return records(`**${top.name}** ${sort === "profit" ? "earned" : "sold"} the most ${when(span)}: ${figure(top)}.${second ? ` Next is ${second.name}, with ${figure(second)}.` : ""}`, ["Which products have not moved recently?", "Which products are running low?"]);
}

async function* slowPlan(s: Session): Step<Reply> {
  const asked = Number(/\b(\d{1,3})\s*days?\b/.exec(s.lower)?.[1] ?? (/\b(?:a|one|1) week\b/.test(s.lower) ? 7 : 30));
  const v = yield* use(s, "slow_products", { days: Math.min(Math.max(asked, 1), 365), limit: 20 });
  if (!v.total) return records(`Everything in stock has sold in the last ${v.days} days.`);
  return records(`**${plural(v.total, "product")}** in stock ${v.total === 1 ? "has" : "have"} not sold in the last ${v.days} days, with ${v.tiedUp.display} tied up in ${v.total === 1 ? "it" : "them"} at cost. The largest is ${v.rows[0].name}.`);
}

async function* valuePlan(s: Session): Step<Reply> {
  const v = yield* use(s, "stock_overview", {});
  if (!v.valueAtCost) throw new Refused("This needs the manager role");
  return records(`Your stock is worth **${v.valueAtCost.display}** at cost, or ${v.valueAtPrice.display} at your selling prices.`, ["Prepare an inventory valuation report", "Which products have not moved recently?"]);
}

async function* productPlan(s: Session, product: Named): Step<Reply> {
  const v = yield* use(s, "get_product", { productId: product.id });
  return records(`You have **${v.onHand} ${v.unit}** of ${v.name}, at ${v.price.display} a ${v.unit}.${v.lowStock ? " That is at or below its reorder level." : ""} ${v.soldLast30Days} ${v.unit} sold in the last 30 days.`);
}

async function* productsPlan(s: Session, products: Named[]): Step<Reply> {
  const rows = products as (Named & { onHand: string; unit: string })[];
  yield { type: "card", card: evidenceFor(s.ctx, "list_products", {}, rows)! };
  return records(`${plural(rows.length, "product")} match: ${listed(rows.slice(0, 4).map((row) => `${row.name} (${row.onHand} ${row.unit})`))}${rows.length > 4 ? ", and more below" : ""}.`, rows.slice(0, 3).map((row) => `How much ${row.name} is left?`));
}

// ── Customers and suppliers ──────────────────────────────────────────────────

async function* debtsPlan(s: Session): Step<Reply> {
  if (nameWords(s.text).length) {
    const rows = yield* named(s, "customer", s.text);
    if (rows.length === 1) return yield* customerPlan(s, rows[0]!);
    if (rows.length > 1) return ask("Which customer do you mean?", rows.map((row) => `How much does ${row.name} owe?`));
  }
  if (!hasRole(s.ctx.role, "manager")) {
    const rows = (yield* use(s, "list_customers", { owingOnly: true, limit: 50 })) as Any[];
    return records(rows.length ? `${plural(rows.length, "customer")} ${rows.length === 1 ? "owes" : "owe"} money. The largest is ${rows[0].name}, with ${rows[0].balance.display}.` : "No customer owes anything.");
  }
  const v = yield* use(s, "customer_debts", {});
  if (!v.rows.length) return records("No customer owes anything. Every sale is paid.");
  const names = [...new Set(v.rows.map((row: Any) => row.customer.name))] as string[];
  if (/\b(overdue|late|past due)\b/.test(s.lower) && !v.overdue.minor) return records(`Nothing is past due. ${plural(names.length, "customer")} still ${names.length === 1 ? "owes" : "owe"} ${v.total.display}, all within their payment terms.`);
  yield* use(s, "list_customers", { owingOnly: true, limit: 50 });
  return records(`**${plural(names.length, "customer")}** ${names.length === 1 ? "owes" : "owe"} you ${v.total.display}, and **${v.overdue.display}** of it is past due. ${v.rows[0].daysLate ? `The longest overdue is ${v.rows[0].customer.name}, ${plural(v.rows[0].daysLate, "day")} late on sale ${v.rows[0].number}.` : ""}`.trim(), names.slice(0, 2).map((name) => `Prepare a follow-up for ${name}`));
}

async function* customerPlan(s: Session, customer: Named): Step<Reply> {
  const span = spanIn(s.ctx, s.text) ?? { from: daysAfter(todayFor(s.ctx), -89), to: todayFor(s.ctx), label: "in the last 90 days" };
  const v = yield* use(s, "get_customer", { customerId: customer.id });
  const sales = (yield* use(s, "list_sales", { ...range(span), customerId: customer.id, limit: 20 }, (rows) => ({
    ...evidenceFor(s.ctx, "list_sales", range(span), rows)!, title: `Purchases by ${customer.name}`, empty: `No purchases ${when(span)}.`, link: { label: "Open the customer", href: `/customers/${customer.id}` },
  }))) as Any[];
  const owes = v.balanceMinor > 0 ? `${v.name} owes **${v.balance.display}**` : v.balanceMinor < 0 ? `${v.name} is in credit by ${v.balance.display.replace(/^[-−]/, "")}` : `${v.name} owes nothing`;
  return records(`${owes}. ${sales.length ? `They bought ${sales.length === 20 ? "20 or more times" : plural(sales.length, "time")} ${when(span)}, most recently on ${shortDate(sales[0].date)} for ${sales[0].total.display}.` : `There are no purchases ${when(span)}.`}`, v.balanceMinor > 0 ? [`Prepare a follow-up for ${v.name}`] : []);
}

async function* purchasesPlan(s: Session): Step<Reply> {
  const customer = yield* one(s, "customer", s.text, (name) => `Show recent purchases by ${name}`);
  return isReply(customer) ? customer : yield* customerPlan(s, customer);
}

async function* payablesPlan(s: Session): Step<Reply> {
  const words = nameWords(s.text).length ? yield* named(s, "supplier", s.text) : [];
  if (words.length > 1) return ask("Which supplier do you mean?", words.map((row) => `What do we owe ${row.name}?`));
  if (words[0]) {
    const supplier = yield* use(s, "get_supplier", { supplierId: words[0].id });
    yield* use(s, "list_purchases", { supplierId: words[0].id, owedOnly: true, limit: 20 }, (rows) => ({ title: `Unpaid bills from ${words[0]!.name}`, rows: rows.map((row: Any) => ({ label: row.reference ? `Invoice ${row.reference}` : `Delivery ${row.number}`, detail: shortDate(row.date), value: row.owed.display, href: `/transactions/purchases/${row.id}` })), empty: "Every bill is paid." }));
    return records(supplier.balanceMinor > 0 ? `You owe ${supplier.name} **${supplier.balance.display}**.` : `You owe ${supplier.name} nothing.`);
  }
  const v = yield* use(s, "supplier_payables", {});
  if (!v.rows.length) return records("Every supplier bill is paid.");
  return records(`You owe suppliers **${v.total.display}** on ${plural(v.rows.length, "unpaid bill")}, and ${v.overdue.minor ? `${v.overdue.display} of it is past due` : "none of it is past due"}. The first to settle is ${v.rows[0].supplier.name}, ${v.rows[0].owed.display}${v.rows[0].reference ? ` on invoice ${v.rows[0].reference}` : ""}.`, ["Which purchase orders have not been fully received?", "What is my current recorded cash position?"]);
}

async function* ordersPlan(s: Session): Step<Reply> {
  const rows = ((yield* use(s, "list_purchase_orders", { openOnly: true, limit: 50 }, (all) => evidenceFor(s.ctx, "list_purchase_orders", {}, all.filter((row: Any) => row.percentReceived < 100)))) as Any[]).filter((row) => row.percentReceived < 100);
  if (!rows.length) return records("Every purchase order has arrived in full, or there are none open.");
  const part = rows.filter((row) => row.status === "partial");
  return records(`**${plural(rows.length, "purchase order")}** ${rows.length === 1 ? "has" : "have"} not been fully received. ${part.length ? `${listed(part.slice(0, 3).map((row) => `PO #${row.number} from ${row.supplier.name} is ${row.percentReceived}% here`))}.` : `None has started to arrive: ${listed(rows.slice(0, 3).map((row) => `PO #${row.number} (${row.status})`))}.`}`);
}

// ── Quotations ───────────────────────────────────────────────────────────────

/** The quotation meant: from the supplier named, or the newest one. Open ones come first. */
async function* quotation(s: Session, again: (name: string) => string): Step<Any | Reply> {
  const suppliers = nameWords(s.text).length ? yield* named(s, "supplier", s.text) : [];
  if (suppliers.length > 1) return ask("Which supplier's quotation?", suppliers.map((row) => again(row.name)));
  const input = { ...(suppliers[0] && { supplierId: suppliers[0].id }), limit: 20 };
  const rows = (yield* use(s, "list_quotations", input, false)) as Any[];
  return rows.find((row) => row.status === "open") ?? rows[0] ?? records(suppliers[0] ? `There is no quotation from ${suppliers[0].name}.` : "No quotations have been saved yet.");
}

async function* historyPlan(s: Session): Step<Reply> {
  const found = yield* quotation(s, (name) => `Compare the quotation from ${name} with past prices`);
  if (found.engine) return found;
  const v = yield* use(s, "quotation_price_history", { quotationId: found.id });
  const known = v.lines.filter((line: Any) => line.lastPaid);
  if (!known.length) return records(`Nothing on the ${shortDate(v.quotedOn)} quotation from ${v.supplier.name} can be set against an earlier price. ${v.lines[0]?.why ?? ""}.`);
  const dearer = known.filter((line: Any) => line.change.minor > 0);
  const cheaper = known.filter((line: Any) => line.change.minor < 0);
  const say = (line: Any) => `${line.name} is ${line.change.minor > 0 ? "up" : "down"} ${line.change.display.replace(/^[-−]/, "")} a ${line.unit}${line.changePercent === null ? "" : ` (${Math.abs(line.changePercent)}%)`}`;
  const moved = [dearer.length && `dearer on ${plural(dearer.length, "line")}`, cheaper.length && `cheaper on ${plural(cheaper.length, "line")}`].filter(Boolean).join(" and ") || "the same";
  return records(`Against the last price you paid, the ${shortDate(v.quotedOn)} quotation from ${v.supplier.name} is ${moved}. ${[...dearer, ...cheaper].length ? `${listed([...dearer, ...cheaper].slice(0, 3).map(say))}.` : ""}`.trim(), [`Summarise the quotation from ${v.supplier.name}`]);
}

async function* quotesPlan(s: Session): Step<Reply> {
  const all = (yield* use(s, "list_quotations", { openOnly: true, limit: 50 }, false)) as Any[];
  const mentioned = all.filter((row) => nameScore(row.supplier.name, s.text) > 0);
  const chosen = (mentioned.length > 1 ? mentioned : all).slice(0, 3);
  if (chosen.length < 2) return records(`There ${all.length === 1 ? "is only one open quotation" : "are no open quotations"}, so there is nothing to compare it with.`, all.length ? [`Compare the quotation from ${all[0].supplier.name} with past prices`] : []);
  const v = yield* use(s, "compare_quotations", { quotationIds: chosen.map((row) => row.id) });
  const lowest = v.quotes.find((quote: Any) => quote.isLowestTotal);
  return records(v.totalsComparable ? (lowest ? `${lowest.supplier.name} has the lowest total, **${lowest.total.display}** with delivery. Price is one part of it: check delivery time and terms in the table.` : "The totals are the same.") : `These ${chosen.length} quotations do not cover the same goods, so their totals can't be compared directly. The table shows each line.`);
}

async function* quotePlan(s: Session): Step<Reply> {
  if (/\b(which|list|all|open|what) .*quotations\b/.test(s.lower) && !nameWords(s.text).length) {
    const rows = (yield* use(s, "list_quotations", { openOnly: /\bopen\b/.test(s.lower), limit: 20 })) as Any[];
    return records(rows.length ? `There ${rows.length === 1 ? "is" : "are"} ${plural(rows.length, "quotation")}.` : "There are no quotations.");
  }
  const found = yield* quotation(s, (name) => `Summarise the quotation from ${name}`);
  if (found.engine) return found;
  const v = yield* use(s, "get_quotation", { quotationId: found.id });
  return records(`${v.supplier.name} quoted **${v.total.display}** on ${shortDate(v.quotedOn)} for ${plural(v.items.length, "line")}${v.deliveryDays === null ? "" : `, arriving in ${plural(v.deliveryDays, "day")}`}${v.paymentTerms ? `, payment ${v.paymentTerms}` : ""}. ${v.expired ? "It has run out." : v.validUntil ? `It is valid until ${shortDate(v.validUntil)}.` : "No end date was given."} These are the recorded details laid out, not a written summary.`, [`Compare the quotation from ${v.supplier.name} with past prices`]);
}

// ── Documents ────────────────────────────────────────────────────────────────

const PAPER: [RegExp, string][] = [
  [/\bquotation|\bquote/, "supplier_quotation"], [/\bcontract|\bagreement/, "contract"], [/\bdelivery note/, "delivery_note"], [/\bbank statement/, "bank_statement"], [/\breceipt/, "expense_receipt"], [/\binvoice|\bbill/, "supplier_invoice"],
];

async function* transaction(s: Session): Step<{ type: "sale" | "purchase" | "order"; id: string; label: string } | null> {
  const match = /\b(sale|deliver(?:y|ies)|purchase|p\.?o\.?|purchase order|order)\s*(?:no\.?|number|#)?\s*#?(\d{1,7})\b/i.exec(s.text);
  if (!match) return null;
  const number = Number(match[2]);
  if (/^(p\.?o|purchase order|order)/i.test(match[1]!)) {
    const order = ((yield* use(s, "list_purchase_orders", { limit: 100 }, false)) as Any[]).find((row) => row.number === number);
    return order ? { type: "order", id: order.id, label: `PO #${number}` } : null;
  }
  const type = /^sale/i.test(match[1]!) ? "sale" : "purchase";
  const label = `${type === "sale" ? "Sale" : "Delivery"} ${number}`;
  const { rows } = yield* use(s, "list_transactions", { search: label, types: [type], pageSize: 100 }, false);
  const row = rows.find((item: Any) => item.title === label);
  return row ? { type, id: row.id, label } : null;
}

async function* supportPlan(s: Session): Step<Reply> {
  const record = yield* transaction(s);
  if (!record) return ask("Which transaction? Give its kind and number, as in the examples.", ["Find the document for delivery 1", "Find the document for sale 1"]);
  const v = yield* use(s, "list_documents", { record: { type: record.type, id: record.id } });
  return records(v.total ? `${plural(v.total, "document")} ${v.total === 1 ? "is" : "are"} attached to ${record.label}: **${v.rows[0].title}**${v.total > 1 ? " and more below" : ""}.` : `No document is attached to ${record.label}. Open the record to attach one.`);
}

async function* findPlan(s: Session): Step<Reply> {
  const kind = PAPER.find(([pattern]) => pattern.test(s.lower))?.[1];
  const suppliers = nameWords(s.text).length ? yield* named(s, "supplier", s.text) : [];
  if (suppliers.length > 1) return ask("Which supplier do you mean?", suppliers.map((row) => `Find documents from ${row.name}`));
  if (suppliers[0]) {
    const filed = yield* use(s, "list_documents", { supplierId: suppliers[0].id, ...(kind && { category: kind }) }, false);
    if (filed.total) {
      yield { type: "card", card: evidenceFor(s.ctx, "list_documents", {}, filed)! };
      return records(`I found ${plural(filed.total, "document")} from ${suppliers[0].name}. The newest is **${filed.rows[0].title}**.`, [`Summarise the document ${filed.rows[0].title}`]);
    }
  }
  const search = nameWords(s.text).join(" ");
  const v = yield* use(s, "list_documents", { ...(search && { search }), ...(kind && !search && { category: kind }) }, false);
  const wider = v.total || !search ? v : yield* use(s, "list_documents", { search: nameWords(s.text)[0] }, false);
  if (!wider.total) return yield* insidePlan(s);
  yield { type: "card", card: evidenceFor(s.ctx, "list_documents", {}, wider)! };
  return records(`I found ${plural(wider.total, "document")}. The newest is **${wider.rows[0].title}**.`, [`Summarise the document ${wider.rows[0].title}`]);
}

/** Looks inside the files, and quotes what it found. */
async function* insidePlan(s: Session): Step<Reply> {
  const kind = /\bcontract|\bagreement/.test(s.lower) ? "contract" : undefined;
  const v = yield* use(s, "search_documents", { question: s.text.slice(0, 500), ...(kind && { category: kind }) });
  if (!v.results.length) return records(`No document matches that. I looked at names, numbers and the words inside ${plural(v.searched, "document")}.`);
  const [top] = v.results;
  const place = top.passages[0]?.place;
  return records(`The closest match is **${top.title}**${place ? `, ${place.toLowerCase()}` : ""}. Its words are below, so you can judge for yourself.`, [`Summarise the document ${top.title}`]);
}

async function* datedPlan(s: Session): Step<Reply> {
  const span = spanIn(s.ctx, s.text);
  if (!span) return yield* findPlan(s);
  const kind = PAPER.find(([pattern]) => pattern.test(s.lower))?.[1];
  const v = yield* use(s, "search_documents", { ...(kind && { category: kind }), ...range(span), limit: 20 });
  return records(v.found ? `I found **${plural(v.found, "document")}** dated ${when(span)}.` : `No ${kind ? "document of that kind" : "document"} is dated ${when(span)}.`);
}

/** "What did Northgate charge us for rice last time?" and "Find the previous invoice from Northgate". */
async function* chargePlan(s: Session): Step<Reply> {
  const goods = /\bcharged?\b.*?\bfor\s+(?:this|the|a|our)?\s*(.+?)(?:\s+(?:last|before|previously|the last).*)?[?.!]*$/i.exec(s.text)?.[1];
  const product = goods && !/^(product|item|it|that|this)$/i.test(goods) ? goods.slice(0, 100) : undefined;
  const words = goods ? s.text.replace(goods, " ") : s.text;
  const suppliers = nameWords(words).length ? yield* named(s, "supplier", words) : [];
  if (suppliers.length > 1) return ask("Which supplier do you mean?", suppliers.map((row) => `Find the previous invoice from ${row.name}`));
  if (!suppliers[0] && !product) return ask("Which supplier, or which goods? Name one, as in the examples.", ["What did the supplier charge for rice last time?"]);
  const input = { ...(suppliers[0] && { supplierId: suppliers[0].id }), ...(product && { product }), limit: 3 };
  let v = yield* use(s, "find_supplier_invoice", input, false);
  // Papers nobody has tied to a supplier yet still carry the name.
  if (!v.found && suppliers[0]) v = yield* use(s, "find_supplier_invoice", { ...input, supplierId: undefined, supplier: suppliers[0].name }, false);
  yield { type: "card", card: evidenceFor(s.ctx, "find_supplier_invoice", input, v)! };
  if (!v.found) return records(`No uploaded invoice ${suppliers[0] ? `from ${suppliers[0].name} ` : ""}${product ? `lists ${product}` : "was found"}.`);
  const [last] = v.results;
  const line = product ? last.lines[0] : null;
  const unsure = last.checkedByPerson ? "" : " Nobody has checked these figures against the paper yet.";
  return records(line?.unitPrice ? `The last invoice with it is **${last.title}**${last.documentDate ? ` of ${shortDate(last.documentDate)}` : ""}: ${line.description} at **${line.unitPrice.display}** each${line.place ? `, on ${line.place.toLowerCase()}` : ""}.${unsure}` : `The newest is **${last.title}**${last.documentDate ? ` of ${shortDate(last.documentDate)}` : ""}${last.total ? `, for ${last.total.display}` : ""}.${v.results[1] ? ` Before it came ${v.results[1].title}${v.results[1].documentDate ? ` of ${shortDate(v.results[1].documentDate)}` : ""}.` : ""}${unsure}`);
}

/** The lowest price among uploaded quotations, or among the saved ones when no file has prices. */
async function* uploadedQuotesPlan(s: Session): Step<Reply> {
  const product = nameWords(s.text.replace(/\b(quot\w*|lowest|cheapest|best|unit|price\w*|offer\w*|suppliers?|where|uploaded|files?|gave|give|has|had)\b/gi, " ")).join(" ");
  const v = yield* use(s, "compare_uploaded_quotations", { ...(product && { product }) }, false);
  if (!v.goods.length) return yield* quotesPlan(s);
  yield { type: "card", card: evidenceFor(s.ctx, "compare_uploaded_quotations", {}, v)! };
  const lowest = v.goods.flatMap((goods: Any) => goods.offers.filter((offer: Any) => offer.lowest).map((offer: Any) => ({ goods, offer })))[0];
  if (!lowest) return records("I found prices, but no two suppliers quoted different prices for the same goods, so none of them is the lowest.");
  const { goods, offer } = lowest;
  const document = v.documents.find((row: Any) => row.documentId === offer.documentId);
  return records(`**${offer.supplier}** has the lowest unit price for ${goods.name}: **${offer.unitPrice.display}**, in ${document?.title ?? "its quotation"}${offer.place ? `, ${offer.place.toLowerCase()}` : ""}. Make sure the suppliers mean the same unit.${offer.checkedByPerson ? "" : " Nobody has checked this price against the file yet."}`);
}

async function* findOne(s: Session, words: string): Step<Any | null> {
  const without = (common: RegExp) => words.replace(common, " ").replace(/["“”]/g, "").replace(/\s+/g, " ").trim();
  // Files are often called just "invoice", so the kind is dropped only when the whole name finds nothing.
  for (const wanted of new Set([without(/\b(the|a|my|document|file|called|named|titled)\b/gi), without(/\b(the|a|my|document|file|invoice|receipt|contract|quotation|called|named|titled|from)\b/gi)])) {
    if (!wanted) continue;
    const { rows } = yield* use(s, "list_documents", { search: wanted.slice(0, 100) }, false);
    if (rows.length) return rows.find((row: Any) => row.title.toLowerCase() === wanted.toLowerCase()) ?? rows[0];
  }
  const [word] = nameWords(words);
  return word ? ((yield* use(s, "list_documents", { search: word }, false)).rows[0] ?? null) : null;
}

async function* comparePapersPlan(s: Session): Step<Reply> {
  const [, first = "", second = ""] = /\bcompare\s+(?:the\s+)?(?:two\s+)?(?:documents?|files?|invoices?|receipts?|papers?)?\s*(.+?)\s+(?:with|and|to|against|vs\.?)\s+(.+)$/i.exec(s.text) ?? [];
  const [a, b] = [yield* findOne(s, first), yield* findOne(s, second)];
  if (!a || !b || a.id === b.id) {
    const recent = (yield* use(s, "list_documents", { origin: "uploaded", pageSize: 5 })).rows as Any[];
    return ask(recent.length < 2 ? "There have to be two documents in the vault before they can be compared." : "Which two documents? Name both, as in the example. These are the newest.", recent.length < 2 ? [] : [`Compare the documents ${recent[0].title} and ${recent[1].title}`]);
  }
  const v = yield* use(s, "compare_documents", { documentIds: [a.id, b.id] });
  const different = [...v.fields.filter((field: Any) => !field.same), ...v.items.filter((item: Any) => item.onlyIn || !item.quantity.same || !item.unitCost.same || !item.total.same)];
  const total = v.fields.find((field: Any) => field.label === "Total");
  return records(!v.fields.length && !v.items.length ? "Nothing has been read from these files, so there is nothing to compare. Pictures and scans are kept, not read." : `**${a.title}** and **${b.title}** differ in ${plural(different.length, "place")}.${total?.difference ? ` The totals are ${total.first} and ${total.second}, a difference of ${signed(total.difference)}.` : ""}`);
}

async function* readPlan(s: Session): Step<Reply> {
  const document = yield* findOne(s, s.text.replace(/^.*?\b(?:summari[sz]e|read|explain|open)\b/i, ""));
  if (!document) return yield* findPlan(s);
  const v = yield* use(s, "get_document", { documentId: document.id });
  return records(`These are the details held for **${v.title}**${v.reviewed ? ", checked by a person" : v.proposed ? ", read by TILLWISE and not checked yet" : ""}. Writing a summary of its wording takes an AI model, and none is used for this answer.`, v.supplier ? [`Find documents from ${v.supplier.name}`] : []);
}

// ── Reports ──────────────────────────────────────────────────────────────────

const REPORT_KIND: [RegExp, string][] = [
  [/\b(valuation|stock value|inventory value)\b/, "stock_valuation"], [/\blow stock\b/, "low_stock"], [/\bcash flow\b/, "cash_flow"], [/\b(income|expenses?)\b/, "income_expense"], [/\b(debt|debtors?|owe|receivables?|customer balances?)\b/, "customer_balances"],
  [/\b(payables?|supplier balances?)\b/, "supplier_payables"], [/\b(product|best sell\w*|performance)\b/, "product_performance"], [/\b(stock|inventory)\b/, "current_stock"], [/\bdaily\b/, "daily_sales"], [/\b(weekly|week)\b/, "weekly_sales"],
];

async function* reportPlan(s: Session): Step<Reply> {
  if (/\b(which|list|show|what)\b.*\breports\b/.test(s.lower)) {
    const v = yield* use(s, "list_reports", { pageSize: 10 });
    return records(v.total ? `${plural(v.total, "report")} ${v.total === 1 ? "has" : "have"} been made.` : "No reports have been made yet.", ["Prepare my monthly business report"]);
  }
  let kind = REPORT_KIND.find(([pattern]) => pattern.test(s.lower))?.[1] ?? "monthly_summary";
  const params: Record<string, string> = {};
  if (/\bstatement\b/.test(s.lower)) {
    const customer = yield* one(s, "customer", s.text, (name) => `Prepare a statement for ${name}`);
    if (isReply(customer)) return customer;
    kind = "customer_statement";
    params.customerId = customer.id;
  }
  const span = kind === "daily_sales" ? (spanIn(s.ctx, s.text) ?? spanIn(s.ctx, "today")!) : kind === "weekly_sales" ? (spanIn(s.ctx, s.text) ?? spanIn(s.ctx, "this week")!) : periodOr(s);
  const made = (yield* use(s, "generate_report", { kind, params: { ...params, ...range(span) } }, false)) as Any;
  const { doc, stamp } = yield* use(s, "get_report", { reportId: made.result.reportId });
  return records(`The **${doc.title.toLowerCase()}** is ready as ${stamp.reference}${doc.period ? `, covering ${showPeriod(doc.period)}` : ""}. You can open it to download it as PDF, Excel or CSV. Its main figures are below.`, ["What are my biggest operating expenses?", "How does this month compare with last month?"]);
}

// ── Changes, always for a person to confirm ──────────────────────────────────

const METHODS = [["cash", "for cash"], ["transfer", "by transfer"], ["card", "by card"]] as const;
const DAY = /\b(?:today|yesterday|on \d{4}-\d{2}-\d{2}|\d{4}-\d{2}-\d{2})\b/gi;
const pastDay = (s: Session) => {
  const span = /\btoday\b|\byesterday\b|\d{4}-\d{2}-\d{2}/.test(s.lower) ? spanIn(s.ctx, s.text) : null;
  return span ? { occurredOn: span.from } : {};
};

async function* productsIn(s: Session, lines: Line[]): Step<{ product: Named; quantity: string }[] | Reply> {
  const found = [];
  for (const line of lines) {
    const product = yield* one(s, "product", line.words, (name) => s.text.replace(line.words, name));
    if (isReply(product)) return product;
    found.push({ product, quantity: line.quantity });
  }
  return found;
}

const PRICE = String.raw`(?:₦|ngn|\$|£|€|gh₵|₹)?\s?[\d,.]+\s?k?`;
/** Where a sentence stops being about the goods and starts being about the money that changed hands, or did not. */
const SETTLED = /[,;.]?\s*(?:\b(?:and|but|who|then)\s+)*(?:\b(?:they|he|she|the customer|customer|the buyer|buyer)\s+)?(?:\b(?:has|have|had|already|only|just|still)\s+)*\b(?:(?:not|never)\s+paid|(?:has|have|did|is|was)n['’]?t\s+pa(?:id|y)|unpaid|paid|paying|pays?|gave|deposit(?:ed)?|will|is going to|promised|part[- ]?payment|down ?payment|(?:the )?balance|owes?)\b.*$/i;
const NOT_PAID = /\b(?:on credit|on account|unpaid|(?:not|never)(?:\s+\w+)?\s+paid|(?:has|have|did|is|was)n['’]?t\s+(?:yet\s+)?pa(?:id|y)|pay(?:s|ing)?\s+later|(?:will|going to|to|promised to|should|must)\s+(?:\w+\s+)?pay|owes?)\b/i;
const PART_PAID = /\b(?:half|part|some|partly|a bit|deposit|balance|rest|remaining|remainder)\b/i;
const RECEIVED = String.raw`\b(?:paid|gave|deposit(?:ed)?|payment|received)(?:\s+(?:me|us|only|just|a|deposit|of|part))*\s+`;

/**
 * A payment is drafted only when the words say that money was received: how it was paid, and how much if it was not all of it.
 * A price is not a payment, and someone who will pay has not paid.
 */
async function* salePlan(s: Session): Step<Reply> {
  const settled = SETTLED.exec(s.text);
  const [sold, money] = settled?.index ? [s.text.slice(0, settled.index), settled[0]] : [s.text, ""];
  const received = amountIn(money, RECEIVED);
  const credit = !received && NOT_PAID.test(s.text);
  const buyer = /\bto\s+(.+?)(?=\s+(?:for|by|on|at|paid|in|today|yesterday|with)\b|[,.]|$)/i.exec(sold)?.[1];
  const price = amountIn(sold, String.raw`\b(?:at|for)\s+`);
  const goods = sold
    .replace(/^(?:please\s+)?(?:i|we)?\s*(?:just\s+)?(?:record|sell|sold|add|enter|log)\s+(?:a\s+|the\s+)?(?:sale\s+(?:of|for)?\s*)?/i, "")
    .replace(/\bto\s+(.+?)(?=\s+(?:for|by|on|at|paid|in|today|yesterday|with)\b|[,.]|$)/i, " ")
    .replace(DAY, " ").replace(/\b(?:sold|for cash|in cash|cash|by transfer|transfer|by card|card|pos|on credit|on account|each)\b/gi, " ")
    .replace(new RegExp(String.raw`\b(?:at|for)\s+${PRICE}(?:\s+(?:naira|each|per \w+|a \w+))*`, "gi"), " ").replace(/\bby\s*$/i, " ").trim();
  const lines = linesIn(goods);
  if (!lines) return ask("How many, and of what? Give the quantity and the product.", ["Record 2 bags of rice sold for cash"]);
  const products = yield* productsIn(s, lines);
  if ("engine" in products) return products;
  let customer: Named | null = null;
  if (buyer) {
    const who = yield* one(s, "customer", buyer, (name) => s.text.replace(buyer, name));
    if (isReply(who)) return who;
    customer = who;
  }
  const method = methodIn(s.text);
  if (!credit && !received && PART_PAID.test(money)) return ask("How much did they pay? Give the amount they paid now, and the rest stays owing.", [`${sold}, paid 5000 ${method === "cash" ? "cash" : `by ${method ?? "transfer"}`}`, ...(customer ? [`${sold} on credit`] : [])]);
  if (!method && !credit) return ask("How was it paid?", [...METHODS.map(([, words]) => `${s.text} ${words}`), ...(customer && !received ? [`${s.text} on credit`] : [])]);
  if ((credit || received) && !customer) return ask(credit ? "A sale on credit needs a customer. Who bought it?" : "If only part is paid, the rest needs a customer to owe it. Who bought it?", ["Who owes me money?"]);
  if (price && !/\bat\b/i.test(sold)) return ask("Is that the price of one, or of everything? Give the price of one, or leave it out to use the price on file.", [s.text.replace(/\bfor\s+(?=(?:₦|\d))/i, "at "), s.text.replace(new RegExp(String.raw`\bfor\s+${PRICE}`, "i"), "").replace(/\s+/g, " ").trim()]);
  // "Sold yesterday, will pay tomorrow": the day of the sale is the one said about the goods.
  const about = new RegExp(DAY.source, "i").test(sold) || credit ? { ...s, text: sold, lower: sold.toLowerCase() } : s;
  return yield* propose(s, "record_sale", {
    items: products.map(({ product, quantity }) => ({ productId: product.id, quantity, ...(price && products.length === 1 && { unitPrice: price }) })),
    ...(customer && { customerId: customer.id }), ...(method && !credit && { payment: { method, ...(received && { amount: received }) } }), ...pastDay(about),
  }, `I've drafted this sale at ${price ? "the price you gave" : "the prices on file"}${credit ? ", with nothing paid yet" : ""}.`);
}

const SPENDING: [RegExp, string][] = [
  [/\b(fuel|petrol|diesel|transport|taxi|bus|delivery|dispatch|rider|logistics)\b/i, "transport"], [/\brent\b/i, "rent"], [/\b(electric\w*|light|power|water|internet|data|airtime|phone|token|generator)\b/i, "utilities"], [/\b(salary|salaries|wages?|staff|assistant)\b/i, "salaries"],
  [/\b(repair\w*|maintenance|fix\w*|servic\w*)\b/i, "maintenance"], [/\b(advert\w*|marketing|flyers?|banner|promo\w*)\b/i, "marketing"], [/\b(packag\w*|nylon|bags?|wrapping)\b/i, "packaging"], [/\b(stationery|supplies|cleaning|soap)\b/i, "supplies"], [/\b(tax|levy|levies|permit)\b/i, "taxes"], [/\b(bank charges?|pos charges?|transfer fees?)\b/i, "bank_charges"],
];

async function* expensePlan(s: Session): Step<Reply> {
  const amount = amountIn(s.text);
  if (!amount) return ask("How much was it?", ["I spent 5000 on fuel, cash"]);
  const what = (/\b(?:on|for)\s+(.+)$/i.exec(s.text)?.[1] ?? s.text.replace(/^.*?\bexpenses?\b(?:\s+of)?/i, ""))
    .replace(DAY, " ").replace(/\b(?:by|in|with|from)?\s*(?:cash|transfer|card|pos|bank)\b/gi, " ").replace(/(?:₦|ngn|\$|£|€|gh₵|₹)?\s?\d[\d,.]*\s?k?\b/gi, " ").replace(/\b(?:for|on|of)\b/gi, " ").replace(/[,\s]+/g, " ").trim();
  if (what.length < 2) return ask("What was it for?", [`I spent ${amount} on fuel, cash`, `I spent ${amount} on electricity, cash`]);
  const method = methodIn(s.text);
  if (!method) return ask("How was it paid?", METHODS.map(([, words]) => `${s.text}, ${words.replace(/^for /, "")}`));
  const categories = (yield* use(s, "list_expense_categories", {}, false)) as { id: string; name: string }[];
  const guess = SPENDING.find(([pattern]) => pattern.test(what))?.[1];
  const category = categories.find((row) => nameScore(row.name, what) > 0) ?? categories.find((row) => row.id === guess) ?? categories.find((row) => row.id === "other") ?? categories[0]!;
  return yield* propose(s, "record_expense", { category: category.id, description: Upper(what), amount, method, ...pastDay(s) }, `I've put this under ${category.name.toLowerCase()}. If that is wrong, cancel it and name the category.`);
}

async function* paymentPlan(s: Session): Step<Reply> {
  if (NOT_PAID.test(s.text)) return ask("That sounds like money that has not been paid yet, so I drafted nothing. Tell me when it is in, and how it was paid.", ["Who owes me money?"]);
  const amount = amountIn(s.text, RECEIVED) ?? amountIn(s.text);
  const words = s.text.replace(/\bfor\b.*$/i, "");
  if (!amount) return ask("How much was paid?", ["Bright Canteen paid 5000 by transfer"]);
  const method = methodIn(s.text);
  const toSupplier = /^(?:please\s+)?(?:i|we)?\s*(?:record\s+(?:a\s+)?payment\s+(?:of\s+\S+\s+)?to\b|paid\b|pay\b)/i.test(s.text);
  const party = yield* one(s, toSupplier ? "supplier" : "customer", words, (name) => (toSupplier ? `Paid ${name} ${amount}${method ? ` by ${method}` : ""}` : `${name} paid ${amount}${method ? ` by ${method}` : ""}`));
  if (isReply(party)) return party;
  if (!method) return ask("How was it paid?", METHODS.map(([key]) => (toSupplier ? `Paid ${party.name} ${amount} by ${key}` : `${party.name} paid ${amount} by ${key}`)));
  return toSupplier
    ? yield* propose(s, "pay_supplier", { supplierId: party.id, amount, method, ...pastDay(s) }, "I've drafted this payment. It settles your oldest bills with them first.")
    : yield* propose(s, "record_customer_payment", { customerId: party.id, amount, method, ...pastDay(s) }, "I've drafted this payment. It clears their oldest unpaid sales first.");
}

async function* orderPlan(s: Session): Step<Reply> {
  const from = /\bfrom\s+(.+?)(?=\s+(?:at|by|for|on|arriving|expected)\b|[,.]|$)/i.exec(s.text)?.[1];
  const price = amountIn(s.text, String.raw`\bat\s+`);
  const goods = s.text.replace(/^(?:please\s+)?(?:create|make|prepare|draft|raise|place)?\s*(?:a|an|the)?\s*(?:purchase order|p\.?o\.?|re-?order|order|restock)\s*(?:for|of)?\s*/i, "").replace(/\bfrom\s+(.+?)(?=\s+(?:at|by|for|on|arriving|expected)\b|[,.]|$)/i, " ").replace(/\bat\s+(?:₦|ngn|\$|£|€|gh₵|₹)?\s?[\d,.]+\s?k?(?:\s+(?:each|per \w+|a \w+))?/gi, " ").trim();
  const lines = linesIn(goods);
  if (!lines) return ask("What should I order, and how many?", ["Order 10 bags of rice", "Which products are running low?"]);
  const products = yield* productsIn(s, lines);
  if ("engine" in products) return products;
  const prices = (yield* use(s, "last_prices_paid", { productIds: products.map(({ product }) => product.id) }, false)) as Any[];
  let supplier: Named;
  if (from) {
    const who = yield* one(s, "supplier", from, (name) => s.text.replace(from, name));
    if (isReply(who)) return who;
    supplier = who;
  } else {
    const usual = [...new Set(prices.map((price) => price.supplier).filter(Boolean))] as string[];
    const all = ((yield* use(s, "list_suppliers", { limit: 5 }, false)) as Named[]).map((row) => row.name);
    return ask(`Which supplier?${usual[0] ? ` You last bought from ${listed(usual)}.` : ""}`, [...new Set([...usual, ...all])].slice(0, 4).map((name) => `${s.text} from ${name}`));
  }
  const known = (yield* use(s, "last_prices_paid", { productIds: products.map(({ product }) => product.id), supplierId: supplier.id }, false)) as Any[];
  const costs = known.map((row) => ({ ...row, plain: amountIn(row.unitCost.display.replace(/[^\d.,]/g, ""))! }));
  const guessed = price && products.length === 1 ? "at the price you gave" : `at ${listed(costs.map((row) => `${row.unitCost.display} a ${row.unit} for ${row.name}${row.paidOn ? `, last paid ${shortDate(row.paidOn)}` : ", the cost on file"}`))}`;
  return yield* propose(s, "create_purchase_order", {
    supplierId: supplier.id,
    items: products.map(({ product, quantity }) => ({ productId: product.id, quantity, unitCost: price && products.length === 1 ? price : costs.find((row) => row.productId === product.id)!.plain })),
  }, `I've drafted an order to ${supplier.name} ${guessed}. It stays a draft until it is approved, and nothing is sent to the supplier.`);
}

async function* followUpPlan(s: Session): Step<Reply> {
  const reminder = /\bremind\b/.test(s.lower);
  const subject = s.text.replace(/^.*?\b(?:remind(?: me)?(?: to)?|follow[- ]?up(?: message)?(?: with| for| to| on)?)\b/i, "").trim();
  const dueOn = dayAhead(s.ctx, s.text) ?? daysAfter(todayFor(s.ctx), 1);
  const customers = nameWords(subject).length ? yield* named(s, "customer", subject) : [];
  if (customers.length > 1) return ask("Which customer do you mean?", customers.map((row) => `Prepare a follow-up for ${row.name}`));
  const [customer] = customers;
  if (reminder && !customer) {
    const title = subject.replace(/\b(?:today|tomorrow|next week|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in \w+ (?:days?|weeks?|months?)|on \d{4}-\d{2}-\d{2})\b/gi, " ").replace(/\s+/g, " ").trim();
    if (title.length < 2) return ask("What should I remind you about?", ["Remind me to call the bank tomorrow"]);
    return yield* propose(s, "create_reminder", { title: Upper(title).slice(0, 120), dueOn }, `I've drafted a reminder for ${shortDate(dueOn)}.`);
  }
  if (!customer) {
    const picked = yield* one(s, "customer", subject, (name) => `Prepare a follow-up for ${name}`);
    return isReply(picked) ? picked : ask("Which customer do you mean?");
  }
  const v = yield* use(s, "get_customer", { customerId: customer.id });
  const owing = (yield* use(s, "list_sales", { from: "2000-01-01", to: todayFor(s.ctx), customerId: customer.id, owingOnly: true, limit: 100 }, false)) as Any[];
  const say = (sale: Any) => `sale ${sale.number} of ${shortDate(sale.date)}`;
  // Newest first. Naming only some of them would read as if the rest were paid.
  const sales = !owing.length || owing.length === 100 ? "" : owing.length <= 3 ? ` for ${listed(owing.map(say))}` : ` on ${owing.length} sales, the oldest being ${say(owing.at(-1))}`;
  const message = v.balanceMinor > 0
    ? `Hello ${v.name}, this is ${s.ctx.business.name}. Our records show ${v.balance.display} still to pay${sales}. Please let us know when we can expect it. Thank you.`
    : `Hello ${v.name}, this is ${s.ctx.business.name}. Thank you for buying from us. Is there anything you need this week?`;
  const reply = yield* propose(s, "create_reminder", { kind: "follow_up", title: `Follow up with ${v.name}`.slice(0, 120), note: message.slice(0, 300), dueOn, customerId: customer.id });
  return records(`Here is a message you can send:\n\n${message}\n\nTILLWISE does not send messages, so nothing reaches ${v.name} from here. I've also drafted a follow-up for ${shortDate(dueOn)} that keeps the message. ${reply.text}`);
}

async function* invoicePlan(s: Session): Step<Reply> {
  const record = yield* transaction(s);
  if (record?.type === "sale") return yield* propose(s, "generate_report", { kind: "sales_invoice", params: { saleId: record.id } }, `This makes a numbered invoice for ${record.label}. It is not sent to anyone.`);
  const customers = nameWords(s.text).length ? yield* named(s, "customer", s.text) : [];
  const span = { from: daysAfter(todayFor(s.ctx), -89), to: todayFor(s.ctx) };
  const sales = (yield* use(s, "list_sales", { ...span, ...(customers.length === 1 && { customerId: customers[0]!.id }), limit: 5 })) as Any[];
  return ask(sales.length ? "An invoice is made from a recorded sale. Which one?" : "An invoice is made from a recorded sale, and there is none yet. Record the sale first.", sales.slice(0, 4).map((sale) => `Make an invoice for sale ${sale.number}`));
}

async function* countPlan(s: Session): Step<Reply> {
  const lost = /\b(damaged|spoil\w*|expired|lost|stolen|broken|torn)\b/i.exec(s.text)?.[1];
  const quantity = (/\bto\s+(\d+(?:\.\d{1,3})?)\b/i.exec(s.text) ?? /\b(\d+(?:\.\d{1,3})?)\b/.exec(s.text))?.[1];
  if (!quantity) return ask("How many?", ["We counted 40 bags of rice", "3 tins of tomato paste were damaged"]);
  const words = s.text.replace(quantity, " ").replace(/\b(adjust|correct|set|update|physical|were|was|have|got|only)\b/gi, " ");
  const product = yield* one(s, "product", words, (name) => (lost ? `${quantity} ${name} were ${lost.toLowerCase()}` : `We counted ${quantity} ${name}`));
  if (isReply(product)) return product;
  return lost
    ? yield* propose(s, "record_stock_loss", { productId: product.id, quantity, reason: Upper(lost.toLowerCase()), ...pastDay(s) }, "I've drafted this stock loss.")
    : yield* propose(s, "adjust_stock", { productId: product.id, countedQuantity: quantity, reason: "Counted by hand" }, "I've drafted this count.");
}

// ── Choosing ─────────────────────────────────────────────────────────────────

const HELP = ["How is this month going?", "Who owes me money?", "Which products are running low?", "Prepare my monthly business report"];

async function* helpPlan(): Step<Reply> {
  return ask("I'm the TILLWISE operations manager. Ask me about sales, expenses, profit, cash, stock, customers, suppliers, quotations and documents, or tell me what happened and I'll draft the entry for you to confirm.\n\nThis is test mode: no AI model is used, so I match your question to a set of built-in answers. The figures come straight from your records.", HELP);
}

async function* decidePlan(s: Session): Step<Reply> {
  const rows = (yield* use(s, "list_approvals", {}, false)) as Any[];
  return ask(rows.length ? `I can't confirm anything myself, whoever asks. ${plural(rows.length, "request")} ${rows.length === 1 ? "is" : "are"} waiting on the Approvals page, each with its own buttons.` : "I can't confirm anything myself, and nothing is waiting.");
}

async function* remindersPlan(s: Session): Step<Reply> {
  const rows = (yield* use(s, "list_reminders", { limit: 20 })) as Any[];
  return records(rows.length ? `You have ${plural(rows.length, "open reminder")}. The first is "${rows[0].title}", ${rows[0].overdue ? "which was due" : "due"} ${shortDate(rows[0].dueOn)}.` : "You have no open reminders.");
}

/** Asked to change something these answers have no draft for. Answering with a figure instead would look like it was done. */
async function* elsewherePlan(): Step<Reply> {
  return ask("I can't draft that change in test mode, and nothing was changed. Open the record and use its own buttons. Posted entries are never deleted: they are voided, which keeps the original and undoes its effect.", ["What needs my attention?", "Record 2 bags of rice sold for cash"]);
}

const CHANGE = /^(please )?(i |we )?(just )?(sold|sell|record|add|enter|log|spent|paid|received|counted|order|re-?order|restock|create|make|raise|draft)\b|\bpaid\b|\b(damaged|spoil\w*|expired|lost|stolen|broken|torn)\b/i;

/** Tried from the top, so the more particular ones come first. */
const PLANS: [RegExp, Plan][] = [
  [/^(hi|hello|hey|good (morning|afternoon|evening)|help|what can you do)\b[\s!.?]*$/, helpPlan],
  [/^(yes\b.*\b)?(approve|confirm|go ahead|reject)\b/, decidePlan],
  // Changes. A sale comes first, because its words often say how it was paid as well.
  [/^(please )?(i |we )?(just )?(sold|sell|(record|add|enter|log) (a |the )?sale)\b.*\d/, salePlan],
  [/^(show|list|what|which|any)\b.*\breminders?\b/, remindersPlan],
  [/\bremind\b|\bfollow[- ]?up\b/, followUpPlan],
  [/^(please )?(make|create|prepare|issue|generate|draft|write|send)\b(?!.*\b(supplier|report)\b).*\binvoice\b/, invoicePlan],
  [/^(please )?((create|make|prepare|draft|raise|place)\b.*\b(purchase order|p\.?o\.?|order)\b|re-?order \d|order \d|restock \d)/, orderPlan],
  [/^(please )?(record|add|log|enter|post)\b.*\bexpense\b|^(i |we )?(just )?spent\b|^(i |we )?paid\b.*\b(for|on)\b/, expensePlan],
  [/^(i |we )?paid\b.*\d|\bpaid (me |us )?(₦|ngn|\$|£|€)?\s?\d|\bpayment of\b|^(i |we )?received\b.*\d.*\bfrom\b/, paymentPlan],
  [/\b(we |i )?counted\b.*\d|^(adjust|correct|set)\b.*\bstock\b|\d.*\b(damaged|spoil\w*|expired|lost|stolen|broken|torn)\b/, countPlan],
  [/^(please )?(i |we )?(just )?(sold|sell|record|add|enter|log)\b.*\d/, salePlan],
  [/^(please )?(void|delete|remove|cancel|undo|reverse|refund|return|transfer|move|change|edit|rename|update|mark|set|adjust|correct|pay|send)\b/, elsewherePlan],
  // Reading
  [/\breports?\b|\b(prepare|make|generate|create)\b.*\bstatement\b/, reportPlan],
  [/\bcompare\b.*\b(documents?|files?|invoices?|receipts?|papers?|contracts?|\.pdf|\.docx?|\.xlsx?|\.csv)\b/, comparePapersPlan],
  [/\bquot\w*\b.*\b(lowest|cheapest)\b|\b(lowest|cheapest)\b.*\bquot|\buploaded quot/, uploadedQuotesPlan],
  [/\b(document|paper|file|contract|agreement)s?\b.*\b(mention\w*|says?|contains?|talks? about|states?)\b|\bwhat does\b.*\b(contract|agreement|document|file)\b.*\bsay\b|\bsearch (inside|in|my|the) .*\b(documents?|files?|papers?)\b/, insidePlan],
  [/\bcharged?\b.*\bfor\b|\b(previous|last|latest|earlier)\b.*\binvoice\b.*\bfrom\b/, chargePlan],
  [/\b(find|show|list|get|which)\b.*\b(invoices|receipts|documents|contracts|delivery notes|bank statements)\b.*\b(quarter|month|week|year|january|february|march|april|may|june|july|august|september|october|november|december)\b/, datedPlan],
  [/\bquot\w*\b.*\b(histor\w*|before|previous\w*|past|usual\w*|last paid|used to|paid)\b/, historyPlan],
  [/\bcompare\b.*\bquot|\bquot\w*.*\b(cheapest|better|best|side by side)\b|\b(cheapest|best)\b.*\bquot/, quotesPlan],
  [/\bsummari[sz]e\b.*\b(document|contract|file|agreement|paper|receipt|invoice)\b/, readPlan],
  [/\b(find|search|look for|where)\b.*\bquot/, findPlan],
  [/\bquot(e|es|ed|ation|ations)\b/, quotePlan],
  [/\b(document|documents|receipt|proof|evidence|paper|invoice|file)\b.*\b(support\w*|behind|attached|for|of|proves?)\b.*(\d|\btransaction\b)/, supportPlan],
  [/\b(find|show|list|search|get|open|where|look for)\b.*\b(documents?|invoice|receipts?|contracts?|files?|agreement|delivery notes?|bank statement)\b/, findPlan],
  [/\b(purchase orders?|p\.?o\.?s?|orders?|deliver(y|ies))\b.*\b(not|outstanding|pending|partial\w*|part|open|await\w*|receiv\w*|arriv\w*|expect\w*|still|late)\b|\bpurchase orders\b|\b(open|pending|outstanding|late)\b.*\b(purchase )?(orders|deliveries)\b/, ordersPlan],
  [/\b(suppliers?|payables?|bills?)\b.*\b(owe\w*|outstanding|unpaid|due|overdue|pay|invoices?)\b|\b(outstanding|unpaid|overdue)\b.*\b(supplier|bills?)\b|\b(do|does|must|should) (we|i) (owe|pay)\b|\b(we|i) owe\b/, payablesPlan],
  [/\b(cash|bank|money in hand|money (do|have)|till balance|account balances?)\b/, cashPlan],
  [/\b(owes?|owing|debts?|debtors?|overdue|receivables?|unpaid|outstanding|credit)\b|\bbalance\b/, debtsPlan],
  [/\b(compar\w*|versus|vs|than|against|difference|better|worse)\b.*\b(month|week|year|sales|profit|expenses?|yesterday|before)\b/, comparePlan],
  [/\b(best|top|most|fastest)\b.*\b(sell\w*|sold|popular|products?|items?|profitable)\b|\bsell(s|ing)? (best|most|fast)\b|\bsold (best|most)\b/, bestPlan],
  [/\b(not|n['’]t|never) (been )?(moved?|sold|sell\w*|moving)\b|\bslow\b|\bdead stock\b|\bno sales in\b|\bsitting\b/, slowPlan],
  [/\b(running (low|out)|low (on )?stock|low in stock|re-?order|restock|out of stock|finish(ed|ing)|buy next|low)\b/, lowPlan],
  [/\b(stock|inventory|goods)\b.*\b(worth|value|valued|valuation|cost)\b|\b(worth|value)\b.*\b(stock|inventory|goods)\b/, valuePlan],
  [/\b(expenses?|spend\w*|spent|running costs?|operating costs?)\b/, expensesPlan],
  [/\b(profit\w*|margins?|earn\w*|surplus)\b/, profitPlan],
  [/\b(purchas\w*|bought|buying|history)\b/, purchasesPlan],
  [/\b(attention|urgent|waiting|to do|today's tasks|priorit\w*)\b/, attentionPlan],
  [/\b(sales?|revenue|turnover|takings|sold|sell)\b|\bbest day\b/, salesPlan],
  // Two names that are nothing else here are taken for documents.
  [/^compare\b.+\b(with|and|to|against|vs)\b/, comparePapersPlan],
  [/\bhow\b.*\b(going|doing|business|month|week|year|today|things)\b|\b(overview|summary|summarise|summarize|briefing|results)\b/, overviewPlan],
];

/** Nothing matched, but the words may still be the name of something on file. */
async function* anythingNamed(s: Session): Step<Reply> {
  if (nameWords(s.text).length) {
    const products = yield* named(s, "product", s.text);
    if (products.length === 1) return yield* productPlan(s, products[0]!);
    if (products.length > 1) return yield* productsPlan(s, products);
    const customers = yield* named(s, "customer", s.text);
    if (customers.length === 1) return yield* customerPlan(s, customers[0]!);
  }
  return ask("I can't answer that one in test mode. No AI model is used here, so I only understand a set of questions, such as these.", HELP);
}

export async function* answerFromRecords(ctx: Ctx, text: string): Step<Reply> {
  const typed = text.trim().replace(/[\s.!?]+$/, "");
  // Spoken entries come with their numbers in words. Questions keep theirs, where "the best one" is not a number.
  const clean = CHANGE.test(typed) ? withDigits(typed) : typed;
  const s: Session = { ctx, text: clean, lower: clean.toLowerCase(), used: new Set() };
  try {
    const plan = PLANS.find(([pattern]) => pattern.test(s.lower))?.[1];
    // "How much rice is left" is about a product, whatever else it sounds like.
    if (plan === lowPlan || plan === salesPlan || !plan) {
      if (/\b(how (many|much)|price|left|do we have|in stock)\b/.test(s.lower) && nameWords(s.text).length) {
        const products = yield* named(s, "product", s.text);
        if (products.length === 1) return yield* productPlan(s, products[0]!);
        if (products.length > 1) return yield* productsPlan(s, products);
      }
    }
    return yield* (plan ?? anythingNamed)(s);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    if (/^✖/.test(error.message)) console.error("The built-in answers sent a tool something it does not take", error.message);
    if (/^✖/.test(error.message)) return ask("I couldn't make sense of a detail in that. Nothing was changed. Try it in other words, or enter it on its own page.");
    return records(/needs the (manager|owner) role/.test(error.message) ? "Your role here doesn't show those figures. Ask a manager or the owner." : `${error.message}${/[.?!]$/.test(error.message) ? "" : "."} Nothing was changed.`);
  }
}
