import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/core/context";
import { submitCommand } from "@/core/operations";
import { withTenant } from "@/db/tenant";
import { inspectFile } from "@/documents/inspect";
import { processDocument } from "@/documents/process";
import { uploadDocument, type UploadRequest } from "@/documents/upload";
import { readDate, readDecimal } from "@/documents/values";
import { zipFiles } from "@/documents/zip";
import { beginUpload, locateFile } from "@/modules/documents";
import { storeNamed } from "@/storage";
import { boxStore } from "@/storage/box";
import { localStore } from "@/storage/local";
import { docxOf, invoicePdf, pdfOf, PNG, xlsxOf } from "./files";
import { addMember, execute, newBusiness, newProduct, query, submit } from "./helpers";
import { unzipSync, zipSync } from "fflate";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "tillwise-files-"));
  vi.stubEnv("STORAGE_DIR", dir);
  vi.stubEnv("STORAGE_PROVIDER", "local");
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const put = async (ctx: Ctx, fileName: string, bytes: Buffer, more: Partial<UploadRequest> = {}) => {
  const result = await uploadDocument(ctx, { fileName, claimedType: "", bytes, key: randomUUID(), ...more });
  if (result.status !== "stored") throw new Error(`Not stored: ${JSON.stringify(result)}`);
  return result.documentId;
};
const read = async (ctx: Ctx, id: string) => {
  await processDocument(ctx, id);
  return query(ctx, "get_document", { documentId: id });
};
const fetchBytes = async (ctx: Ctx, id: string) => {
  const file = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => locateFile({ ...ctx, tx }, id));
  return storeNamed(file.provider).get(file.storageId);
};

describe("checking what a file is", () => {
  it("accepts the supported kinds by their contents", async () => {
    const sheet = await xlsxOf([{ sheet: "Stock", data: [["Name"], ["Rice"]] }]);
    const cases: [string, string, Buffer, string][] = [
      ["a.pdf", "application/pdf", await invoicePdf(), "application/pdf"],
      ["a.docx", "", docxOf(["Hello"]), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      ["a.xlsx", "application/octet-stream", sheet, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
      ["a.csv", "application/vnd.ms-excel", Buffer.from("name,price\nRice,10"), "text/csv"],
      ["a.PNG", "image/png", PNG, "image/png"],
      ["a.txt", "text/plain", Buffer.from("Hello"), "text/plain"],
      ["a.jpeg", "image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]), "image/jpeg"],
    ];
    for (const [name, type, bytes, mimeType] of cases) expect(inspectFile(name, type, bytes).mimeType).toBe(mimeType);
  });

  it("refuses programs, lies, macros, bombs and empty files", async () => {
    const program = Buffer.from("MZ\u0000\u0003 this program cannot be run", "latin1");
    const refuse = (name: string, type: string, bytes: Buffer, words: RegExp) => expect(() => inspectFile(name, type, bytes), name).toThrow(words);
    refuse("setup.exe", "application/pdf", program, /not accepted/);
    refuse("invoice.pdf", "application/pdf", program, /not really a \.pdf/);
    refuse("invoice.pdf.exe", "application/pdf", await invoicePdf(), /not accepted/);
    refuse("photo.png", "image/png", await invoicePdf(), /not really/);
    refuse("a.pdf", "text/html", await invoicePdf(), /contents are not/);
    refuse("page.csv", "text/csv", Buffer.from("<html><script>alert(1)</script>"), /not really/);
    refuse("a.docx", "", docxOf(["x"], [], { "word/vbaProject.bin": new Uint8Array([1]) }), /macros/);
    refuse("a.xlsx", "", docxOf(["x"]), /not really/);
    refuse("a.docx", "", Buffer.from("PK\u0003\u0004broken", "latin1"), /damaged/);
    refuse("a.docx", "", Buffer.from(zipSync({ "[Content_Types].xml": new Uint8Array(101 * 1024 * 1024) })), /unpacks/);
    refuse("a.pdf", "", Buffer.alloc(0), /empty/);
    refuse("noending", "", PNG, /ending/);
  });

  it("keeps to the size limit that was set", () => {
    vi.stubEnv("MAX_UPLOAD_MB", "1");
    expect(() => inspectFile("a.txt", "", Buffer.alloc(1024 * 1024 + 1, 65))).toThrow(/bigger than 1 MB/);
    expect(inspectFile("a.txt", "", Buffer.alloc(1024 * 1024, 65)).family).toBe("text");
    vi.stubEnv("MAX_UPLOAD_MB", "");
  });

  it("never lets a name become a path", async () => {
    expect(inspectFile("../../etc/pass\u202ewd.png", "", PNG).fileName).toBe("passwd.png");
    expect(inspectFile("C:\\Users\\me\\logo.png", "", PNG).fileName).toBe("logo.png");
    const store = localStore(dir);
    for (const id of ["../secret", "/etc/passwd", "a/b", `${randomUUID()}/../${randomUUID()}`]) await expect(store.get(id)).rejects.toThrow(/not found/);
  });
});

describe("the vault", () => {
  it("keeps a file and gives back the same bytes, with nothing half-written left over", async () => {
    const owner = await newBusiness();
    const bytes = await invoicePdf();
    const id = await put(owner, "Northgate invoice.pdf", bytes, { kind: "supplier_invoice", claimedType: "application/pdf" });
    expect(await fetchBytes(owner, id)).toEqual(bytes);
    const document = await query(owner, "get_document", { documentId: id });
    expect(document).toMatchObject({ title: "Northgate invoice", fileName: "Northgate invoice.pdf", category: "supplier_invoice", categoryName: "Supplier invoice", mimeType: "application/pdf", sizeBytes: bytes.length, status: "queued", storage: "local" });
    expect(document.sha256).toMatch(/^[0-9a-f]{64}$/);
    const kept = readdirSync(path.join(dir, owner.business.id));
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("notices the same file again, and keeps a copy only when asked", async () => {
    const owner = await newBusiness();
    const id = await put(owner, "a.png", PNG);
    const again = { fileName: "renamed.png", claimedType: "image/png", bytes: PNG };
    expect(await uploadDocument(owner, { ...again, key: randomUUID() })).toMatchObject({ status: "duplicate", existing: { id, title: "a" } });
    await put(owner, "renamed.png", PNG, { allowDuplicate: true });
    expect((await query(owner, "list_documents")).total).toBe(2);
    // Another business has never seen it, and is not told about it.
    const other = await newBusiness("Other");
    expect((await uploadDocument(other, { ...again, key: randomUUID() })).status).toBe("stored");
  });

  it("a storage failure leaves a failed document, not a broken one", async () => {
    const owner = await newBusiness();
    vi.stubEnv("STORAGE_DIR", path.resolve("package.json"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(put(owner, "a.png", PNG)).rejects.toThrow(/could not be stored/);
    quiet.mockRestore();
    vi.stubEnv("STORAGE_DIR", dir);
    const { rows } = await query(owner, "list_documents");
    expect(rows).toMatchObject([{ status: "failed", error: expect.stringMatching(/could not be stored/) }]);
    await expect(fetchBytes(owner, rows[0].id)).rejects.toThrow(/never fully uploaded/);
    // It does not count as a copy, so trying again works.
    await put(owner, "a.png", PNG);
  });

  it("refuses uploads in production until somebody has chosen where files go", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STORAGE_PROVIDER", undefined);
    await expect(put(await newBusiness(), "a.png", PNG)).rejects.toThrow(/not set up/);
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("STORAGE_PROVIDER", "local");
  });

  it("one business cannot see, open, change or attach another's documents", async () => {
    const [mine, theirs] = [await newBusiness(), await newBusiness("Rival")];
    const id = await put(theirs, "secret.png", PNG);
    const sale = await newProduct(theirs);
    const own = await put(mine, "mine.png", PNG);
    expect((await query(mine, "list_documents")).rows).toHaveLength(1);
    await expect(query(mine, "get_document", { documentId: id })).rejects.toThrow(/not found/);
    await expect(fetchBytes(mine, id)).rejects.toThrow(/not found/);
    await expect(submit(mine, "update_document", { documentId: id, title: "Taken" })).rejects.toThrow(/not found/);
    await expect(submit(mine, "archive_documents", { documentIds: [id] })).rejects.toThrow(/not found/);
    await expect(submit(mine, "link_document", { documentId: own, record: { type: "product", id: sale } })).rejects.toThrow(/not found/);
  });

  it("staff see sales papers and their own uploads, and nothing about costs", async () => {
    const owner = await newBusiness();
    const staff = await addMember(owner, "staff");
    const contract = await put(owner, "contract.png", PNG, { kind: "contract" });
    await put(owner, "receipt.png", PNG, { kind: "sales_receipt", allowDuplicate: true });
    const own = await put(staff, "statement.txt", Buffer.from("mine"), { kind: "bank_statement" });
    const seen = (await query(staff, "list_documents")).rows.map((row: { title: string }) => row.title);
    expect(seen.sort()).toEqual(["receipt", "statement"]);
    await expect(fetchBytes(staff, contract)).rejects.toThrow(/not found/);
    await expect(submit(staff, "archive_documents", { documentIds: [own] })).rejects.toThrow();
    // Learning that a private file exists would also be telling.
    expect((await uploadDocument(staff, { fileName: "c.png", claimedType: "", bytes: PNG, key: randomUUID() })).status).toBe("duplicate");
    expect((await query(staff, "document_overview")).total).toBe(2);
  });

  it("renames, sorts into own categories, searches inside, and archives", async () => {
    const owner = await newBusiness();
    const { categoryId } = await execute(owner, "create_document_category", { name: "Permits" });
    await expect(submit(owner, "create_document_category", { name: "permits" })).rejects.toThrow(/already/);
    const id = await put(owner, "scan 1.txt", Buffer.from("Trading permit issued by the council"));
    await read(owner, id);
    await execute(owner, "update_document", { documentId: id, title: "Trading permit", category: categoryId, documentDate: "2026-01-05", reference: "TP-9", notes: "Renew yearly" });
    expect(await query(owner, "get_document", { documentId: id })).toMatchObject({ title: "Trading permit", fileName: "scan 1.txt", categoryName: "Permits", documentDate: "2026-01-05", reference: "TP-9", notes: "Renew yearly" });
    for (const search of ["council", "tp-9", "yearly"]) expect((await query(owner, "list_documents", { search })).total, search).toBe(1);
    expect((await query(owner, "list_documents", { search: "nothing" })).total).toBe(0);
    expect((await query(owner, "list_documents", { category: categoryId })).total).toBe(1);
    await execute(owner, "update_document", { documentId: id, reference: "" });
    expect((await query(owner, "get_document", { documentId: id })).reference).toBeNull();
    await execute(owner, "archive_documents", { documentIds: [id] });
    expect((await query(owner, "list_documents")).total).toBe(0);
    expect((await query(owner, "list_documents", { archived: true })).total).toBe(1);
    expect((await query(owner, "get_document", { documentId: id })).history.map((event: { action: string }) => event.action)).toEqual(
      ["document.archived", "document.changed", "document.changed", "document.read", "document.reading", "document.uploaded", "document.started"],
    );
  });

  it("attaches to a delivery, knows the supplier from it, and can be detached", async () => {
    const owner = await newBusiness();
    const productId = await newProduct(owner);
    const { supplierId } = await execute(owner, "create_supplier", { name: "Northgate Grains" });
    const { purchaseId } = await execute(owner, "receive_stock", { supplierId, items: [{ productId, quantity: "10", unitCost: "1000" }] });
    const id = await put(owner, "a.png", PNG, { kind: "supplier_invoice" });
    const record = { type: "purchase", id: purchaseId };
    const { linkId } = await execute(owner, "link_document", { documentId: id, record });
    await expect(submit(owner, "link_document", { documentId: id, record })).rejects.toThrow(/already/);
    expect(await query(owner, "get_document", { documentId: id })).toMatchObject({ status: "linked", supplier: { id: supplierId }, links: [{ type: "purchase", id: purchaseId }] });
    expect((await query(owner, "list_documents", { record })).total).toBe(1);
    await execute(owner, "unlink_document", { linkId });
    expect(await query(owner, "get_document", { documentId: id })).toMatchObject({ status: "uploaded", links: [] });
    await execute(owner, "link_document", { documentId: id, record });
  });

  it("the internal steps cannot be reached from outside", async () => {
    const { POST } = await import("@/app/api/commands/[name]/route");
    expect(beginUpload.internal).toBe(true);
    const response = await POST(new Request("http://localhost/x", { method: "POST", body: "{}", headers: { "content-type": "application/json", "idempotency-key": randomUUID() } }), { params: Promise.resolve({ name: "finish_document_upload" }) } as never);
    expect(response.ok).toBe(false);
    const { copilotTools } = (await import("@/modules/registry")) as unknown as { copilotTools?: unknown };
    expect(JSON.stringify(copilotTools ?? "")).not.toContain("begin_document_upload");
  });

  it("puts chosen files in one ZIP without losing any that share a name", () => {
    const zip = unzipSync(zipFiles([{ name: "a.png", bytes: PNG }, { name: "a.png", bytes: PNG }, { name: "../b.png", bytes: PNG }]));
    expect(Object.keys(zip).sort()).toEqual(["-b.png", "a (2).png", "a.png"]);
  });
});

describe("reading documents", () => {
  it("finds the figures on a text PDF, says where each came from, and waits for a person", async () => {
    const owner = await newBusiness();
    await execute(owner, "create_supplier", { name: "Northgate Grains" });
    const before = await query(owner, "business_summary", { from: "2000-01-01", to: "2100-01-01" });
    const id = await put(owner, "ng.pdf", await invoicePdf(), { kind: "supplier_invoice" });
    const document = await read(owner, id);
    expect(document.status).toBe("awaiting_review");
    const { proposed } = document;
    const values = Object.fromEntries(Object.entries(proposed).filter(([key]) => key !== "items").map(([key, field]) => [key, (field as { value: string }).value]));
    expect(values).toEqual({ supplier: "Northgate Grains", customer: "Test Shop", invoiceNumber: "NG-2041", invoiceDate: "2026-12-12", dueDate: "2027-01-11", subtotal: "656250.00", tax: "49218.75", total: "705468.75", paymentTerms: "30 days" });
    expect(proposed.total.source).toEqual({ page: 1, quote: expect.stringContaining("Total due") });
    expect(proposed.items).toMatchObject([
      { description: "Rice 50kg", quantity: "10", unitCost: "62000.00", total: "620000.00", source: { page: 1 } },
      { description: "Brown beans", quantity: "25", unitCost: "1450.00", total: "36250.00" },
    ]);
    // Nothing was posted from it.
    expect(await query(owner, "business_summary", { from: "2000-01-01", to: "2100-01-01" })).toEqual(before);

    await execute(owner, "review_document", { documentId: id, fields: { ...proposed, invoiceNumber: { value: "NG-2041A", source: null } } });
    const after = await query(owner, "get_document", { documentId: id });
    expect(after).toMatchObject({ status: "approved", reference: "NG-2041A", documentDate: "2026-12-12", reviewed: { invoiceNumber: { value: "NG-2041A" } }, proposed: { invoiceNumber: { value: "NG-2041" } } });
    await expect(submit(owner, "review_document", { documentId: id, fields: { items: [], total: { value: "lots", source: null } } })).rejects.toThrow();
  });

  it("attaches the supplier whose name is exactly the one checked, and guesses at nothing else", async () => {
    const owner = await newBusiness();
    const staff = await addMember(owner, "staff");
    const { supplierId } = await execute(owner, "create_supplier", { name: "Exact Match Foods" });
    const check = async (ctx: Ctx, name: string) => {
      const documentId = await put(ctx, "exact.pdf", await invoicePdf(`EX-${randomUUID().slice(0, 8)}`), { kind: "supplier_invoice" });
      await execute(ctx, "review_document", { documentId, fields: { items: [], supplier: { value: name, source: null } } });
      return (await query(owner, "get_document", { documentId })).supplier?.id ?? null;
    };
    expect(await check(owner, "exact match foods ")).toBe(supplierId);
    expect(await check(owner, "Exact Match")).toBeNull();
    expect(await check(staff, "Exact Match Foods")).toBeNull();
  });

  it("reads Word, Excel and CSV", async () => {
    const owner = await newBusiness();
    const word = await read(owner, await put(owner, "a.docx", docxOf(["Acme Foods", "Invoice number: A-1"], [["Item", "Qty", "Price", "Amount"], ["Beans", "2", "500", "1,000"], ["Total", "", "", "1,000"]]), { kind: "supplier_invoice" }));
    expect(word).toMatchObject({ status: "awaiting_review", proposed: { invoiceNumber: { value: "A-1" }, total: { value: "1000" }, items: [{ description: "Beans", quantity: "2" }] } });
    const sheet = await read(owner, await put(owner, "a.xlsx", await xlsxOf([{ sheet: "Prices", data: [["Product", "Price"], ["Rice", 62000.5]] }])));
    expect(sheet).toMatchObject({ status: "uploaded", text: "Product\tPrice\nRice\t62000.5" });
    const csv = await read(owner, await put(owner, "a.csv", Buffer.from('name;note\n"Rice; long";Fine')));
    expect(csv.text).toBe("name\tnote\nRice; long\tFine");
  });

  it("does not pretend to read pictures and scans", async () => {
    const owner = await newBusiness();
    for (const [name, bytes] of [["photo.png", PNG], ["scan.pdf", await pdfOf([])]] as const) {
      const document = await read(owner, await put(owner, name, bytes, { kind: "supplier_invoice" }));
      expect(document, name).toMatchObject({ status: "queued", error: expect.stringMatching(/cannot read/), proposed: null, text: null });
    }
    // A person can still type the details in.
    const { rows } = await query(owner, "list_documents");
    await execute(owner, "review_document", { documentId: rows[0].id, fields: { items: [], total: { value: "500", source: null } } });
    expect((await query(owner, "get_document", { documentId: rows[0].id })).status).toBe("approved");
  });

  it("says so when a file is broken, and can try again", async () => {
    const owner = await newBusiness();
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const id = await put(owner, "bad.pdf", Buffer.from("%PDF-1.4 nothing here"));
    expect(await read(owner, id)).toMatchObject({ status: "failed", error: expect.stringMatching(/could not be read/) });
    expect((await read(owner, id)).status).toBe("failed");
    quiet.mockRestore();
  });

  it("only takes one reading at a time", async () => {
    const owner = await newBusiness();
    const id = await put(owner, "a.txt", Buffer.from("hello"));
    const { startReading } = await import("@/modules/documents");
    await submitCommand(owner, startReading, { documentId: id }, randomUUID());
    await expect(submitCommand(owner, startReading, { documentId: id }, randomUUID())).rejects.toThrow(/not waiting/);
  });

  it("understands the ways people write dates and amounts, and gives up on unclear ones", () => {
    const dates = { "2026-12-05": "2026-12-05", "05/12/2026": "2026-12-05", "5.12.26": "2026-12-05", "5th December 2026": "2026-12-05", "Dec 5, 2026": "2026-12-05", "31/02/2026": null, "05/13/2026": null, soon: null, "": null };
    for (const [text, date] of Object.entries(dates)) expect(readDate(text), text).toBe(date);
    expect(readDate("12/05/2026", "mdy")).toBe("2026-12-05");
    const amounts = { "1,500.50": "1500.50", "₦1,500": "1500", "NGN 2 500": "2500", "N1,200": "1200", "1.500,50": "1500.50", "(200)": "-200", "-5": "-5", "$-5": "-5", "1,00,000": "100000", "12,5": "12.5", "1500/-": "1500", "1,5000": null, "12kg": null, abc: null, "": null, "007": "7", "1e5": null };
    for (const [text, amount] of Object.entries(amounts)) expect(readDecimal(text), text).toBe(amount);
  });
});

describe("Box, against a stand-in for its documented API", () => {
  it("uploads with the attributes first, and downloads through a redirect", async () => {
    const files = new Map<string, Buffer>();
    let seen = "";
    const server = createServer((request, response) => {
      const parts: Buffer[] = [];
      request.on("data", (part) => parts.push(part)).on("end", () => {
        const url = request.url!;
        if (request.method === "POST" && url === "/box/files/content") {
          seen = Buffer.concat(parts).toString("latin1");
          files.set("777", PNG);
          return response.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ total_count: 1, entries: [{ id: "777", type: "file" }] }));
        }
        if (url === "/box/files/777/content") return response.writeHead(302, { location: "/dl/777" }).end();
        if (url === "/dl/777") return response.writeHead(200).end(files.get("777"));
        if (url === "/box/files/202/content") return response.writeHead(202, { "retry-after": "5" }).end();
        response.writeHead(404).end();
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    const box = boxStore({ folderId: "42", baseUrl: async () => `http://127.0.0.1:${port}/box` });
    const businessId = randomUUID();
    const id = await box.put({ businessId, bytes: PNG, mimeType: "image/png" });
    expect(id).toBe("777");
    expect(seen.indexOf('name="attributes"')).toBeGreaterThan(-1);
    expect(seen.indexOf('name="attributes"')).toBeLessThan(seen.indexOf('name="file"'));
    expect(seen).toContain('"parent":{"id":"42"}');
    expect(seen).toContain(PNG.toString("latin1"));
    expect(await box.get(id)).toEqual(PNG);
    await expect(box.get("1")).rejects.toThrow(/missing from Box/);
    await expect(box.get("202")).rejects.toThrow(/could not send/);
    await expect(box.get("../users/me")).rejects.toThrow(/not found/);
    server.close();
  });
});
