import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { copilotClient } from "@/agent/client";
import { findUngroundedAmounts } from "@/agent/grounding";
import { tools } from "@/agent/tools";
import { runTurn, type TurnEvent } from "@/agent/turn";
import type { Ctx } from "@/core/context";
import { addMember, everything, newBusiness, newProduct, query } from "./helpers";

type Reply = { stop_reason: string; content: any[] };

/** Stands in for the Sprites gateway with Claude behind it. Real HTTP and SSE, scripted answers. */
let server: Server;
let script: Reply[] = [];
let requests: { headers: any; body: any }[] = [];
let connectors: object = {};

function sse(reply: Reply): string {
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
const savedKey = process.env.ANTHROPIC_API_KEY;

beforeAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  server = createServer(async (request, response) => {
    if (request.url === "/v1/gateway/list") return response.end(JSON.stringify(connectors));
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ headers: request.headers, body: JSON.parse(body) });
    const reply = script.shift();
    if (!reply) return response.writeHead(400, { "content-type": "application/json" }).end("{}");
    response.writeHead(200, { "content-type": "text/event-stream" }).end(sse(reply));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.SPRITES_GATEWAY_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/gateway`;
});
afterAll(() => {
  server.close();
  if (savedKey) process.env.ANTHROPIC_API_KEY = savedKey;
});
beforeEach(async () => {
  requests = [];
  connectors = {
    connections: [{ provider: "claude", gateway_base_url: `${process.env.SPRITES_GATEWAY_URL}/claude/conn_1` }],
  };
  owner = await newBusiness();
});
afterEach(() => expect(script).toEqual([]));

async function turn(ctx: Ctx, text: string, replies: Reply[], conversationId?: string) {
  script = [...replies];
  const events: TurnEvent[] = [];
  for await (const event of runTurn(ctx, await copilotClient(), { text, conversationId })) events.push(event);
  const done = events.at(-1);
  if (done?.type !== "done") throw new Error("The turn did not finish");
  return { events, done };
}

describe("copilot", () => {
  it("answers from tool results through the connector gateway, showing formatted money", async () => {
    await newProduct(owner);
    const { done } = await turn(owner, "What do we stock?", [call("list_products", {}), say("Rice sells for ₦1,500.00.")]);
    expect(done.unverifiedAmounts).toEqual([]);
    const result = requests[1]!.body.messages.at(-1).content[0];
    expect(JSON.parse(result.content)).toMatchObject([{ name: "Rice", price: "₦1,500.00", onHand: "10" }]);
    expect(requests[0]!.body.tools).toHaveLength(tools.length);
  });

  it("files a money change for confirmation instead of making it", async () => {
    const { events } = await turn(owner, "Spent 500 on tea", [
      call("record_expense", { category: "other", description: "Tea", amount: "500", method: "cash" }),
      say("₦500.00 for tea is waiting for you to confirm."),
    ]);
    expect(events).toContainEqual(expect.objectContaining({ type: "approval", level: "confirm" }));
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
    await expect(cut).rejects.toThrow(/could not finish/);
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
    await expect(turn(await newBusiness(), "Hi", [], done.conversationId)).rejects.toThrow(/not found/);
  });

  it("also finds Claude when it is connected with an API key", async () => {
    connectors = { connections: [{ provider: "anthropic", gateway_base_url: "http://sprite.test/anthropic/conn_2/" }] };
    expect((await copilotClient()).baseURL).toBe("http://sprite.test/anthropic/conn_2");
  });

  it("explains a missing or restricted connector", async () => {
    connectors = { connections: [] };
    await expect(copilotClient()).rejects.toThrow(/No claude connector/);
    connectors = { restricted: [{ provider: "claude", access_reason: "labels do not match" }] };
    await expect(copilotClient()).rejects.toThrow(/labels do not match/);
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
