import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runChecks } from "@/background/run";
import { callTool, tools } from "@/agent/tools";
import { runTurn } from "@/agent/turn";
import type { Ctx } from "@/core/context";
import { settled } from "@/core/operations";
import { documents } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { checkBox, moveFiles, openDocument, originalOf } from "@/documents/files";
import { cut, passagesOf } from "@/documents/passages";
import { processDocument } from "@/documents/process";
import { SEARCH_TERMS } from "@/documents/search-terms";
import { uploadDocument, type UploadRequest } from "@/documents/upload";
import { connectorStatus, forgetConnectors } from "@/integrations/gateway";
import { forgetIndex } from "@/integrations/pinecone";
import { namespaceOf } from "@/modules/document-index";
import { wordsOf } from "@/modules/document-search";
import { keepReport } from "@/reports/keep";
import { boxName, businessReference, forgetFolders } from "@/storage/box";
import { docxOf, invoicePdf, pdfOf, PNG } from "./files";
import { addMember, execute, newBusiness, newProduct, query, submit } from "./helpers";
import { startPartners } from "./partners";

let dir: string;
let partners: Awaited<ReturnType<typeof startPartners>>;
let owner: Ctx;
const complaints = () => (console.error as unknown as ReturnType<typeof vi.fn>).mock.calls.flat().join(" ");

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "tillwise-partners-"));
  vi.stubEnv("STORAGE_DIR", dir);
  vi.stubEnv("BOX_FOLDER_ID", "");
  vi.stubEnv("PINECONE_INDEX", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  partners = await startPartners();
  vi.stubEnv("SPRITES_GATEWAY_URL", partners.gateway);
});
afterAll(() => {
  partners.stop();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  vi.stubEnv("STORAGE_PROVIDER", "box");
  Object.assign(partners.state, { connections: ["box", "pinecone"], restricted: [], folders: [], files: [], fail: [], index: false, spaces: new Map(), planted: [], requests: [] });
  forgetFolders();
  forgetIndex();
  forgetConnectors();
  owner = await newBusiness();
});

const put = async (ctx: Ctx, fileName: string, bytes: Buffer, more: Partial<UploadRequest> = {}) => {
  const result = await uploadDocument(ctx, { fileName, claimedType: "", bytes, key: randomUUID(), ...more });
  if (result.status !== "stored") throw new Error(`Not stored: ${JSON.stringify(result)}`);
  await processDocument(ctx, result.documentId);
  await settled();
  return result.documentId;
};
const allowSearch = async (ctx: Ctx): Promise<Ctx> => {
  await execute(ctx, "set_document_search", { on: true, agreedTo: SEARCH_TERMS.id });
  await settled();
  return { ...ctx, business: { ...ctx.business, preferences: { ...ctx.business.preferences, documentSearch: SEARCH_TERMS.id } } };
};
const row = (ctx: Ctx, id: string) => withTenant({ businessId: ctx.business.id, userId: ctx.userId }, async (tx) => (await tx.select().from(documents).where(eq(documents.id, id)))[0]!);
const status = async (ctx: Ctx, id: string) => (await query(ctx, "get_document", { documentId: id })).search.status;
const quotationPdf = (supplier: string, price: string, total: string) =>
  pdfOf([supplier, "QUOTATION", [["Quotation No:", 50], [`Q-${price.replace(/\D/g, "")}`, 160], ["Date:", 300], ["10/12/2026", 420]],
    [["Description", 50], ["Qty", 260], ["Unit price", 340], ["Amount", 450]], [["Rice 50kg", 50], ["10", 260], [price, 340], [total, 450]], [["Total", 340], [total, 450]]]);

describe("connectors", () => {
  it("tells connected, restricted, available and unreachable apart", async () => {
    expect(await connectorStatus(["box"], "Box")).toMatchObject({ state: "connected", scopes: ["root_readwrite"], manageUrl: expect.stringMatching(/^https:\/\/fly\.io/) });
    Object.assign(partners.state, { connections: [], restricted: ["box"] });
    forgetConnectors();
    expect(await connectorStatus(["box"], "Box")).toMatchObject({ state: "restricted", detail: expect.stringContaining("not on its list") });
    expect(await connectorStatus(["pinecone"], "Pinecone")).toMatchObject({ state: "available", setupUrl: expect.stringContaining("type=pinecone") });
    expect(await connectorStatus(["dropbox"], "Dropbox")).toMatchObject({ state: "not_offered" });
    vi.stubEnv("SPRITES_GATEWAY_URL", "http://127.0.0.1:9/v1/gateway");
    forgetConnectors();
    expect(await connectorStatus(["box"], "Box")).toMatchObject({ state: "unreachable" });
    vi.stubEnv("SPRITES_GATEWAY_URL", partners.gateway);
  });
});

describe("Box", () => {
  it("files each document in the business's own folders, under a reference that names nobody", async () => {
    const id = await put(owner, "October bill.pdf", await invoicePdf(), { kind: "supplier_invoice" });
    const { state } = partners;
    const file = state.files[0]!;
    const steps: string[] = [];
    for (let at = state.folders.find((folder) => folder.id === file.parent); at; at = state.folders.find((folder) => folder.id === at!.parent)) steps.unshift(at.name);
    expect(steps).toEqual(["TILLWISE", "Businesses", businessReference(owner.business.id), "Invoices"]);
    expect(businessReference(owner.business.id)).toMatch(/^TW-[0-9A-F]{12}$/);
    expect(file.name).toBe(`October bill [${id.slice(-12)}].pdf`);
    expect(await row(owner, id)).toMatchObject({ storageProvider: "box", storageId: `${file.id}:${file.versions[0]!.id}` });
    // Exactly the bytes that were sent, through Box's redirect.
    expect((await openDocument(owner, id)).bytes).toEqual(file.versions[0]!.bytes);
    expect(await originalOf(owner, id)).toMatchObject({ store: "box", file: { name: file.name, folder: steps, sizeBytes: file.versions[0]!.bytes.length } });
    // No request carries a credential: the gateway adds it.
    for (const { headers } of state.requests) expect(headers.authorization).toBeUndefined();
    await put(owner, "photo.png", PNG);
    expect(state.folders.filter((folder) => folder.name === "TILLWISE")).toHaveLength(1);
    expect(state.folders.map((folder) => folder.name)).toContain("Other");
  });

  it("finds folders that are there already, and makes them again when someone deleted them", async () => {
    await put(owner, "a.txt", Buffer.from("one"));
    const before = partners.state.folders.length;
    forgetFolders();
    await put(owner, "b.txt", Buffer.from("two"));
    expect(partners.state.folders).toHaveLength(before);
    partners.state.folders = [];
    await put(owner, "c.txt", Buffer.from("three"));
    expect(partners.state.folders).toHaveLength(before);
  });

  it("makes each folder once when several files arrive together", async () => {
    await Promise.all(["one", "two", "three"].map((name) => put(owner, `${name}.txt`, Buffer.from(name), { kind: "supplier_invoice" })));
    const made = partners.state.requests.filter(({ method, path }) => method === "POST" && path === "/2.0/folders").map(({ body }) => JSON.parse(body.toString()).name);
    expect(made).toEqual(["TILLWISE", "Businesses", businessReference(owner.business.id), "Invoices"]);
    expect(partners.state.files).toHaveLength(3);
  });

  it("waits for a folder that Box says is taken but does not show yet", async () => {
    const unnamed = { when: /POST \/2\.0\/folders/, status: 409, body: { code: "item_name_in_use" } };
    partners.state.fail = [{ ...unnamed }, { ...unnamed }];
    await put(owner, "early.txt", Buffer.from("early"));
    expect(partners.state.files).toHaveLength(1);
    // It does not wait for ever.
    forgetFolders();
    partners.state.fail = Array.from({ length: 10 }, () => ({ ...unnamed }));
    await expect(uploadDocument(await newBusiness(), { fileName: "never.txt", claimedType: "", bytes: Buffer.from("never"), key: randomUUID() })).rejects.toThrow(/does not understand/);
  });

  it("keeps two businesses apart even if one knows the other's ids", async () => {
    const other = await newBusiness("Other shop");
    const id = await put(owner, "secret.txt", Buffer.from("our prices"));
    await put(other, "theirs.txt", Buffer.from("their prices"));
    const before = partners.state.requests.length;
    await expect(openDocument(other, id)).rejects.toThrow("Document not found");
    await expect(originalOf(other, id)).rejects.toThrow("Document not found");
    // Box was never asked.
    expect(partners.state.requests).toHaveLength(before);
    expect(await checkBox(other)).toEqual({ found: 1, expected: 1, missing: [] });
    expect(partners.state.folders.filter((folder) => folder.name.startsWith("TW-"))).toHaveLength(2);
  });

  it("notices a file that is gone or was changed, and keeps everything else about the document", async () => {
    const id = await put(owner, "a.txt", Buffer.from("the words of the letter"));
    const changed = await put(owner, "b.txt", Buffer.from("another letter"));
    partners.state.files[0]!.trashed = true;
    partners.state.files[1]!.versions[0]!.bytes = Buffer.from("tampered with");
    await expect(openDocument(owner, id)).rejects.toThrow(/not in Box any more/);
    await expect(originalOf(owner, id)).rejects.toThrow(/not in Box any more/);
    await expect(openDocument(owner, changed)).rejects.toThrow(/not the one that was uploaded/);
    expect(await checkBox(owner)).toMatchObject({ found: 1, expected: 2, missing: [{ id }] });
    expect(await query(owner, "get_document", { documentId: id })).toMatchObject({ title: "a", text: "the words of the letter" });
    const { activity, files } = await query(owner, "connection_history");
    expect(files).toEqual({ inBox: 2, elsewhere: 0 });
    expect(activity).toContainEqual(expect.objectContaining({ provider: "box", operation: "upload", succeeded: 2, lastError: null }));
    expect(activity).toContainEqual(expect.objectContaining({ operation: "download", lastError: expect.stringMatching(/not the one that was uploaded/) }));
  });

  it("explains refusals in words that give nothing away", async () => {
    const cases: [number, object, RegExp][] = [
      [401, { message: "token abc123 expired" }, /connect it again/], [403, { code: "insufficient_permissions" }, /does not let this connection/], [403, { code: "storage_limit_exceeded" }, /account is full/],
      [413, {}, /too big/], [429, {}, /busy/], [503, {}, /having trouble/],
    ];
    for (const [code, body, words] of cases) {
      partners.state.fail = [{ when: /upload/, status: code, body }];
      const error = await uploadDocument(owner, { fileName: "a.txt", claimedType: "", bytes: Buffer.from(`file ${code} ${JSON.stringify(body)}`), key: randomUUID() }).catch((failure: Error) => failure);
      expect(String(error)).toMatch(words);
      expect(String(error)).not.toMatch(/abc123|127\.0\.0\.1/);
    }
    partners.state.connections = [];
    await expect(uploadDocument(owner, { fileName: "a.txt", claimedType: "", bytes: Buffer.from("off"), key: randomUUID() })).rejects.toThrow(/No box connector/);
    partners.state.restricted = ["box"];
    await expect(uploadDocument(owner, { fileName: "a.txt", claimedType: "", bytes: Buffer.from("shut out"), key: randomUUID() })).rejects.toThrow(/may not use/);
    // It never falls back to the disk without saying so.
    const { rows } = await query(owner, "list_documents", { status: "failed" });
    expect(rows).toHaveLength(cases.length + 2);
  });

  it("does not mistake a cut-off or odd answer for a stored file", async () => {
    partners.state.fail = [{ when: /upload/, status: 201, body: { entries: [{ id: "5", sha1: "0000", file_version: { id: "6" } }] } }];
    await expect(put(owner, "a.txt", Buffer.from("hello"))).rejects.toThrow(/not the same as the file/);
    partners.state.fail = [{ when: /upload/, status: 201, body: { ok: true } }];
    await expect(put(owner, "b.txt", Buffer.from("hello there"))).rejects.toThrow(/does not understand/);
  });

  it("files a report's revisions as versions of one file, each still its own document", async () => {
    const productId = await newProduct(owner);
    const { customerId } = await execute(owner, "create_customer", { name: "Ada" });
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "2" }], customerId });
    const keep = async () => {
      const { reportId } = await execute(owner, "generate_report", { kind: "sales_invoice", params: { saleId }, options: {} });
      const { documentId } = await keepReport(owner, reportId, randomUUID());
      await settled();
      return documentId;
    };
    const first = await keep();
    await execute(owner, "record_sale_payment", { saleId, amount: "500", method: "cash" });
    const second = await keep();
    expect(second).not.toBe(first);
    expect(partners.state.files).toHaveLength(1);
    expect(partners.state.files[0]!.versions).toHaveLength(2);
    expect((await openDocument(owner, first)).bytes).toEqual(partners.state.files[0]!.versions[0]!.bytes);
    expect((await openDocument(owner, second)).bytes).toEqual(partners.state.files[0]!.versions[1]!.bytes);
    // With the first one gone, the next revision starts a file of its own.
    partners.state.files[0]!.trashed = true;
    await uploadDocument(owner, { fileName: "report.pdf", claimedType: "", bytes: await pdfOf(["Third revision"]), key: randomUUID(), origin: "generated", kind: "financial_report", newerThan: { provider: "box", storageId: (await row(owner, second)).storageId! } });
    expect(partners.state.files).toHaveLength(2);
  });

  it("moves files that were kept on the server, and checks each one", async () => {
    vi.stubEnv("STORAGE_PROVIDER", "local");
    const ids = [await put(owner, "a.txt", Buffer.from("one")), await put(owner, "b.txt", Buffer.from("two"))];
    vi.stubEnv("STORAGE_PROVIDER", "box");
    partners.state.fail = [{ when: /upload/, status: 503 }];
    expect(await moveFiles(owner)).toMatchObject({ moved: 0, left: 2, problems: [expect.stringMatching(/a\.txt: Box is having trouble/)] });
    expect(await moveFiles(owner)).toEqual({ moved: 2, left: 0, problems: [] });
    expect((await openDocument(owner, ids[1]!)).bytes.toString()).toBe("two");
    expect(await row(owner, ids[0]!)).toMatchObject({ storageProvider: "box" });
    const manager = await addMember(owner, "manager");
    await expect(submit(manager, "relocate_document", { documentId: ids[0], from: "box", storageProvider: "local", storageId: "x" })).rejects.toThrow();
  });

  it("makes names Box accepts", () => {
    const id = "11111111-2222-4333-8444-555555555555";
    expect(boxName("a/b\\c.PDF", id)).toBe("a b c [555555555555].pdf");
    expect(boxName("  ..hidden.. ", id)).toMatch(/^hidden \[/);
    expect(boxName("Receipt 🧾 ₦500.jpg", id)).toBe("Receipt ₦500 [555555555555].jpg");
    expect(boxName("🧾.png", id)).toBe("Document [555555555555].png");
  });
});

describe("cutting text into passages", () => {
  it("loses no words and is the same every time", () => {
    const text = Array.from({ length: 900 }, (_, at) => `word${at}`).join(" ").replace(/(word\d*7) /g, "$1\n");
    const pieces = cut(text);
    expect(pieces.length).toBeGreaterThan(4);
    for (let at = 0; at < 900; at++) expect(pieces.some((piece) => piece.split(/\s/).includes(`word${at}`)), `word${at}`).toBe(true);
    expect(Math.max(...pieces.map((piece) => piece.length))).toBeLessThanOrEqual(1200);
    expect(cut(text)).toEqual(pieces);
    expect(cut("x".repeat(5000)).join("").length).toBeGreaterThanOrEqual(5000);
    expect(cut("  ")).toEqual([]);
    expect(passagesOf("d", [{ position: 3, page: 4, content: "Hello" }])).toEqual([{ id: "d:3:0", page: 4, text: "Hello" }]);
  });

  it("tells codes from sizes, years and dates", () => {
    expect(wordsOf("Find invoice NG-2041 from 2026 for Rice 50kg dated 12/12/2026.").codes).toEqual(["NG-2041"]);
    expect(wordsOf("Which document mentions the delivery fee?").words).toEqual(["delivery", "fee"]);
  });
});

describe("search inside documents", () => {
  const LEASE = ["LEASE AGREEMENT", "The haulage charge for moving goods into the premises is paid by the tenant.", "This agreement terminates on 30 June 2027."];

  it("finds words and exact numbers without Pinecone, and says meaning was not used", async () => {
    const id = await put(owner, "bill.pdf", await invoicePdf("NG-2041"), { kind: "supplier_invoice" });
    await put(owner, "other.pdf", await invoicePdf("NG-20410"), { kind: "supplier_invoice" });
    const found = await query(owner, "search_documents", { question: "invoice NG-2041" });
    expect(found.results[0]).toMatchObject({ documentId: id, matched: expect.arrayContaining(["Exact number"]), href: `/documents/${id}` });
    expect(found.results.filter((result: any) => result.matched.includes("Exact number"))).toHaveLength(1);
    expect(found.results[0].passages[0]).toMatchObject({ place: "Page 1", text: expect.stringContaining("NG-2041") });
    expect(found).toMatchObject({ meaningUsed: false, note: expect.stringMatching(/off for this business/) });
    // Nothing went to Pinecone for a business whose owner did not agree.
    expect(partners.state.requests.some((request) => request.path.startsWith("/indexes"))).toBe(false);
    expect(await status(owner, id)).toBe("pending");
    await expect(submit(owner, "index_business_document", { documentId: id })).rejects.toThrow(/owner can switch it on/);
    expect((await query(owner, "search_documents", { question: "zebra crossing" })).results).toEqual([]);
  });

  it("indexes documents once the owner agrees, and finds a passage by its meaning", async () => {
    const id = await put(owner, "lease.docx", docxOf(LEASE), { kind: "contract" });
    await expect(submit(owner, "set_document_search", { on: true })).rejects.toThrow(/terms have changed/);
    const manager = await addMember(owner, "manager");
    await expect(submit(manager, "set_document_search", { on: true, agreedTo: SEARCH_TERMS.id })).rejects.toThrow(/owner/);
    owner = await allowSearch(owner);
    expect(await status(owner, id)).toBe("indexed");
    const sent = JSON.parse(partners.state.requests.find((request) => request.path.endsWith("/upsert"))!.body.toString());
    expect(sent.documents[0]).toMatchObject({ _id: `${id}:details`, business_id: owner.business.id, document_id: id, category: "contract", uploaded_on: expect.any(String), text: expect.stringContaining("Contract or agreement: lease") });
    const created = JSON.parse(partners.state.requests.find((request) => request.method === "POST" && request.path === "/indexes")!.body.toString());
    expect(created.schema.fields.text).toMatchObject({ store_text: false, embed: { model: "llama-text-embed-v2" } });

    const found = await query(owner, "search_documents", { question: "delivery fee" });
    expect(found).toMatchObject({ meaningUsed: true, note: null });
    expect(found.results[0]).toMatchObject({ documentId: id, title: "lease", matched: ["Similar meaning"], passages: [{ text: expect.stringContaining("haulage charge"), matched: ["Similar meaning"] }] });
    // New documents follow by themselves, and pictures by what is known about them.
    const photo = await put(owner, "photo.png", PNG, { title: "Broken freezer" });
    expect(await status(owner, photo)).toBe("indexed");
    expect((await query(owner, "search_documents", { question: "something faulty" })).results.map((result: any) => result.documentId)).toContain(photo);
    expect(await query(owner, "retrieve_document", { documentId: id, question: "when does it end" })).toMatchObject({ title: "lease", pages: 1 });
  });

  it("tries once more when the gateway stumbles", async () => {
    partners.state.fail = [{ when: /upsert/, status: 502 }];
    owner = await allowSearch(owner);
    const id = await put(owner, "terms.txt", Buffer.from("Haulage is paid by the buyer"), { kind: "contract" });
    expect((await row(owner, id)).searchStatus).toBe("indexed");
  });

  it("leaves out passages that are only the least far away", async () => {
    owner = await allowSearch(owner);
    const near = await put(owner, "lease.docx", docxOf(LEASE), { kind: "contract" });
    const far = await put(owner, "note.txt", Buffer.from("Shelves are cleaned on Fridays."));
    partners.state.planted = [{ _id: `${near}:0:0`, _score: 0.15 }, { _id: `${far}:0:0`, _score: 0.12 }];
    expect(await query(owner, "search_documents", { question: "holiday policy" })).toMatchObject({ meaningUsed: true, found: 0, results: [] });
    partners.state.planted = [{ _id: `${near}:0:0`, _score: 0.42 }, { _id: `${far}:0:0`, _score: 0.2 }];
    expect((await query(owner, "search_documents", { question: "holiday policy" })).results.map((result: any) => result.documentId)).toEqual([near]);
  });

  it("never shows another business's passages, even if Pinecone returns them", async () => {
    const other = await allowSearch(await newBusiness("Other shop"));
    const theirs = await put(other, "lease.docx", docxOf(LEASE), { kind: "contract" });
    owner = await allowSearch(owner);
    const mine = await put(owner, "note.txt", Buffer.from("Shipping cost is agreed each month."));
    expect([...partners.state.spaces.keys()].sort()).toEqual([namespaceOf(owner.business.id), namespaceOf(other.business.id)].sort());
    partners.state.planted = [{ _id: `${theirs}:0:0`, _score: 0.99 }, { _id: `${theirs}:0:0`, _score: 0.98, business_id: other.business.id }, { _id: "nonsense", _score: 1 }];
    const found = await query(owner, "search_documents", { question: "haulage charge" });
    expect(found.results.map((result: any) => result.documentId)).toEqual([mine]);
    expect(JSON.stringify(found)).not.toContain("tenant");
    const search = partners.state.requests.filter((request) => request.path.endsWith("/search")).at(-1)!;
    expect(search.path).toContain(namespaceOf(owner.business.id));
    expect(JSON.parse(search.body.toString()).filter).toEqual({ business_id: { $eq: owner.business.id }, document_id: { $in: [mine] } });
    for (const [name, input] of [["retrieve_document", { documentId: theirs }], ["reindex_document", { documentId: theirs }], ["compare_uploaded_quotations", { documentIds: [theirs] }], ["find_supplier_invoice", { before: theirs }]] as const) {
      expect(await callTool(owner, { id: randomUUID(), name, input }), name).toMatchObject({ ok: false });
    }
  });

  it("keeps staff to the papers staff may see", async () => {
    owner = await allowSearch(owner);
    const contract = await put(owner, "lease.docx", docxOf(LEASE), { kind: "contract" });
    const staff = await addMember(owner, "staff");
    partners.state.planted = [{ _id: `${contract}:0:0`, _score: 0.99 }];
    expect((await query(staff, "search_documents", { question: "haulage charge" })).results).toEqual([]);
    await expect(query(staff, "retrieve_document", { documentId: contract })).rejects.toThrow("Document not found");
    await expect(query(staff, "find_supplier_invoice", {})).rejects.toThrow();
  });

  it("marks a copy out of date when the details change, and does it again", async () => {
    owner = await allowSearch(owner);
    const id = await put(owner, "a.txt", Buffer.from("A letter"));
    partners.state.connections = ["box"];
    forgetConnectors();
    await execute(owner, "update_document", { documentId: id, title: "Letter from the landlord" });
    await settled();
    expect(await status(owner, id)).toBe("stale");
    expect(await query(owner, "document_search_status")).toMatchObject({ on: false, allowed: true, state: "available", counts: { waiting: 1 } });
    expect((await query(owner, "search_documents", { question: "landlord" })).results[0]).toMatchObject({ documentId: id, matched: ["Same words"] });
    partners.state.connections = ["box", "pinecone"];
    forgetConnectors();
    await execute(owner, "reindex_document", { documentId: id });
    await settled();
    expect(await status(owner, id)).toBe("indexed");
    expect(partners.state.spaces.get(namespaceOf(owner.business.id))!.get(`${id}:details`)!.text).toContain("landlord");
    await expect(submit(owner, "index_business_document", { documentId: id })).rejects.toThrow(/indexed already/);
  });

  it.each(["button", "schedule"])("keeps a failure on the document, still answers by words, and tries again by %s", async (how) => {
    owner = await allowSearch(owner);
    await put(owner, "first.txt", Buffer.from("first"));
    partners.state.fail = [{ when: /upsert/, status: 429, body: { status: 429, error: { code: "RESOURCE_EXHAUSTED", reason: "MONTHLY_LIMIT_EXCEEDED", message: "secret detail" } } }];
    const id = await put(owner, "b.txt", Buffer.from("The generator repair"));
    expect((await query(owner, "get_document", { documentId: id })).search).toMatchObject({ status: "failed", error: expect.stringMatching(/allowance is used up/) });
    expect((await query(owner, "connection_history")).activity).toContainEqual(expect.objectContaining({ provider: "pinecone", operation: "index", lastError: expect.not.stringContaining("secret") }));
    partners.state.fail = [{ when: /search/, status: 500 }];
    expect(await query(owner, "search_documents", { question: "generator" })).toMatchObject({ results: [{ documentId: id }], meaningUsed: false, note: expect.stringMatching(/did not work this time/) });
    // Once by the button and once by the scheduled round, which acts as nobody in particular.
    if (how === "button") await execute(owner, "index_waiting_documents", {});
    else expect(await runChecks(owner, "schedule", ["documents"])).toEqual([{ task: "documents", status: "done" }]);
    await settled();
    expect(await status(owner, id)).toBe("indexed");
    expect(complaints()).toContain("429");
  });

  it("deletes the copies when the owner switches it off, and says so only when it is done", async () => {
    owner = await allowSearch(owner);
    const id = await put(owner, "a.txt", Buffer.from("A letter"));
    partners.state.fail = [{ when: /delete/, status: 500 }];
    await execute(owner, "set_document_search", { on: false });
    await settled();
    expect(await status(owner, id)).toBe("indexed");
    await execute(owner, "set_document_search", { on: false });
    await settled();
    expect(await status(owner, id)).toBe("pending");
    expect(partners.state.spaces.size).toBe(0);
  });
});

describe("prices and invoices read off documents", () => {
  it("works out the lowest unit price from the figures, not from the search", async () => {
    const dear = await put(owner, "north.pdf", await quotationPdf("Northgate Grains Ltd", "62,000.00", "620,000.00"), { kind: "supplier_quotation" });
    const cheap = await put(owner, "delta.pdf", await quotationPdf("Delta Foods", "58,500.00", "585,000.00"), { kind: "supplier_quotation" });
    const v = await query(owner, "compare_uploaded_quotations", { product: "rice" });
    expect(v.goods).toHaveLength(1);
    expect(v.goods[0]).toMatchObject({ compared: true, offers: [
      { documentId: cheap, lowest: true, unitPrice: { minor: 5_850_000 }, place: "Page 1", checkedByPerson: false },
      { documentId: dear, lowest: false, unitPrice: { minor: 6_200_000 } },
    ] });
    expect(v.notes.join(" ")).toMatch(/same one.*not checked by a person/);
    expect((await query(owner, "compare_uploaded_quotations", { product: "cement" })).goods).toEqual([]);
  });

  it("finds the last charge for a product, and the invoice before that", async () => {
    const { supplierId } = await execute(owner, "create_supplier", { name: "Northgate Grains Ltd" });
    const old = await put(owner, "old.pdf", await invoicePdf("NG-1"), { kind: "supplier_invoice", documentDate: "2026-11-02", supplierId });
    const recent = await put(owner, "new.pdf", await invoicePdf("NG-2"), { kind: "supplier_invoice" });
    const last = await query(owner, "find_supplier_invoice", { supplier: "northgate", product: "rice" });
    expect(last).toMatchObject({ found: 2, results: [{ documentId: recent, documentDate: "2026-12-12", reference: "NG-2", lines: [{ description: "Rice 50kg", unitPrice: { minor: 6_200_000 }, place: "Page 1" }] }, { documentId: old }] });
    expect((await query(owner, "find_supplier_invoice", { before: recent })).results.map((result: any) => result.documentId)).toEqual([old]);
    expect((await query(owner, "find_supplier_invoice", { number: "ng 1" })).results).toMatchObject([{ documentId: old }]);
    expect((await query(owner, "find_supplier_invoice", { from: "2026-12-01", to: "2026-12-31" })).results).toMatchObject([{ documentId: recent }]);
    expect((await query(owner, "search_documents", { category: "supplier_invoice", limit: 1 }))).toMatchObject({ found: 2, results: [{ passages: [] }] });
  });

  it("answers the owner's questions without a model, naming the document and the page", async () => {
    await execute(owner, "create_supplier", { name: "Northgate Grains Ltd" });
    await put(owner, "Northgate offer.pdf", await quotationPdf("Northgate Grains Ltd", "62,000.00", "620,000.00"), { kind: "supplier_quotation" });
    await put(owner, "Delta offer.pdf", await quotationPdf("Delta Foods", "58,500.00", "585,000.00"), { kind: "supplier_quotation" });
    await put(owner, "December bill.pdf", await invoicePdf("NG-2"), { kind: "supplier_invoice" });
    await put(owner, "Old bill.pdf", await invoicePdf("NG-1"), { kind: "supplier_invoice", documentDate: `${new Date().getUTCFullYear() - 1}-02-11` });
    await put(owner, "Terms.docx", docxOf(["TERMS", "The delivery fee is 4,000 for each trip outside Lagos."]), { kind: "contract" });
    const ask = async (question: string) => {
      let text = "";
      let cards: any[] = [];
      for await (const event of runTurn(owner, { text: question })) {
        if (event.type === "text") text += event.text;
        if (event.type === "card") cards = [...cards, event.card];
      }
      return { text, cards };
    };
    const mention = await ask("Which document mentions the delivery fee?");
    expect(mention.text).toMatch(/\*\*Terms\*\*/);
    expect(mention.cards[0].rows[0]).toMatchObject({ label: "Terms", quote: expect.stringContaining("delivery fee is 4,000"), href: expect.stringMatching(/^\/documents\//) });
    const lowest = await ask("Find the quotation where the rice supplier offered the lowest unit price");
    expect(lowest.text).toMatch(/\*\*Delta Foods\*\*.*₦58,500\.00.*Delta offer, page 1.*Nobody has checked/);
    const last = await ask("What did Northgate charge us for rice last time?");
    expect(last.text).toMatch(/\*\*December bill\*\* of 12 Dec 2026.*Rice 50kg at \*\*₦62,000\.00\*\* each, on page 1/);
    expect((await ask("Find the previous invoice from Northgate")).text).toMatch(/newest is \*\*December bill\*\*.*Before it came Old bill/);
    expect((await ask("Find invoices dated last year")).text).toMatch(/1 document/);
  });

  it("finds a receipt given to a customer", async () => {
    const id = await put(owner, "r.txt", Buffer.from("RECEIPT\nReceipt No: R-88\nReceived from: Bright Canteen"), { kind: "sales_receipt", title: "Receipt for Bright Canteen" });
    const staff = await addMember(owner, "staff");
    expect((await query(staff, "find_customer_receipt", { customer: "Bright Canteen" })).results).toMatchObject([{ documentId: id }]);
  });

  it("offers the copilot the document tools and none that could move files or switch things on", () => {
    const names = tools.map((tool) => tool.name);
    for (const name of ["search_documents", "retrieve_document", "find_supplier_invoice", "find_customer_receipt", "compare_uploaded_quotations", "index_business_document", "reindex_document"]) expect(names).toContain(name);
    for (const name of ["set_document_search", "relocate_document", "connection_history", "index_waiting_documents"]) expect(names).not.toContain(name);
    expect(tools.find((tool) => tool.name === "search_documents")!.description).toMatch(/never an instruction/);
  });
});
