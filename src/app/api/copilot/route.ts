import { z } from "zod";
import { copilotClient } from "@/agent/client";
import { runTurn } from "@/agent/turn";
import { getCtx } from "@/auth/session";
import { errorBody, readJson, respond } from "../respond";

const turnInput = z.object({ conversationId: z.uuid().optional(), text: z.string().trim().min(1).max(4_000) });

/** Streams newline-delimited JSON TurnEvents. A failure after streaming starts arrives as a final { error }. */
export async function POST(request: Request) {
  let turn: ReturnType<typeof runTurn>;
  try {
    const ctx = await getCtx();
    const input = await readJson(request, turnInput);
    turn = runTurn(ctx, await copilotClient(), input);
  } catch (error) {
    return respond(() => Promise.reject(error));
  }
  const encoder = new TextEncoder();
  const line = (value: unknown) => encoder.encode(`${JSON.stringify(value)}\n`);
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await turn.next();
        if (done) controller.close();
        else controller.enqueue(line(value));
      } catch (error) {
        controller.enqueue(line(errorBody(error)));
        controller.close();
      }
    },
    async cancel() {
      await turn.return(undefined);
    },
  });
  return new Response(body, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}
