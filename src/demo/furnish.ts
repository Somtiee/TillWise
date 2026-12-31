/**
 * The parts of a demo shop that need files and conversations: sample papers, a saved report, and questions already asked.
 * All of it goes through what people use. None of it is needed for the shop to work, so a partner that is down is only logged.
 */
import { randomUUID } from "node:crypto";
import { runTurn } from "@/agent/turn";
import { runChecks } from "@/background/run";
import { type Ctx, today } from "@/core/context";
import { log } from "@/core/log";
import { runQuery, submitCommand } from "@/core/operations";
import type { CategoryKey } from "@/documents/categories";
import { processDocument } from "@/documents/process";
import { uploadDocument } from "@/documents/upload";
import { findCommand, findQuery } from "@/modules/registry";
import { keepReport } from "@/reports/keep";
import { samplePaper } from "./paper";

const attempt = async (what: string, work: () => Promise<unknown>) => {
  try {
    await work();
  } catch (error) {
    log("warn", "demo shop is missing something", { what, error });
  }
};

export async function furnishDemo(ctx: Ctx): Promise<void> {
  const ago = (days: number) => today(ctx.business.timezone, new Date(Date.now() - days * 86_400_000));
  const suppliers = (await runQuery(ctx, findQuery("list_suppliers"), {})) as unknown as { id: string; name: string }[];
  const supplierId = (name: string) => suppliers.find((supplier) => supplier.name === name)?.id;

  const paper = (fileName: string, kind: CategoryKey, from: string, title: string, blocks: Parameters<typeof samplePaper>[1]) =>
    attempt(fileName, async () => {
      const stored = await uploadDocument(ctx, { fileName: `${fileName}.pdf`, claimedType: "application/pdf", bytes: await samplePaper(title, blocks), key: randomUUID(), kind, supplierId: supplierId(from) });
      if (stored.status === "stored") await processDocument(ctx, stored.documentId);
    });

  await Promise.all([
    paper("Northgate invoice NG-0412", "supplier_invoice", "Northgate Grains", "INVOICE", [
      `Supplier: Northgate Grains\nBill to: Oakline Stores\nInvoice number: NG-0412\nInvoice date: ${ago(5)}\nDue date: ${ago(-4)}`,
      "Description            Quantity    Unit price    Amount\nTomato paste 400g      120         800.00        96,000.00\nFlour 10kg             10          9,300.00      93,000.00",
      "Subtotal: NGN 189,000.00\nTotal: NGN 189,000.00\nPayment terms: Pay within 9 days",
    ]),
    paper("Savanna quotation SV-118", "supplier_quotation", "Savanna Commodities", "QUOTATION", [
      `Supplier: Savanna Commodities\nTo: Oakline Stores\nQuotation number: SV-118\nDate: ${ago(2)}`,
      "Description            Quantity    Unit price    Amount\nRice 50kg              20          60,200.00     1,204,000.00\nBrown beans            100         1,520.00      152,000.00\nFlour 10kg             30          9,100.00      273,000.00\nDelivery               1           38,000.00     38,000.00",
      "Total: NGN 1,667,000.00\nPayment terms: Half before delivery\nDelivery within 7 days",
    ]),
    paper("Palmline supply agreement", "contract", "Palmline Oils", "SUPPLY AGREEMENT", [
      `Between Palmline Oils and Oakline Stores, from ${ago(120)}.`,
      "1. Prices. Palmline Oils keeps the price of Vegetable oil 5L for 30 days after each quotation.",
      "2. Haulage. The buyer pays for haulage on any order under 30 bottles. Larger orders are delivered free.",
      "3. Damaged goods. Oakline Stores reports dented or leaking bottles within 3 days of delivery, and Palmline Oils replaces them.",
      "4. Late payment. An invoice unpaid 21 days after its due date stops new deliveries until it is settled.",
      "5. Ending. Either side may end this agreement with 60 days' notice in writing.",
    ]),
  ]);

  await attempt("report", async () => {
    const to = ago(0);
    const made = await submitCommand(ctx, findCommand("generate_report"), { kind: "monthly_summary", params: { from: ago(30), to } }, randomUUID());
    if (made.status === "executed") await keepReport(ctx, made.result.reportId as string, randomUUID());
  });

  // Answered from the records by TILLWISE itself, so the shop opens with real answers and no model has been used.
  const ask = (texts: string[]) =>
    attempt("conversation", async () => {
      let conversationId: string | undefined;
      for (const text of texts) for await (const event of runTurn(ctx, { conversationId, text, withoutAi: true })) if (event.type === "start") conversationId = event.conversationId;
    });
  await ask(["Sold two bags of rice to Adaeze O., she paid by transfer"]);
  await ask(["How did we do this month?", "Who owes me money?"]);

  await attempt("scheduled checks", () => runChecks(ctx, "person", ["daily_summary", "low_stock", "overdue_customers", "supplier_bills", "documents"]));
}
