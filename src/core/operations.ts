/**
 * Every read and write in TILLWISE is a query or a command defined here and listed in
 * src/modules/registry.ts. The HTTP API and the copilot's tools are both generated from that
 * registry, so validation, permissions, approvals, idempotency and audit apply to both equally.
 */
import { log } from "@/core/log";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { approvals, auditEvents, commandExecutions, notifications } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { type Ctx, hasRole, type Role, type TxCtx } from "./context";
import { AppError } from "./errors";
import { ABILITIES, abilityFor, can } from "./permissions";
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
  /** Asks a service outside this server, before the transaction opens, so a slow one never holds a database connection. */
  gather?(ctx: Ctx, input: z.output<S>): Promise<unknown>;
  run(ctx: TxCtx, input: z.output<S>, gathered?: unknown): Promise<unknown>;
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
  /** Slow work with a service outside this server, started once the change is saved and not waited for. It must keep note of its own failures. */
  afterwards?(ctx: Ctx, input: z.output<S>, result: Json): Promise<void>;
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

/**
 * Who may say yes or no to a request. The owner always. The person who asked, when it only waits for their own yes, or to
 * take it back. And someone the owner trusts to approve, but never for a request of their own.
 */
export function mayDecide(ctx: Pick<Ctx, "role" | "permissions">, request: { isRequester: boolean; level: "confirm" | "owner" }, decision: "approve" | "reject"): boolean {
  if (ctx.role === "owner") return true;
  if (request.isRequester) return request.level === "confirm" || decision === "reject";
  return request.level === "owner" && can(ctx, "approve_requests");
}

function parse<S extends Schema>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", z.prettifyError(parsed.error));
  return parsed.data;
}

/** The role first, then what the owner allows this person. The same check for a screen, the API and the copilot. */
function requireAccess(ctx: Ctx, operation: Operation) {
  if (!hasRole(ctx.role, operation.minRole)) throw new AppError("forbidden", `This needs the ${operation.minRole} role`);
  const ability = abilityFor(operation.name);
  if (ability && !can(ctx, ability)) throw new AppError("forbidden", `The owner has not given you this permission: ${ABILITIES[ability].label.toLowerCase()}`);
}

const underway = new Set<Promise<void>>();

function carryOn(ctx: Ctx, command: Command, input: unknown, result: Json) {
  if (!command.afterwards) return;
  const work: Promise<void> = command
    .afterwards({ ...ctx }, input as never, result)
    .catch((error: unknown) => log("error", "work after a command failed", { command: command.name, error }))
    .finally(() => underway.delete(work));
  underway.add(work);
}

/** Resolves when nothing started by a command is still running. For tests and scripts. */
export async function settled(): Promise<void> {
  while (underway.size) await Promise.all(underway);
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
  requireAccess(ctx, query);
  const input = parse(query.input, rawInput);
  const gathered = await query.gather?.(ctx, input);
  return withTenant(scopeOf(ctx), (tx) => query.run({ ...ctx, tx }, input, gathered));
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
  requireAccess(ctx, command);
  const requested = parse(command.input, rawInput);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([command.name, ctx.userId, requested]))
    .digest("hex");

  let done: { input: unknown; result: Json } | null = null;
  const outcome = await withTenant(scopeOf(ctx), async (tx) => {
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
    const harmless = command.harmless?.(input) ?? false;
    if (ctx.via === "system" && (command.financial || sensitive || !(harmless || command.internal))) throw new AppError("forbidden", "Scheduled work can't change the business's records");
    const level = approvalLevel(ctx, harmless, sensitive);
    let outcome: Outcome;
    if (level === "none") {
      const { result, audit } = await command.run(txCtx, input);
      await writeAudit(txCtx, audit);
      outcome = { status: "executed", summary, result };
      done = { input, result };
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
  if (done) carryOn(ctx, command, (done as { input: unknown }).input, (done as { result: Json }).result);
  return outcome;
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
  let follow = () => {};
  const decided = await withTenant(scopeOf(ctx), async (tx) => {
    const txCtx: TxCtx = { ...ctx, tx };
    const [approval] = await tx.select().from(approvals).where(eq(approvals.id, approvalId)).for("update");
    if (!approval) throw new AppError("not_found", "Approval not found");
    if (approval.status !== "pending") throw new AppError("conflict", `Already ${approval.status}`);

    const isRequester = approval.requestedBy === ctx.userId;
    if (!mayDecide(ctx, { isRequester, level: approval.level }, decision)) throw new AppError("forbidden", "This needs the owner's approval");

    let result: Json | undefined;
    if (decision === "approve") {
      const command = findCommand(approval.command);
      requireAccess(ctx, command);
      const input = parse(command.input, approval.input);
      const executed = await command.run(txCtx, input);
      result = executed.result;
      follow = () => carryOn(ctx, command, input, executed.result);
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
    return { status, summary: approval.summary, result } as const;
  });
  follow();
  return decided;
}
