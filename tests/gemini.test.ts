/** Gemini behind a stand-in gateway: real HTTP and server-sent events in the format Google was seen to send, scripted answers. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TurnEvent } from "@/agent/events";
import { businessStatus, forgetProviderState, providerStatus } from "@/agent/provider";
import { plainSchema } from "@/agent/gemini";
import { currentTerms, permissionOf } from "@/agent/terms";
import { tools } from "@/agent/tools";
import { runTurn } from "@/agent/turn";
import type { Ctx } from "@/core/context";
import { addMember, allowAi, everything, execute, newBusiness, newProduct, query, submit } from "./helpers";

type Reply = { events: object[] } | { status: number; body?: object } | { drop: true };
let server: Server;
let script: Reply[] = [];
let requests: { url: string; headers: any; body: any; closed: boolean }[] = [];
let gate: Promise<void> | null = null;
let owner: Ctx;

const chunk = (parts: object[], finishReason?: string) => ({ candidates: [{ content: { parts, role: "model" }, ...(finishReason && { finishReason }), index: 0 }] });
/** As Google really streams it: the pieces, then an empty one that carries the reason for stopping. */
const say = (...parts: string[]): Reply => ({ events: [...parts.map((text) => chunk([{ text }])), chunk([{ text: "", thoughtSignature: "sig-end" }], "STOP")] });
const part = (id: string, name: string, args: object, signed = true) => ({ functionCall: { name, args, id }, ...(signed && { thoughtSignature: `sig-${id}` }) });
const call = (id: string, name: string, args: object, finish: string | undefined = "STOP"): Reply => ({ events: [chunk([part(id, name, args)]), chunk([{ text: "" }], finish)] });
const google = (code: number, status: string, details: object[] = []): Reply => ({ status: code, body: { error: { code, status, message: "…", details } } });
const usedUp = [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }];

beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  server = createServer(async (request, response) => {
    if (request.url === "/v1/gateway/list") {
      return response.end(JSON.stringify({ connections: ["gemini", "claude"].map((provider) => ({ provider, gateway_base_url: `${process.env.SPRITES_GATEWAY_URL}/${provider}/conn_1/` })) }));
    }
    let body = "";
    for await (const chunk of request) body += chunk;
    const seen = { url: request.url!, headers: request.headers, body: JSON.parse(body), closed: false };
    requests.push(seen);
    response.on("close", () => (seen.closed = !response.writableFinished));
    const next = script.shift() ?? { status: 400 };
    if ("drop" in next) return request.socket.destroy();
    if ("status" in next) return response.writeHead(next.status, { "content-type": "application/json" }).end(JSON.stringify(next.body ?? {}));
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const event of next.events) {
      response.write(`data: ${JSON.stringify(event)}\r\n\r\n`);
      if (gate && JSON.stringify(event).includes('"text"')) await gate;
    }
    response.end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv("SPRITES_GATEWAY_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/gateway`);
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
beforeEach(async () => {
  vi.stubEnv("COPILOT_PROVIDER", "gemini");
  vi.stubEnv("COPILOT_GEMINI_PLAN", "");
  vi.stubEnv("COPILOT_MODEL", "gemini-helium");
  vi.stubEnv("COPILOT_DAILY_LIMIT", "10000");
  forgetProviderState();
  requests = [];
  gate = null;
  owner = await allowAi(await newBusiness(), "gemini-free");
});
afterEach(() => expect(script).toEqual([]));

async function turn(ctx: Ctx, text: string, replies: Reply[], conversationId?: string) {
  script = [...replies];
  const events: TurnEvent[] = [];
  for await (const event of runTurn(ctx, { text, conversationId })) events.push(event);
  const done = events.at(-1);
  if (done?.type !== "done") throw new Error("The turn did not finish");
  return { events, done, text: events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("") };
}

describe("Gemini", () => {
  it("answers from the records, streamed, with its own parts sent back untouched", async () => {
    await newProduct(owner);
    const { done, events, text } = await turn(owner, "What do we stock?", [call("a1", "list_products", { limit: 5 }), say("Rice sells ", "for ₦1,500.00.")]);
    expect(done).toMatchObject({ engine: "model", model: "Gemini", unverifiedAmounts: [] });
    expect(text).toBe("Rice sells for ₦1,500.00.");
    expect(events.filter((event) => event.type === "text")).toHaveLength(2);
    const [first, second] = requests;
    expect(first!.url).toBe("/v1/gateway/gemini/conn_1/v1beta/models/gemini-helium:streamGenerateContent?alt=sse");
    expect(first!.body.store).toBe(false);
    expect(first!.body.generationConfig).toEqual({ maxOutputTokens: 16_000, thinkingConfig: { thinkingLevel: "medium" } });
    expect(first!.headers["x-goog-api-key"]).toBeUndefined();
    expect(first!.body.tools[0].functionDeclarations).toHaveLength(tools.length);
    expect(second!.body.contents.slice(1)).toEqual([
      { role: "model", parts: [part("a1", "list_products", { limit: 5 })] },
      { role: "user", parts: [{ functionResponse: { id: "a1", name: "list_products", response: { result: expect.anything() } } }] },
    ]);
    expect(JSON.stringify(second!.body.contents[2])).toContain("₦1,500.00");
  });

  it("runs several calls at once, and tells it which one failed", async () => {
    await turn(owner, "Stock and debts?", [{ events: [chunk([part("p1", "list_products", {})]), chunk([part("p2", "get_customer", { customerId: "nobody" }, false)]), chunk([{ text: "" }], "STOP")] }, say("Done.")]);
    const [, asked, results] = requests[1]!.body.contents;
    expect(asked.parts).toEqual([part("p1", "list_products", {}), part("p2", "get_customer", { customerId: "nobody" }, false)]);
    expect(results.parts.map(({ functionResponse }: any) => [functionResponse.id, functionResponse.name, Object.keys(functionResponse.response)])).toEqual([["p1", "list_products", ["result"]], ["p2", "get_customer", ["error"]]]);
  });

  it("flags an amount it made up", async () => {
    expect((await turn(owner, "Sales?", [say("You sold ₦99,000.")])).done.unverifiedAmounts).toEqual(["₦99,000"]);
  });

  it("files changes for a person, and a repeated call id does not replay an older request", async () => {
    const tea = { category: "other", description: "Tea", amount: "500", method: "cash" };
    const { done } = await turn(owner, "Spent 500 on tea", [call("same", "record_expense", tea), say("Waiting for you.")]);
    await turn(owner, "And 700 on sugar", [call("same", "record_expense", { ...tea, description: "Sugar", amount: "700" }), say("Waiting for you.")], done.conversationId);
    expect((await query(owner, "list_approvals")).map((item: any) => item.summary).join()).toMatch(/Sugar.*Tea|Tea.*Sugar/);
    expect((await query(owner, "business_summary", everything)).expenses.minor).toBe(0);
  });

  it("continues a conversation, and hands it to another company's model in words only", async () => {
    const { done } = await turn(owner, "Hello", [call("b1", "list_customers", {}), say("No customers yet.")]);
    await turn(owner, "Thanks", [say("Anytime.")], done.conversationId);
    expect(requests[2]!.body.contents.slice(0, requests[1]!.body.contents.length)).toEqual(requests[1]!.body.contents);
    // Gemini's workings mean nothing to Claude, so it is given the questions and the answers only.
    vi.stubEnv("COPILOT_PROVIDER", "claude");
    await expect(turn(await allowAi(owner, "claude"), "And now?", [{ status: 400 }], done.conversationId)).rejects.toThrow(/Claude could not take this question/);
    const sent = requests[3]!.body.messages;
    expect(sent.map((message: any) => message.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(sent[1].content).toEqual([{ type: "text", text: "No customers yet." }]);
    expect(JSON.stringify(sent)).not.toMatch(/functionCall|[sS]ignature|tool_result/);
    // And back again: what Gemini wrote itself is whole, and the question Claude never answered is still there.
    vi.stubEnv("COPILOT_PROVIDER", "gemini");
    await turn(owner, "Still there?", [say("Yes.")], done.conversationId);
    expect(requests[4]!.body.contents.slice(0, requests[1]!.body.contents.length)).toEqual(requests[1]!.body.contents);
  });

  it("runs no tool call that was cut short or garbled", async () => {
    const ada = { name: "Ada" };
    await expect(turn(owner, "Add Ada", [call("c1", "create_customer", ada, "MAX_TOKENS")])).rejects.toThrow(/too long to finish/);
    await expect(turn(owner, "Add Ada", [call("c2", "create_customer", ada, "MALFORMED_FUNCTION_CALL")])).rejects.toThrow(/could not finish/);
    // The connection ended before Google said it was finished.
    await expect(turn(owner, "Add Ada", [{ events: [chunk([part("c3", "create_customer", ada)])] }])).rejects.toThrow(/could not finish/);
    await expect(turn(owner, "Add Ada", [{ events: [chunk([{ text: "" }], "STOP")] }])).rejects.toThrow(/could not finish/);
    await expect(turn(owner, "Add Ada", [call("c4", "create_customer", ada, "SPII")])).rejects.toThrow(/Gemini declined/);
    await expect(turn(owner, "Add Ada", [{ events: [{ promptFeedback: { blockReason: "SAFETY" } }] }])).rejects.toThrow(/Gemini declined/);
    expect(await query(owner, "list_approvals")).toEqual([]);
  });

  const askedOf = () => requests.map(({ url }) => /models\/(.+):/.exec(url)![1]);

  it("moves on when a model is busy or used up, even part-way, and leaves that one alone for a while", async () => {
    vi.stubEnv("COPILOT_MODEL", "one, two, three");
    const { text, done } = await turn(owner, "Hello", [google(503, "UNAVAILABLE"), call("m1", "list_customers", {}), google(429, "RESOURCE_EXHAUSTED", usedUp), say("Hi.")]);
    expect(text).toBe("Hi.");
    expect(askedOf()).toEqual(["one", "two", "two", "three"]);
    await turn(owner, "Again", [say("Yes.")], done.conversationId);
    expect(askedOf().at(-1)).toBe("three");
  });

  it("tries a busy model a second time", async () => {
    expect((await turn(owner, "Hello", [google(429, "RESOURCE_EXHAUSTED"), say("Hi.")])).text).toBe("Hi.");
  });

  it("answers from the records only when every model is used up", async () => {
    vi.stubEnv("COPILOT_MODEL", "one,two");
    await expect(turn(owner, "Hello", [google(429, "RESOURCE_EXHAUSTED", usedUp), google(503, "UNAVAILABLE"), google(503, "UNAVAILABLE")])).rejects.toThrow(/busy/);
    forgetProviderState();
    requests = [];
    const { done, text } = await turn(owner, "What are my sales?", [google(429, "RESOURCE_EXHAUSTED", usedUp), google(429, "RESOURCE_EXHAUSTED", usedUp)]);
    expect(done).toMatchObject({ engine: "records", model: undefined });
    expect(text).toMatch(/^There are no Gemini questions left for now/);
    expect((await providerStatus()).state).toBe("usage_limit");
    expect(askedOf()).toEqual(["one", "two"]);
  });

  it.each([
    [[google(400, "INVALID_ARGUMENT", [{ reason: "API_KEY_INVALID" }])], "unavailable"],
    [[google(403, "PERMISSION_DENIED")], "restricted"],
    [[{ status: 403, body: { error: "endpoint is not supported by the Google Gemini connector" } }], "restricted"],
    [[{ status: 503, body: { error: "connection_refresh_on_hold" } }], "unavailable"],
    [Array(2).fill(google(503, "UNAVAILABLE")), "temporary_failure"],
    [[{ drop: true }, { drop: true }], "temporary_failure"],
    [[{ events: [(google(503, "UNAVAILABLE") as any).body] }], "temporary_failure"],
  ] as [Reply[], string][])("turns a failure into a state people can act on (%#)", async (replies, state) => {
    await expect(turn(owner, "Hello", replies)).rejects.toThrow(/Your records are not affected/);
    expect((await providerStatus()).state).toBe(state);
  });

  it("stops the request when the person presses Stop", async () => {
    let open = () => {};
    gate = new Promise((done) => (open = done));
    script = [say("One", "Two")];
    const running = runTurn(owner, { text: "Hello" });
    for await (const event of running) if (event.type === "text") break;
    await vi.waitFor(() => expect(requests[0]!.closed).toBe(true));
    open();
  });

  it("is given a plain form of every tool's inputs, with nothing its reader may refuse", () => {
    const seen = new Set<string>();
    const look = (schema: any) => {
      Object.keys(schema).forEach((key) => seen.add(key));
      if (schema.enum) expect(schema.enum.every((value: unknown) => value !== "")).toBe(true);
      Object.values(schema.properties ?? {}).forEach(look);
      (schema.anyOf ?? []).forEach(look);
      if (schema.items) look(schema.items);
    };
    for (const tool of tools) {
      const plain = plainSchema(tool.input_schema as never);
      expect(plain.type).toBe("object");
      expect(Object.keys((plain.properties as object) ?? {})).toEqual(Object.keys((tool.input_schema.properties as object) ?? {}));
      look(plain);
    }
    expect([...seen].sort()).toEqual(["anyOf", "description", "enum", "items", "maximum", "minimum", "properties", "required", "type"].filter((key) => seen.has(key)));
  });
});

describe("a business's own yes or no", () => {
  const as = (ctx: Ctx, preferences: object, more: object = {}): Ctx => ({ ...ctx, business: { ...ctx.business, preferences: preferences as never, ...more } });

  it("sends nothing about a real business until its owner agrees", async () => {
    const other = await newBusiness();
    expect(await businessStatus(other.business)).toMatchObject({ state: "connected", live: false, permission: "off", detail: expect.stringContaining("switched off for") });
    expect((await turn(other, "What are my sales?", [])).done).toMatchObject({ engine: "records", model: undefined });
    expect(requests).toEqual([]);
    expect((await turn(await allowAi(other, "gemini-free"), "Hello", [say("Hi.")])).done.engine).toBe("model");
  });

  it("starts on in the demo shop, where everything is invented, and can be switched off there", () => {
    expect(permissionOf({ isDemo: true, country: "NG", preferences: {} })).toBe("yes");
    expect(permissionOf({ isDemo: true, country: "NG", preferences: { ai: "off" } })).toBe("off");
  });

  it("asks again when the plan changes, and says what the free plan does with the records", async () => {
    expect(currentTerms()!.points.join(" ")).toMatch(/people at Google may read it.*nothing personal or confidential/);
    vi.stubEnv("COPILOT_GEMINI_PLAN", "paid");
    expect(permissionOf(owner.business)).toBe("off");
    expect(currentTerms()!.points.join(" ")).toMatch(/does not use/);
  });

  it("keeps the free plan out of countries where Google does not allow it", async () => {
    const german = as(owner, { ai: "gemini-free" }, { country: "DE" });
    expect(await businessStatus(german.business)).toMatchObject({ live: false, permission: "country" });
    await expect(submit(german, "set_ai_answers", { on: true, agreedTo: "gemini-free" })).rejects.toThrow(/your country/);
    vi.stubEnv("COPILOT_GEMINI_PLAN", "paid");
    expect(permissionOf({ ...german.business, preferences: { ai: "gemini-paid" } })).toBe("yes");
  });

  it("is the owner's alone, needs the terms that were shown, and is on the record", async () => {
    const shop = await newBusiness();
    await expect(submit(await addMember(shop, "manager"), "set_ai_answers", { on: true, agreedTo: "gemini-free" })).rejects.toThrow(/owner/);
    await expect(submit(shop, "set_ai_answers", { on: true })).rejects.toThrow(/terms have changed/);
    await expect(submit(shop, "set_ai_answers", { on: true, agreedTo: "claude" })).rejects.toThrow(/terms have changed/);
    expect(tools.map((tool) => tool.name)).not.toContain("set_ai_answers");
    await allowAi(shop, "gemini-free");
    await execute(shop, "set_ai_answers", { on: false });
    vi.stubEnv("COPILOT_PROVIDER", "");
    await expect(submit(shop, "set_ai_answers", { on: true, agreedTo: "gemini-free" })).rejects.toThrow(/No AI model/);
  });
});
