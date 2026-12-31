import { log } from "@/core/log";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { type Outcome, runQuery, submitCommand } from "@/core/operations";
import { findOperation, operations } from "@/modules/registry";

const APPROVAL_NOTE = " This is filed for a person to confirm; it has not happened until they do.";

export const tools: Anthropic.Beta.BetaTool[] = operations.filter((operation) => operation.copilot !== false).map((operation) => {
  const { $schema: _, ...schema } = z.toJSONSchema(operation.input, { io: "input" });
  return {
    name: operation.name,
    description: operation.description + (operation.kind === "command" && !operation.harmless ? APPROVAL_NOTE : ""),
    input_schema: schema as Anthropic.Beta.BetaTool.InputSchema,
  };
});

/** Shows the model "₦1,500.50" rather than minor units it could misread by a factor of 100. */
const forModel = (value: unknown) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && "minor" in item && "display" in item ? item.display : item,
  );

export type ToolResult = { ok: true; value: unknown; outcome?: Outcome } | { ok: false; message: string };

/**
 * The one way anything on the copilot's side reaches the records, whether a model asked or TILLWISE's own answers did.
 * The person's identity, role and business come from the session in ctx, never from the arguments.
 */
export async function callTool(ctx: Ctx, call: { id: string; name: string; input: unknown }): Promise<ToolResult> {
  try {
    const operation = findOperation(call.name);
    if (!operation || operation.copilot === false) throw new AppError("not_found", `Unknown tool: ${call.name}`);
    const agentCtx: Ctx = { ...ctx, via: "agent" };
    if (operation.kind === "query") return { ok: true, value: await runQuery(agentCtx, operation, call.input) };
    const outcome = await submitCommand(agentCtx, operation, call.input, `agent:${call.id}`);
    return { ok: true, value: outcome, outcome };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, message: error.message };
    log("error", "tool failed", { tool: call.name, error });
    return { ok: false, message: "The tool failed unexpectedly. Nothing was changed." };
  }
}

export const toolBlock = (id: string, result: ToolResult): Anthropic.Beta.BetaToolResultBlockParam => ({
  type: "tool_result",
  tool_use_id: id,
  content: result.ok ? forModel(result.value) : result.message,
  is_error: !result.ok,
});
