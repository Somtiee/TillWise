import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { type Outcome, runQuery, submitCommand } from "@/core/operations";
import { findOperation, operations } from "@/modules/registry";

const APPROVAL_NOTE = " This is filed for a person to confirm; it has not happened until they do.";

export const tools: Anthropic.Tool[] = operations.filter((operation) => operation.copilot !== false).map((operation) => {
  const { $schema: _, ...schema } = z.toJSONSchema(operation.input, { io: "input" });
  return {
    name: operation.name,
    description: operation.description + (operation.kind === "command" && operation.financial ? APPROVAL_NOTE : ""),
    input_schema: schema as Anthropic.Tool.InputSchema,
  };
});

/** Shows the model "₦1,500.50" rather than minor units it could misread by a factor of 100. */
const forModel = (value: unknown) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && "minor" in item && "display" in item ? item.display : item,
  );

export interface ToolRun {
  block: Anthropic.ToolResultBlockParam;
  outcome?: Outcome;
}

export async function runTool(ctx: Ctx, call: Anthropic.ToolUseBlock): Promise<ToolRun> {
  const reply = (content: string, is_error = false): Anthropic.ToolResultBlockParam => ({
    type: "tool_result",
    tool_use_id: call.id,
    content,
    is_error,
  });
  try {
    const operation = findOperation(call.name);
    if (!operation || operation.copilot === false) throw new AppError("not_found", `Unknown tool: ${call.name}`);
    const agentCtx: Ctx = { ...ctx, via: "agent" };
    if (operation.kind === "query") {
      return { block: reply(forModel(await runQuery(agentCtx, operation, call.input))) };
    }
    const outcome = await submitCommand(agentCtx, operation, call.input, `agent:${call.id}`);
    return { block: reply(forModel(outcome)), outcome };
  } catch (error) {
    if (error instanceof AppError) return { block: reply(error.message, true) };
    console.error(`Tool ${call.name} failed`, error);
    return { block: reply("The tool failed unexpectedly. Nothing was changed.", true) };
  }
}
