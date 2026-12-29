/**
 * Every read and write in TILLWISE is a query or a command defined here and listed in
 * src/modules/registry.ts. The HTTP API and the copilot's tools are both generated from that
 * registry, so validation, permissions, approvals, idempotency and audit apply to both equally.
 */
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { approvals, auditEvents, commandExecutions, notifications } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { type Ctx, hasRole, type Role, type TxCtx } from "./context";
import { AppError } from "./errors";
import { buildPreview, type Preview, visiblePreview } from "./preview";

type Schema = z.ZodObject;
export type Json = Record<string, unknown>;

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId: string;
  details: Json;
}

export interface Query<S extends Schema = Schema> {
  kind: "query";
  name: string;
  description: string;
  input: S;
  minRole: Role;
  /** False for screens' own queries, which would only crowd the copilot's tool list. */
  copilot?: false;
  run(ctx: TxCtx, input: z.output<S>): Promise<unknown>;
}

export interface Prepared<S extends Schema> {
  /** Input with every default (date, price) resolved, so an approval executes exactly what was shown. */
  input: z.output<S>;
  /** Plain-language description built from database values, never from model text. */
  summary: string;
  /** Why this needs an owner, or null for routine work. */
  sensitive: string | null;
}

export interface Command<S extends Schema = Schema> {
  kind: "command";
  name: string;
  description: string;
  input: S;
  minRole: Role;
  /** False when only a person at a screen can sensibly do it, such as choosing a picture. */
  copilot?: false;
  /** Called only by TILLWISE's own code, which has already checked something the caller cannot be trusted to say, such as where a file was stored. */
  internal?: true;
  /** Touches money or stock. */
  financial: boolean;
  /** Whatever the copilot asks for waits for a person. The one exception is work that changes no record and tells nobody. */
  harmless?(input: z.output<S>): boolean;
  prepare(ctx: TxCtx, input: z.output<S>): Promise<Prepared<S>>;
  run(ctx: TxCtx, input: z.output<S>): Promise<{ result: Json; audit: AuditEntry }>;
}

export type Operation = Query | Command;

export type Outcome =
  | { status: "executed"; summary: string; result: Json }
  | { status: "pending_approval"; approvalId: string; level: "confirm" | "owner"; summary: string; reason: string; preview: Preview | null };

export const defineQuery = <S extends Schema>(query: Omit<Query<S>, "kind">) =>
  ({ kind: "query", ...query }) as unknown as Query;
export const defineCommand = <S extends Schema>(command: Omit<Command<S>, "kind">) =>
  ({ kind: "command", ...command }) as unknown as Command;

/** The whole approval policy. Pure, so it can be read and tested in one place. */
export function approvalLevel(
  ctx: Pick<Ctx, "role" | "via">,
  harmless: boolean,
  sensitive: string | null,
): "none" | "confirm" | "owner" {
  if (sensitive && ctx.role !== "owner") return "owner";
  if (ctx.via === "agent" && !harmless) return "confirm";
  return "none";
}

function parse<S extends Schema>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", z.prettifyError(parsed.error));
  return parsed.data;
}

function requireRole(ctx: Ctx, minimum: Role) {
  if (!hasRole(ctx.role, minimum)) throw new AppError("forbidden", `This needs the ${minimum} role`);
}

const scopeOf = (ctx: Ctx) => ({ businessId: ctx.business.id, userId: ctx.userId });

export async function writeAudit(ctx: TxCtx, entry: AuditEntry) {
  await ctx.tx.insert(auditEvents).values({
    businessId: ctx.business.id,
    actor: ctx.via,
    userId: ctx.userId,
    ...entry,
    details: ctx.conversationId ? { ...entry.details, conversationId: ctx.conversationId } : entry.details,
  });
}

export async function runQuery(ctx: Ctx, query: Query, rawInput: unknown): Promise<unknown> {
  requireRole(ctx, query.minRole);
  const input = parse(query.input, rawInput);
  return withTenant(scopeOf(ctx), (tx) => query.run({ ...ctx, tx }, input));
}

/**
 * Runs a command, or files it for approval. Everything happens in one transaction: either the
 * change, its audit event and its idempotency record all exist, or none do.
 */
export async function submitCommand(
  ctx: Ctx,
  command: Command,
  rawInput: unknown,
  idempotencyKey: string,
): Promise<Outcome> {
  requireRole(ctx, command.minRole);
  const requested = parse(command.input, rawInput);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([command.name, ctx.userId, requested]))
    .digest("hex");

  return withTenant(scopeOf(ctx), async (tx) => {
    const txCtx: TxCtx = { ...ctx, tx };
    const key = and(
      eq(commandExecutions.businessId, ctx.business.id),
      eq(commandExecutions.idempotencyKey, idempotencyKey),
    );
    // A concurrent duplicate blocks here until the first attempt commits, then replays its outcome.
    const claimed = await tx
      .insert(commandExecutions)
      .values({ businessId: ctx.business.id, idempotencyKey, fingerprint })
      .onConflictDoNothing()
      .returning();
    if (claimed.length === 0) {
      const [previous] = await tx.select().from(commandExecutions).where(key);
      if (previous?.fingerprint !== fingerprint) {
        throw new AppError("conflict", "This idempotency key was already used for a different request");
      }
      return previous.outcome as Outcome;
    }

    const { input, summary, sensitive } = await command.prepare(txCtx, requested);
    const level = approvalLevel(ctx, command.harmless?.(input) ?? false, sensitive);
    let outcome: Outcome;
    if (level === "none") {
      const { result, audit } = await command.run(txCtx, input);
      await writeAudit(txCtx, audit);
      outcome = { status: "executed", summary, result };
    } else {
      // Tried as the person who will confirm it, because that is who it will run as.
      const decider: TxCtx = { ...txCtx, via: "user", role: level === "owner" ? "owner" : ctx.role };
      const preview = await buildPreview(decider, input, (trial) => command.run(trial, input));
      const [approval] = await tx
        .insert(approvals)
        .values({
          businessId: ctx.business.id,
          command: command.name,
          input,
          summary,
          preview,
          level,
          requestedBy: ctx.userId,
          requestedVia: ctx.via,
          conversationId: ctx.conversationId,
        })
        .returning({ id: approvals.id });
      const approvalId = approval!.id;
      await writeAudit(txCtx, {
        action: "approval.requested",
        entityType: "approval",
        entityId: approvalId,
        details: { command: command.name, summary, level },
      });
      if (level === "owner") {
        await tx.insert(notifications).values({
          businessId: ctx.business.id,
          kind: "approval",
          title: "Approval needed",
          body: summary,
          href: "/approvals",
        });
      }
      const reason = sensitive ?? "Changes proposed by the copilot are confirmed by a person";
      outcome = { status: "pending_approval", approvalId, level, summary, reason, preview: visiblePreview(ctx, preview) };
    }
    await tx.update(commandExecutions).set({ outcome }).where(key);
    return outcome;
  });
}

/**
 * Approves or rejects a pending request. Deliberately not a registered operation: there is no tool
 * or generic endpoint through which the copilot could reach it.
 */
export async function decideApproval(
  ctx: Ctx,
  findCommand: (name: string) => Command,
  approvalId: string,
  decision: "approve" | "reject",
  note?: string,
): Promise<{ status: "executed" | "rejected"; summary: string; result?: Json }> {
  if (ctx.via !== "user") throw new AppError("forbidden", "Only a person can decide an approval");
  return withTenant(scopeOf(ctx), async (tx) => {
    const txCtx: TxCtx = { ...ctx, tx };
    const [approval] = await tx.select().from(approvals).where(eq(approvals.id, approvalId)).for("update");
    if (!approval) throw new AppError("not_found", "Approval not found");
    if (approval.status !== "pending") throw new AppError("conflict", `Already ${approval.status}`);

    const isRequester = approval.requestedBy === ctx.userId;
    const mayDecide = ctx.role === "owner" || (isRequester && (approval.level === "confirm" || decision === "reject"));
    if (!mayDecide) throw new AppError("forbidden", "This needs the owner's approval");

    let result: Json | undefined;
    if (decision === "approve") {
      const command = findCommand(approval.command);
      requireRole(ctx, command.minRole);
      const executed = await command.run(txCtx, parse(command.input, approval.input));
      result = executed.result;
      await writeAudit(txCtx, {
        ...executed.audit,
        details: {
          ...executed.audit.details,
          approvalId,
          requestedBy: approval.requestedBy,
          requestedVia: approval.requestedVia,
        },
      });
    }
    const status = decision === "approve" ? "executed" : "rejected";
    await tx
      .update(approvals)
      .set({ status, decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: note, result })
      .where(eq(approvals.id, approvalId));
    await writeAudit(txCtx, {
      action: `approval.${status}`,
      entityType: "approval",
      entityId: approvalId,
      details: { command: approval.command, summary: approval.summary, note: note ?? null },
    });
    return { status, summary: approval.summary, result };
  });
}
