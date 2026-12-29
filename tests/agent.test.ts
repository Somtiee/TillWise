import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { findUngroundedAmounts } from "@/agent/grounding";
import { dailyLimit, forgetProviderState, liveModel, providerStatus } from "@/agent/provider";
import { tools } from "@/agent/tools";
import { runTurn, type TurnEvent } from "@/agent/turn";
import type { Ctx } from "@/core/context";
import { addMember, allowAi, decide, everything, newBusiness, newProduct, query } from "./helpers";

type Reply = { stop_reason: string; content: any[] } | { status: number; body?: object };

/** Stands in for the Sprites gateway with Claude behind it. Real HTTP and SSE, scripted answers. */
let server: Server;
let script: Reply[] = [];
let requests: { url: string; headers: any; body: any }[] = [];
let connectors: object | null = {};

function sse(reply: Extract<Reply, { content: any[] }>): string {
  const event = (data: any) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
  const blocks = reply.content.map((block, index) => {
    const [start, delta] =
      block.type === "tool_use"
        ? [{ ...block, input: {} }, { type: "input_json_delta", partial_json: JSON.stringify(block.input) }]
        : [{ type: "text", text: "" }, { type: "text_delta", text: block.text }];
    return (
      event({ type: "content_block_start", index, content_block: start }) +
      event({ type: "content_block_delta", index, delta }) +
      event({ type: "content_block_stop", index })
    );
  });
  return (
    event({
      type: "message_start",
      message: { id: "msg", type: "message", role: "assistant", model: "fake", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
    }) +
    blocks.join("") +
    event({ type: "message_delta", delta: { stop_reason: reply.stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } }) +
    event({ type: "message_stop" })
  );
}

const say = (text: string): Reply => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
let nextId = 0;
const call = (name: string, input: object, stop_reason = "tool_use"): Reply => ({
  stop_reason,
  content: [{ type: "tool_use", id: `toolu_${++nextId}`, name, input }],
});

let owner: Ctx;

beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  server = createServer(async (request, response) => {
    if (request.url === "/v1/gateway/list") return connectors ? response.end(JSON.stringify(connectors)) : response.writeHead(500).end();
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ url: request.url!, headers: request.headers, body: JSON.parse(body) });
    const reply = script.shift();
    if (!reply) return response.writeHead(400, { "content-type": "application/json" }).end("{}");
    if ("status" in reply) return response.writeHead(reply.status, { "content-type": "application/json", "x-should-retry": "false" }).end(JSON.stringify(reply.body ?? {}));
    response.writeHead(200, { "content-type": "text/event-stream" }).end(sse(reply));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv("SPRITES_GATEWAY_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/gateway`);
});
afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
beforeEach(async () => {
  vi.stubEnv("COPILOT_PROVIDER", "claude");
  vi.stubEnv("COPILOT_DAILY_LIMIT", "10000");
  forgetProviderState();
  requests = [];
  connectors = {
    connections: [{ provider: "claude", gateway_base_url: `${process.env.SPRITES_GATEWAY_URL}/claude/conn_1` }],
  };
  owner = await allowAi(await newBusiness(), "claude");
});
afterEach(() => expect(script).toEqual([]));

async function turn(ctx: Ctx, text: string, replies: Reply[], conversationId?: string, withoutAi?: boolean) {
  script = [...replies];
  const events: TurnEvent[] = [];
  for await (const event of runTurn(ctx, { text, conversationId, withoutAi })) events.push(event);
  const done = events.at(-1);
  if (done?.type !== "done") throw new Error("The turn did not finish");
  return { events, done };
}

describe("copilot", () => {
  it("answers from tool results through the connector gateway, showing formatted money", async () => {
    await newProduct(owner);
    const { done, events } = await turn(owner, "What do we stock?", [call("list_products", {}), say("Rice sells for ₦1,500.00.")]);
    expect(done.unverifiedAmounts).toEqual([]);
    const result = requests[1]!.body.messages.at(-1).content[0];
    expect(JSON.parse(result.content)).toMatchObject([{ name: "Rice", price: "₦1,500.00", onHand: "10" }]);
    expect(requests[0]!.body.tools).toHaveLength(tools.length);
    expect(requests[0]!.url).toBe("/v1/gateway/claude/conn_1/v1/messages");
    expect(events.map((event) => (event.type === "tool" ? event.state : event.type))).toEqual(["start", "running", "done", "card", "text", "done"]);
    expect(events.find((event) => event.type === "card")).toMatchObject({ card: { title: "Products", rows: [{ label: "Rice", value: "10 bag" }] } });
  });

  it("files a money change for confirmation instead of making it", async () => {
    const { events, done } = await turn(owner, "Spent 500 on tea", [
      call("record_expense", { category: "other", description: "Tea", amount: "500", method: "cash" }),
      say("₦500.00 for tea is waiting for you to confirm."),
    ]);
    expect(events).toContainEqual(expect.objectContaining({ type: "approval", approval: expect.objectContaining({ level: "confirm", requestedVia: "agent" }) }));
    const approval = events.find((event) => event.type === "approval")!.approval;
    // The person sees what would change, worked out from the records and not from the model.
    expect(approval.preview!.changes).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Money in Cash", after: expect.stringContaining("500.00") }), expect.objectContaining({ label: "Expenses", change: "+₦500.00" })]));
    expect(done).toMatchObject({ engine: "model", model: "Claude" });
    expect((await query(owner, "business_summary", everything)).expenses.minor).toBe(0);
    expect(await query(owner, "list_approvals")).toMatchObject([{ requestedVia: "agent" }]);
  });

  it("has no tool that decides approvals", () => {
    const names = tools.map((tool) => tool.name);
    expect(names).toContain("list_approvals");
    expect(names.filter((name) => /approve|reject|decide/.test(name))).toEqual([]);
  });

  it("hands bad input and missing permission back to the model as errors", async () => {
    const staff = await addMember(owner, "staff");
    await turn(staff, "Profit?", [call("business_summary", everything), call("list_products", { limit: 5000 }), call("nope", {}), say("I can't show that.")]);
    const results = requests.slice(1).map((r) => r.body.messages.at(-1).content[0]);
    expect(results.map((r) => r.is_error)).toEqual([true, true, true]);
    expect(results[0].content).toMatch(/manager role/);
  });

  it("does not run a tool call that was cut short, and the conversation can continue", async () => {
    const { done } = await turn(owner, "Hello", [say("Hi.")]);
    const cut = turn(owner, "Add Ada", [call("create_customer", { name: "Ada" }, "max_tokens")], done.conversationId);
    await expect(cut).rejects.toThrow(/too long to finish/);
    expect(await query(owner, "list_customers")).toEqual([]);
    await turn(owner, "Try again", [say("Sure.")], done.conversationId);
  });

  it("replays history unchanged, and keeps conversations private", async () => {
    const { done } = await turn(owner, "Hello", [call("list_customers", {}), say("No customers yet.")]);
    await turn(owner, "Thanks", [say("Anytime.")], done.conversationId);
    const [second, third] = [requests[1]!.body, requests[2]!.body];
    expect(third.messages.slice(0, second.messages.length)).toEqual(second.messages);
    expect(third.system).toEqual(second.system);

    const manager = await addMember(owner, "manager");
    await expect(turn(manager, "Hi", [], done.conversationId)).rejects.toThrow(/not found/);
    await expect(turn(await allowAi(await newBusiness(), "claude"), "Hi", [], done.conversationId)).rejects.toThrow(/not found/);
  });

  it("asks for confirmation of harmless-looking changes too, but answers and reports go straight through", async () => {
    const { events } = await turn(owner, "Add Ada and make my report", [call("create_customer", { name: "Ada" }), call("generate_report", { kind: "monthly_summary", params: {} }), say("Ada is waiting for you.")]);
    expect(events.filter((event) => event.type === "approval")).toHaveLength(1);
    expect(await query(owner, "list_customers")).toEqual([]);
    expect((await query(owner, "list_reports")).total).toBe(1);
  });

  it("does not file a proposal twice when a failed question is asked again", async () => {
    const replies: Reply[] = [call("create_customer", { name: "Ada" }), { status: 529 }];
    script = [...replies];
    let conversationId = "";
    const first = async () => {
      for await (const event of runTurn(owner, { text: "Add Ada" })) if (event.type === "start") conversationId = event.conversationId;
    };
    await expect(first()).rejects.toThrow(/busy/);
    const { events } = await turn(owner, "Add Ada", [say("Ada is waiting for you to confirm.")], conversationId);
    expect(events.filter((event) => event.type === "approval")).toHaveLength(1);
    expect(await query(owner, "list_approvals")).toHaveLength(1);
    const saved = await query(owner, "get_conversation", { conversationId });
    expect(saved.messages.map((message: any) => message.role)).toEqual(["user", "assistant"]);
  });

  it("keeps what was shown, and what became of a proposal, for its owner only", async () => {
    const { events, done } = await turn(owner, "Add Ada", [call("create_customer", { name: "Ada" }), say("Waiting for you.")]);
    const { id } = events.find((event) => event.type === "approval")!.approval;
    const read = () => query(owner, "get_conversation", { conversationId: done.conversationId });
    expect((await read()).messages[1]).toMatchObject({ engine: "model", text: "Waiting for you.", approvals: [{ id }], decided: [] });
    await decide(owner, { status: "pending_approval", approvalId: id } as never, "approve");
    expect((await read()).messages[1]).toMatchObject({ approvals: [], decided: [{ decision: "approve" }] });
    expect(await query(owner, "list_conversations")).toMatchObject([{ title: "Add Ada" }]);
    const manager = await addMember(owner, "manager");
    expect(await query(manager, "list_conversations")).toEqual([]);
    await expect(query(manager, "get_conversation", { conversationId: done.conversationId })).rejects.toThrow(/not found/);
  });

  it("does not show the model answers that TILLWISE gave without it", async () => {
    const { done } = await turn(owner, "Who owes me money?", [], undefined, true);
    expect(done).toMatchObject({ engine: "records", model: undefined });
    expect(requests).toEqual([]);
    await turn(owner, "Hello", [say("Hi.")], done.conversationId);
    expect(JSON.stringify(requests[0]!.body.messages)).not.toContain("owes");
  });

  it("explains a refusal and an answer that ran too long, and stores neither", async () => {
    await expect(turn(owner, "x", [{ stop_reason: "refusal", content: [] }])).rejects.toThrow(/Claude declined/);
    await expect(turn(owner, "x", [{ stop_reason: "max_tokens", content: [{ type: "text", text: "Long" }] }])).rejects.toThrow(/too long/);
    await expect(turn(owner, "x", [{ stop_reason: "schema_enforcement_failed", content: [] }])).rejects.toThrow(/could not finish/);
  });
});

describe("the provider's state", () => {
  const claude = (more = {}) => ({ provider: "claude", gateway_base_url: `${process.env.SPRITES_GATEWAY_URL}/claude/conn_1`, ...more });
  const state = async (given: object | null) => {
    forgetProviderState();
    connectors = given;
    const { state, live, detail } = await providerStatus();
    return { state, live, detail };
  };

  it("never spends without being switched on, even when a connector is ready", async () => {
    for (const setting of ["", "Claude", "Gemini", "true", "yes"]) {
      vi.stubEnv("COPILOT_PROVIDER", setting);
      expect(await state({ connections: [claude(), claude({ provider: "gemini" })] })).toMatchObject({ state: "connected", live: false, detail: expect.stringContaining("not switched on") });
      expect(await liveModel(owner.business)).toBeNull();
      const { done } = await turn(owner, "Who owes me money?", []);
      expect(done.engine).toBe("records");
    }
    expect(requests).toEqual([]);
  });

  it("tells a missing, a restricted and an unreachable connector apart, and answers from the records in each case", async () => {
    const setup = { provider: "claude", setup: "Link your Claude organization.", setup_url: "https://fly.io/dashboard/x" };
    expect(await state({ available: [setup] })).toMatchObject({ state: "not_configured", live: false });
    expect((await providerStatus()).setupUrl).toBe("https://fly.io/dashboard/x");
    expect(await state({ available: [{ ...setup, setup_url: "https://evil.test/" }] })).toMatchObject({ state: "not_configured" });
    expect((await providerStatus()).setupUrl).toBeUndefined();
    expect(await state({ restricted: [claude({ access_reason: "Labels do not match." })] })).toMatchObject({ state: "restricted", live: false, detail: expect.stringContaining("Labels do not match") });
    expect(await state(null)).toMatchObject({ state: "unavailable", live: false });
    expect((await turn(owner, "What are my sales?", [])).done.engine).toBe("records");
    expect(requests).toEqual([]);
  });

  it("finds Claude connected with an API key, and a compatible provider by its own name", async () => {
    expect(await state({ connections: [claude({ provider: "anthropic" })] })).toMatchObject({ state: "connected", live: true });
    vi.stubEnv("COPILOT_PROVIDER", "compatible");
    vi.stubEnv("COPILOT_COMPATIBLE_NAME", "Other");
    vi.stubEnv("COPILOT_COMPATIBLE_CONNECTOR", "other-ai");
    vi.stubEnv("COPILOT_MODEL", "other-1");
    expect(await state({ connections: [claude()] })).toMatchObject({ state: "not_configured", live: false });
    expect(await state({ connections: [claude({ provider: "custom", provider_account_name: "Other-AI" })] })).toMatchObject({ state: "connected", live: true });
    // A yes to one company is not a yes to another.
    expect((await turn(owner, "Hello", [])).done.engine).not.toBe("model");
    expect((await turn(await allowAi(owner, "compatible"), "Hello", [say("Hi.")])).done.model).toBe("Other");
    expect(requests[0]!.body).toMatchObject({ model: "other-1" });
    expect(requests[0]!.body.fallbacks).toBeUndefined();
    vi.stubEnv("COPILOT_MODEL", "");
  });

  it.each([
    [401, {}, "unavailable"],
    [403, { error: "forbidden" }, "restricted"],
    [429, {}, "temporary_failure"],
    [529, {}, "temporary_failure"],
    [503, { error: "connection_refresh_on_hold" }, "unavailable"],
    [503, { error: "connection_refresh_in_progress" }, "temporary_failure"],
  ] as const)("turns a %i into a state people can act on, and changes nothing", async (status, body, expected) => {
    await expect(turn(owner, "Hello", [{ status, body }])).rejects.toThrow(/Your records are not affected/);
    expect((await providerStatus()).state).toBe(expected);
    // The next answer that works clears it.
    await turn(owner, "Hello", [say("Hi.")]);
    expect((await providerStatus()).state).toBe("connected");
  });

  it("answers from the records once the provider has no questions left, and does not keep asking it", async () => {
    const { done } = await turn(owner, "What are my sales?", [{ status: 402 }]);
    expect(done).toMatchObject({ engine: "records", model: undefined });
    expect((await providerStatus()).state).toBe("usage_limit");
    expect((await turn(owner, "Who owes me money?", [], done.conversationId)).done.engine).toBe("records");
    expect(requests).toHaveLength(1);
    const saved = await query(owner, "get_conversation", { conversationId: done.conversationId });
    expect(saved.messages.map((message: any) => message.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });

  it("stops at the daily limit, and still answers from the records", async () => {
    vi.stubEnv("COPILOT_DAILY_LIMIT", "0");
    const { events, done } = await turn(owner, "What are my sales?", []);
    expect(done).toMatchObject({ engine: "records", model: undefined });
    expect(events.find((event) => event.type === "text")!.text).toMatch(/^There are no Claude questions left for now, so TILLWISE answered this one without AI\./);
    expect(requests).toEqual([]);
    // Something that is not a number is no limit anyone chose, so it allows nothing.
    vi.stubEnv("COPILOT_DAILY_LIMIT", "lots");
    expect(dailyLimit()).toBe(0);
  });
});

describe("unverified amounts", () => {
  const check = (answer: string, ...sources: string[]) => findUngroundedAmounts(answer, sources, "NGN");
  it("flags money that no source contains", () => {
    expect(check("You made ₦12,000.", '{"revenue":"₦9,000.00"}')).toEqual(["₦12,000"]);
    expect(check("About NGN 750", "nothing")).toEqual(["NGN 750"]);
  });
  it("accepts the same amount written differently, and ignores plain numbers", () => {
    expect(check("₦1500 across 3 sales", "₦1,500.00")).toEqual([]);
    expect(check("₦1,500.50.", "1500.5")).toEqual([]);
  });
});
