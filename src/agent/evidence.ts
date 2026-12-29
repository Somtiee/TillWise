/**
 * Turns what a tool returned into the card shown under an answer. It runs the same way whether a model asked for the tool
 * or TILLWISE did, and it only ever copies figures the tool worked out, so the evidence cannot disagree with the records.
 */
import type { Ctx } from "@/core/context";
import type { Money } from "@/core/money";
import { excerpt } from "@/documents/passages";
import { showCell } from "@/reports/format";
import { type CardRow, type EvidenceCard, shortDate, showPeriod } from "./shown";

/** Results come from the registry as unknown. Each builder names the fields of the one query it reads. */
type Any = any;
type Builder = (value: Any, input: Any, ctx: Ctx) => EvidenceCard | null;

const ROWS = 8;
const days = (count: number) => `${count} day${count === 1 ? "" : "s"}`;
export const signed = (value: Money) => (value.minor < 0 ? `−${value.display.replace(/^[-−]/, "")}` : `+${value.display}`);
const percent = (value: number | null) => (value === null ? "" : ` (${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}%)`);

const some = <Row>(rows: Row[], make: (row: Row) => CardRow, total = rows.length) => ({ rows: rows.slice(0, ROWS).map(make), more: Math.max(0, total - Math.min(rows.length, ROWS)) || undefined });
const inPeriod = (type: string, { from, to }: { from: string; to: string }) => `/transactions?type=${type}&period=custom&from=${from}&to=${to}`;
const recordHref = (type: string, id: string) =>
  type === "sale" ? `/transactions/sales/${id}` : type === "purchase" ? `/transactions/purchases/${id}` : type === "stock_loss" ? "/inventory/movements?kind=damage" : `/transactions/${type}/${id}`;

const PROFIT = "Profit is an estimate from recorded sales, average cost and expenses. It is not money in hand.";
const CASH = "Cash and bank as recorded in TILLWISE. Check it against your till and your bank statement.";
const OWED = "Owed is money still to come. It is not counted as cash.";

const late = (row: { daysLate: number }): Pick<CardRow, "tone"> => (row.daysLate > 0 ? { tone: "danger" } : {});

/** What a document is, in one line. */
const paper = (row: Any) => [row.categoryName, row.party ?? row.supplier ?? row.customer, row.reference, row.documentDate && shortDate(row.documentDate)].filter(Boolean).join(" · ");
const passage = (found: Any, question?: string) => (found ? `${found.place ? `${found.place}: ` : ""}${excerpt(found.text, question)}` : undefined);
const charged = (line: Any) => `${line.description}${line.quantity ? `, ${line.quantity}` : ""}${line.unitPrice ? ` at ${line.unitPrice.display}` : ""}${line.place ? ` (${line.place.toLowerCase()})` : ""}`;
const invoices = (title: string): Builder => (v, input) => ({
  title,
  ...some(v.results, (row: Any) => ({
    label: row.title, detail: `${paper(row)}${row.read ? (row.checkedByPerson ? "" : " · not checked by a person yet") : " · nothing could be read"}`, value: row.total?.display, href: row.href,
    quote: input.product && row.lines[0] ? charged(row.lines[0]) : undefined,
  }), v.found),
  empty: "No document of this kind was found.", notes: v.notes,
});

const CARDS: Record<string, Builder> = {
  business_summary: (v) => ({
    title: "Results", period: v.period,
    figures: [
      { label: "Net sales", value: v.revenue.display, note: `${v.salesCount} sale${v.salesCount === 1 ? "" : "s"}` }, { label: "Cost of goods sold", value: v.costOfGoods.display }, { label: "Estimated gross profit", value: v.grossProfit.display },
      { label: "Expenses", value: v.expenses.display }, { label: "Estimated net profit", value: v.netProfit.display, strong: true }, { label: "Money in", value: v.cashIn.display }, { label: "Money out", value: v.cashOut.display },
    ],
    notes: ["Net sales are after discounts and returns and before tax. A sale counts on its day, paid or not.", PROFIT],
    link: { label: "Open finance", href: `/finance?period=custom&from=${v.period.from}&to=${v.period.to}` },
  }),
  compare_periods: (v) => ({
    title: "Two periods side by side", period: v.period,
    table: { columns: ["", showPeriod(v.period), showPeriod(v.before), "Change"], rows: v.lines.map((line: Any) => ({ cells: [line.label, line.now.display, line.before.display, line.change.minor === 0 ? "Same" : `${signed(line.change)}${percent(line.changePercent)}`], mark: line.key === "netProfit" })) },
    notes: [PROFIT],
    link: { label: "Open finance", href: "/finance" },
  }),
  daily_totals: (v, input) => {
    const best = v.reduce((top: Any, day: Any) => (day.revenue.minor > (top?.revenue.minor ?? 0) ? day : top), null);
    return { title: "Day by day", period: input, figures: best ? [{ label: "Best day", value: best.revenue.display, note: shortDate(best.date) }] : [], empty: best ? undefined : "No sales on these days.", link: { label: "See the sales", href: inPeriod("sale", input) } };
  },
  list_sales: (v, input) => ({
    title: "Sales", period: input,
    ...some(v, (sale: Any) => ({ label: `Sale ${sale.number}`, detail: `${shortDate(sale.date)} · ${sale.customer ?? "Walk-in"}${sale.owed.minor ? ` · ${sale.owed.display} still owed` : ""}`, value: sale.total.display, href: `/transactions/sales/${sale.id}` })),
    empty: "No sales in these dates.", link: { label: "See all sales", href: inPeriod("sale", input) },
  }),
  get_sale: (v) => ({
    title: `Sale ${v.number}`, period: { from: v.date, to: v.date },
    figures: [{ label: "Total", value: v.total.display, strong: true }, { label: "Paid", value: v.paid.display }, { label: "Still owed", value: v.owed.display }],
    ...some(v.items, (item: Any) => ({ label: item.name, detail: `${item.quantity} ${item.unit} at ${item.unitPrice.display}`, value: item.total.display })),
    link: { label: "Open the sale", href: `/transactions/sales/${v.id}` },
  }),
  list_expenses: (v, input) => ({
    title: "Expenses", period: input,
    ...some(v, (row: Any) => ({ label: row.description, detail: `${shortDate(row.date)} · ${row.category}`, value: row.amount.display, href: recordHref("expense", row.id) })),
    empty: "No expenses in these dates.", link: { label: "See all expenses", href: inPeriod("expense", input) },
  }),
  list_transactions: (v, input) => ({
    title: "Records", period: input.from && input.to ? { from: input.from, to: input.to } : undefined,
    ...some(v.rows, (row: Any) => ({ label: row.title, detail: `${shortDate(row.date)}${row.party ? ` · ${row.party}` : ""}${row.status === "voided" ? " · voided" : ""}`, value: row.amount.display, href: recordHref(row.type, row.id) }), v.total),
    empty: "Nothing was found.",
  }),
  list_accounts: (v) => (v[0]?.balance ? {
    title: "Recorded cash and bank",
    rows: v.map((account: Any) => ({ label: account.name, detail: account.name.toLowerCase() === account.kind ? undefined : account.kind === "cash" ? "Cash" : "Bank", value: account.balance.display, href: `/finance/accounts/${account.id}` })),
    notes: [CASH, "It leaves out what customers still owe you and what you owe suppliers."],
    link: { label: "Open accounts", href: "/finance/accounts" },
  } : null),
  product_performance: (v) => ({
    title: "What sold", period: v.period,
    ...some(v.rows, (row: Any) => ({ label: row.name, detail: `${row.quantity} ${row.unit} · ${row.grossProfit.display} estimated gross profit`, value: row.sales.display, href: `/inventory/${row.id}` }), v.productsSold),
    empty: "Nothing was sold in these dates.", notes: ["Sales are after discounts and returns, before tax."],
  }),
  slow_products: (v) => ({
    title: `No sale in ${days(v.days)}`,
    figures: v.total ? [{ label: "Money tied up, at cost", value: v.tiedUp.display, strong: true }] : [],
    ...some(v.rows, (row: Any) => ({ label: row.name, detail: `${row.onHand} ${row.unit} · ${row.lastSoldOn ? `last sold ${shortDate(row.lastSoldOn)}` : row.recentlyAdded ? "added recently, not sold yet" : "never sold"}`, value: row.value.display, href: `/inventory/${row.id}` }), v.total),
    empty: "Everything in stock has sold in that time.",
  }),
  list_products: (v, input) => ({
    title: input.lowStockOnly ? "Running low" : "Products",
    ...some(v, (row: Any) => ({ label: row.name, detail: `Reorder at ${row.reorderLevel}`, value: `${row.onHand} ${row.unit}`, ...(row.lowStock && { tone: "warn" as const }), href: `/inventory/${row.id}` })),
    empty: input.lowStockOnly ? "Nothing is at or below its reorder level." : "No product was found.",
    link: { label: "Open inventory", href: input.lowStockOnly ? "/inventory?show=low" : "/inventory" },
  }),
  get_product: (v) => ({
    title: v.name,
    figures: [{ label: "In stock", value: `${v.onHand} ${v.unit}`, strong: true }, { label: "Price", value: v.price.display }, ...(v.cost ? [{ label: "Average cost", value: v.cost.display }] : []), { label: "Reorder at", value: `${v.reorderLevel} ${v.unit}` }, { label: "Sold in 30 days", value: `${v.soldLast30Days} ${v.unit}` }],
    link: { label: "Open the product", href: `/inventory/${v.id}` },
  }),
  stock_overview: (v) => ({
    title: "Stock now",
    figures: [...(v.valueAtCost ? [{ label: "Worth at cost", value: v.valueAtCost.display, strong: true }, { label: "Worth at your prices", value: v.valueAtPrice.display }] : []), { label: "Products", value: String(v.products) }, { label: "Running low", value: String(v.low) }, { label: "Out of stock", value: String(v.out) }],
    notes: v.valueAtCost ? ["Value is what is on the shelf at average cost. Products recorded below zero count as nothing."] : undefined,
    link: { label: "Open inventory", href: "/inventory" },
  }),
  list_customers: (v, input) => ({
    title: input.owingOnly ? "Customers who owe" : "Customers",
    ...some(v, (row: Any) => ({ label: row.name, detail: row.phone ?? undefined, value: row.balance.display, href: `/customers/${row.id}` })),
    empty: input.owingOnly ? "No customer owes anything." : "No customer was found.", notes: input.owingOnly ? [OWED] : undefined,
    link: input.owingOnly ? { label: "Open debts", href: "/customers/debts" } : undefined,
  }),
  customer_debts: (v) => ({
    title: "Unpaid sales",
    figures: [{ label: "Owed to you", value: v.total.display, strong: true }, { label: "Past due", value: v.overdue.display }],
    ...some(v.rows, (row: Any) => ({ label: row.customer.name, detail: `Sale ${row.number} · ${row.daysLate ? `${days(row.daysLate)} late` : `due ${shortDate(row.dueOn)}`}`, value: row.owed.display, href: `/transactions/sales/${row.saleId}`, ...late(row) })),
    empty: "Every sale is paid.", notes: ["Due dates follow each customer's payment terms.", OWED], link: { label: "Open debts", href: "/customers/debts" },
  }),
  get_customer: (v) => ({ title: v.name, figures: [{ label: v.balanceMinor < 0 ? "In credit" : "Owes", value: v.balance.display, strong: true }, ...(v.termsDays ? [{ label: "Payment terms", value: days(v.termsDays) }] : [])], link: { label: "Open the customer", href: `/customers/${v.id}` } }),
  list_suppliers: (v) => ({ title: "Suppliers", ...some(v, (row: Any) => ({ label: row.name, detail: row.phone ?? undefined, value: row.weOwe.display, href: `/suppliers/${row.id}` })), empty: "No supplier was found." }),
  get_supplier: (v) => ({ title: v.name, figures: [{ label: "You owe", value: v.balance.display, strong: true }], link: { label: "Open the supplier", href: `/suppliers/${v.id}` } }),
  supplier_payables: (v) => ({
    title: "Supplier bills to pay",
    figures: [{ label: "You owe", value: v.total.display, strong: true }, { label: "Past due", value: v.overdue.display }],
    ...some(v.rows, (row: Any) => ({ label: row.supplier.name, detail: `${row.reference ? `Invoice ${row.reference}` : `Delivery ${row.number}`} · ${row.hasDueDate ? (row.daysLate ? `${days(row.daysLate)} late` : `due ${shortDate(row.dueOn)}`) : `no due date, received ${shortDate(row.date)}`}`, value: row.owed.display, href: `/transactions/purchases/${row.purchaseId}`, ...late(row) })),
    empty: "Every supplier bill is paid.", notes: ["A bill with no due date counts as due on the day the goods arrived."], link: { label: "Open payables", href: "/suppliers/payables" },
  }),
  list_purchases: (v) => ({ title: "Deliveries", ...some(v, (row: Any) => ({ label: `Delivery ${row.number}`, detail: `${shortDate(row.date)}${row.supplier ? ` · ${row.supplier}` : ""}${row.reference ? ` · ${row.reference}` : ""}`, value: row.total.display, href: `/transactions/purchases/${row.id}` })), empty: "No deliveries." }),
  get_purchase: (v) => ({
    title: `Delivery ${v.number}`, period: { from: v.date, to: v.date },
    figures: [{ label: "Total", value: v.total.display, strong: true }, { label: "Paid", value: v.paid.display }, { label: "Still owed", value: v.owed.display }],
    ...some(v.items, (item: Any) => ({ label: item.name, detail: `${item.quantity} ${item.unit} at ${item.unitCost.display}`, value: item.total.display })),
    link: { label: "Open the delivery", href: `/transactions/purchases/${v.id}` },
  }),
  list_quotations: (v) => ({ title: "Quotations", ...some(v, (row: Any) => ({ label: row.supplier.name, detail: `${shortDate(row.quotedOn)} · ${row.status}${row.expired ? ", ran out" : ""}`, value: row.total.display, href: `/suppliers/quotations/${row.id}` })), empty: "No quotations were found.", link: { label: "Open quotations", href: "/suppliers/quotations" } }),
  get_quotation: (v) => ({
    title: `Quotation from ${v.supplier.name}`, period: { from: v.quotedOn, to: v.quotedOn },
    figures: [{ label: "Total", value: v.total.display, strong: true }, { label: "Delivery", value: v.deliveryFee.display }, ...(v.deliveryDays === null ? [] : [{ label: "Arrives in", value: days(v.deliveryDays) }]), ...(v.validUntil ? [{ label: "Valid until", value: shortDate(v.validUntil) }] : []), ...(v.paymentTerms ? [{ label: "Payment", value: v.paymentTerms }] : [])],
    ...some(v.items, (item: Any) => ({ label: item.name, detail: `${item.quantity} ${item.unit} at ${item.unitCost.display}`, value: item.total.display })),
    notes: [v.conditions && `Conditions: ${v.conditions}`, v.expired && "This quotation has run out."].filter(Boolean),
    link: { label: "Open the quotation", href: `/suppliers/quotations/${v.id}` },
  }),
  compare_quotations: (v) => ({
    title: "Quotations side by side",
    table: {
      columns: ["", ...v.quotes.map((quote: Any) => quote.supplier.name)],
      rows: [
        ...v.lines.map((line: Any) => ({ cells: [line.name, ...line.cells.map((cell: Any) => (cell.missing ? "Not quoted" : `${(cell.perUnit ?? cell.unitCost).display} a ${cell.perUnit ? line.unit : cell.unit}${cell.isLowest ? " ✓" : ""}`))] })),
        { cells: ["Delivery", ...v.quotes.map((quote: Any) => `${quote.deliveryFee.display}${quote.deliveryDays === null ? "" : `, ${days(quote.deliveryDays)}`}`)] },
        { cells: ["Total", ...v.quotes.map((quote: Any) => quote.total.display)], mark: true },
      ],
    },
    notes: [...(v.totalsComparable ? [] : ["The totals do not cover the same goods, so they can't be set against each other.", ...v.why.slice(0, 3)]), "✓ marks the lowest price for a line. Weigh delivery time and terms as well."],
    link: { label: "Open the comparison", href: `/suppliers/quotations/compare?${v.quotes.map((quote: Any) => `ids=${quote.id}`).join("&")}` },
  }),
  quotation_price_history: (v) => ({
    title: `${v.supplier.name} against what you paid before`,
    table: { columns: ["Product", "Quoted", "Last paid", "Difference"], rows: v.lines.map((line: Any) => ({ cells: [line.name, `${line.quoted.display} a ${line.unit}`, line.lastPaid ? line.lastPaid.display : "—", line.lastPaid ? (line.change.minor === 0 ? "Same" : `${signed(line.change)}${percent(line.changePercent)}`) : line.why] })) },
    notes: v.lines.filter((line: Any) => line.lastPaid).slice(0, 4).map((line: Any) => `${line.name}: last bought ${shortDate(line.lastPaidOn)} from ${line.lastSupplier}. Lowest paid ${line.lowestPaid.display}.`),
    link: { label: "Open the quotation", href: `/suppliers/quotations/${v.id}` },
  }),
  list_purchase_orders: (v) => ({
    title: "Purchase orders",
    ...some(v, (row: Any) => ({ label: `PO #${row.number} · ${row.supplier.name}`, detail: `${row.status === "partial" ? "Part received" : row.status[0].toUpperCase() + row.status.slice(1)} · ${row.percentReceived}% arrived${row.expectedOn ? ` · expected ${shortDate(row.expectedOn)}` : ""}`, value: row.total.display, href: `/suppliers/orders/${row.id}` })),
    empty: "No purchase orders.", link: { label: "Open orders", href: "/suppliers/orders" },
  }),
  get_purchase_order: (v) => ({
    title: `PO #${v.number} · ${v.supplier.name}`, figures: [{ label: "Total", value: v.total.display, strong: true }, { label: "Arrived", value: `${v.percentReceived}%` }],
    ...some(v.items, (item: Any) => ({ label: item.name, detail: `${item.received} of ${item.ordered} ${item.unit} arrived`, value: item.outstandingMilli ? `${item.outstanding} to come` : "All here" })),
    link: { label: "Open the order", href: `/suppliers/orders/${v.id}` },
  }),
  list_documents: (v) => ({
    title: "Documents",
    ...some(v.rows, (row: Any) => ({ label: row.title, detail: [row.categoryName, row.supplier?.name ?? row.customer?.name, row.reference, row.documentDate && shortDate(row.documentDate), row.links.length && row.links.map((link: Any) => link.label).join(", ")].filter(Boolean).join(" · "), href: `/documents/${row.id}` }), v.total),
    empty: "No document was found.", link: { label: "Open documents", href: "/documents" },
  }),
  get_document: (v) => {
    const fields = v.reviewed ?? v.proposed;
    return {
      title: v.title,
      figures: fields ? Object.entries({ supplier: "Supplier", customer: "Customer", invoiceNumber: "Number", invoiceDate: "Date", dueDate: "Due", total: "Total", paymentTerms: "Payment terms" }).flatMap(([key, label]) => (fields[key]?.value ? [{ label, value: /Date$/.test(key) ? shortDate(fields[key].value) : fields[key].value, strong: key === "total" }] : [])) : [],
      ...(fields?.items?.length ? some(fields.items, (item: Any) => ({ label: item.description, detail: [item.quantity, item.unitCost && `at ${item.unitCost}`].filter(Boolean).join(" ") || undefined, value: item.total ?? undefined })) : {}),
      notes: [fields ? (v.reviewed ? "A person has checked these details." : "Read by TILLWISE and not checked by a person yet.") : "No details have been read from this file.", ...(v.links.length ? [`Attached to ${v.links.map((link: Any) => link.label).join(", ")}.`] : [])],
      link: { label: "Open the document", href: `/documents/${v.id}` },
    };
  },
  read_document_text: (v) => ({ title: v.title, notes: [v.note ?? `Part ${v.part} of ${v.parts} was read.`], link: { label: "Open the document", href: `/documents/${v.id}` } }),
  search_documents: (v) => ({
    title: v.question ? "Found in your documents" : "Documents",
    ...some(v.results, (row: Any) => ({ label: row.title, detail: [paper(row), row.matched.join(", ").toLowerCase()].filter(Boolean).join(" · "), quote: passage(row.passages[0], v.question ?? undefined), href: row.href }), Math.max(v.results.length, v.question ? 0 : v.found)),
    empty: "Nothing in your documents matches.",
    notes: [...(v.note ? [v.note] : []), ...(v.question && v.results.length ? ["The words are copied from the files. Open one to see them in place."] : [])],
    link: { label: "Search documents", href: v.question ? `/documents/search?q=${encodeURIComponent(v.question)}` : "/documents" },
  }),
  retrieve_document: (v, input) => ({
    title: v.title,
    figures: v.fields.map((field: Any) => ({ label: field.label, value: /^(Date|Due)$/.test(field.label) ? shortDate(field.value) : field.value, strong: field.label === "Total", note: field.place ?? undefined })),
    rows: v.passages.slice(0, 3).map((found: Any) => ({ label: found.place ?? "In the text", quote: excerpt(found.text, input.question, 320), href: v.href })),
    notes: [...(v.fields.length && v.checkedByPerson ? ["A person has checked these details."] : []), ...(v.note ? [v.note] : [])],
    link: { label: "Open the document", href: v.href },
  }),
  find_supplier_invoice: invoices("Supplier invoices"),
  find_customer_receipt: invoices("Receipts"),
  compare_uploaded_quotations: (v) => ({
    title: "Uploaded quotations side by side",
    ...some(v.goods.flatMap((goods: Any) => goods.offers.map((offer: Any) => ({ goods, offer }))), ({ goods, offer }: Any) => ({
      label: offer.supplier, detail: `${goods.name}${offer.quantity ? `, ${offer.quantity}` : ""}${offer.place ? ` · ${offer.place.toLowerCase()}` : ""}${offer.lowest ? " · lowest unit price" : ""}`, value: offer.unitPrice?.display ?? "No price", href: offer.href, ...(offer.lowest && { tone: "ok" as const }),
    })),
    empty: "No prices were found in uploaded quotations.", notes: v.notes, link: { label: "Open the quotations", href: "/documents?category=supplier_quotation" },
  }),
  compare_documents: (v) => ({
    title: "Two documents side by side",
    table: {
      columns: ["", v.documents[0].title, v.documents[1].title],
      rows: [
        ...v.fields.map((field: Any) => ({ cells: [field.label, field.first ?? "—", field.second ?? "—"], mark: !field.same })),
        ...v.items.map((item: Any) => {
          const side = (which: "first" | "second") => (item.quantity[which] || item.total[which] ? [item.quantity[which], item.unitCost[which] && `at ${item.unitCost[which]}`, item.total[which] && `= ${item.total[which]}`].filter(Boolean).join(" ") : "Not listed");
          return { cells: [item.name, side("first"), side("second")], mark: item.onlyIn !== null || !item.quantity.same || !item.unitCost.same || !item.total.same };
        }),
      ],
    },
    empty: v.fields.length || v.items.length ? undefined : "No details have been read from either file, so there is nothing to compare.",
    notes: ["Lines in bold are different.", ...v.documents.filter((one: Any) => !one.checkedByPerson).map((one: Any) => `${one.title}: ${one.read ? "not checked by a person yet" : "nothing could be read"}.`)],
    link: { label: "Open the first document", href: `/documents/${v.documents[0].id}` },
  }),
  needs_attention: (v) => ({ title: "Needs attention", ...some(v, (item: Any) => ({ label: item.title, detail: item.note, href: item.href, ...(item.late && { tone: "danger" as const }) })), empty: "Nothing needs you right now." }),
  list_reminders: (v) => ({ title: "Reminders", ...some(v, (row: Any) => ({ label: row.title, detail: `${row.done ? "Done" : row.overdue ? "Was due" : "Due"} ${shortDate(row.dueOn)}${row.customer ? ` · ${row.customer.name}` : row.supplier ? ` · ${row.supplier.name}` : ""}`, ...(row.overdue && { tone: "danger" as const }) })), empty: "No reminders.", link: { label: "Open reminders", href: "/reminders" } }),
  get_report: (v, _input, ctx) => ({
    title: `${v.doc.title} · ${v.stamp.reference}`, period: v.doc.period ?? undefined,
    figures: v.doc.summary.map((figure: Any) => ({ label: figure.label, value: showCell(figure.value, figure.type, ctx.business.currency, { dateStyle: "long", moneyStyle: "symbol" }), strong: figure.strong })),
    notes: v.doc.notes.slice(0, 2), link: { label: "Open the report, PDF and Excel", href: `/reports/${v.id}` },
  }),
  list_reports: (v) => ({ title: "Reports", ...some(v.rows, (row: Any) => ({ label: row.title, detail: `${row.reference}${row.from && row.to ? ` · ${showPeriod(row)}` : ""}`, href: `/reports/${row.id}` }), v.total), empty: "No reports have been made.", link: { label: "Open reports", href: "/reports" } }),
  generate_report: (v) => (v.status === "executed" ? { title: v.result.reference, notes: ["The report is saved with your other reports."], link: { label: "Open the report, PDF and Excel", href: `/reports/${v.result.reportId}` } } : null),
};

export function evidenceFor(ctx: Ctx, name: string, input: unknown, value: unknown): EvidenceCard | null {
  return CARDS[name]?.(value, input ?? {}, ctx) ?? null;
}
