/** Who works in this business, what each may do, and who has been asked to join. Who somebody is comes from the session alone. */
import { and, asc, count, desc, eq, gt, inArray, isNull, max, ne, notInArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { auditEvents, businesses, invitations, memberships, notifications, users } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Role, TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { defineCommand, defineQuery, type Json } from "@/core/operations";
import { ABILITIES, abilitiesOf, type Ability, ABILITY_KEYS, tidyPermissions } from "@/core/permissions";
import { removeMembership, revokeInvitation } from "@/integrations/workos";
import { tracked } from "./connections";
import { idInput, limitInput } from "./shared";

export const INVITATION_DAYS = 7;
/** Each one is a real email to somebody, so a business can't send them without end. */
const INVITATIONS_A_DAY = 10;

/** There is one owner: the person who set the business up. Handing a business over is not something a form should do. */
const roleInput = z.enum(["manager", "staff"]);
const permissionsInput = z.partialRecord(z.enum(ABILITY_KEYS as [Ability, ...Ability[]]), z.boolean()).default({});
const emailInput = z.string().trim().toLowerCase().max(200).pipe(z.email("Type a full email address"));
const nameOf = (person: { name: string | null; email: string }) => person.name ?? person.email;
const listed = (abilities: Ability[]) => abilities.map((ability) => ABILITIES[ability].label.toLowerCase()).join(", ");
/** The choices in words, for the summary and the history. */
const changesOf = (permissions: Partial<Record<Ability, boolean>>) => {
  const [on, off] = [true, false].map((given) => ABILITY_KEYS.filter((ability) => permissions[ability] === given));
  return [on!.length && `also ${listed(on!)}`, off!.length && `not ${listed(off!)}`].filter(Boolean).join("; ");
};

/** A person can see their own place in every business they belong to, so each look at this table names the business too. */
const here = (ctx: TxCtx) => eq(memberships.businessId, ctx.business.id);

export const teamMembers = defineQuery({
  name: "team_members",
  description: "Everyone who works in this business and what each may do.",
  input: z.object({}),
  minRole: "staff",
  copilot: false,
  async run(ctx) {
    const isOwner = ctx.role === "owner";
    const people = await ctx.tx
      .select({ id: users.id, name: users.name, email: users.email, role: memberships.role, permissions: memberships.permissions, joinedAt: memberships.createdAt, removedAt: memberships.removedAt })
      .from(memberships).innerJoin(users, eq(users.id, memberships.userId))
      .where(and(here(ctx), isOwner ? undefined : isNull(memberships.removedAt)))
      .orderBy(desc(memberships.role), asc(memberships.createdAt));
    const last = new Map(isOwner ? (await ctx.tx.select({ id: auditEvents.userId, at: max(auditEvents.createdAt) }).from(auditEvents).groupBy(auditEvents.userId)).map((row) => [row.id, row.at]) : []);
    const open = isOwner
      ? await ctx.tx.select({ id: invitations.id, email: invitations.email, role: invitations.role, permissions: invitations.permissions, status: invitations.status, error: invitations.error, expiresAt: invitations.expiresAt, createdAt: invitations.createdAt })
        .from(invitations).where(inArray(invitations.status, ["sending", "sent", "failed", "declined"])).orderBy(desc(invitations.createdAt)).limit(50)
      : [];
    const now = Date.now();
    // A newer invitation to the same address, or their having joined, settles the ones before it.
    const settled = new Set(people.filter((person) => !person.removedAt).map((person) => person.email.toLowerCase()));
    const shown = open.filter((row) => !settled.has(row.email) && settled.add(row.email));
    const show = (person: (typeof people)[number]) => ({
      id: person.id,
      name: nameOf(person),
      role: person.role,
      isMe: person.id === ctx.userId,
      joinedAt: person.joinedAt,
      removedAt: person.removedAt,
      // Addresses and what each person may do are between them and the owner.
      ...((isOwner || person.id === ctx.userId) && { email: person.email, permissions: person.permissions, abilities: abilitiesOf(person) }),
      ...(isOwner && { lastActiveAt: last.get(person.id) ?? null }),
    });
    return {
      members: people.filter((person) => !person.removedAt).map(show),
      former: people.filter((person) => person.removedAt).map(show),
      invitations: shown.map((row) => ({ ...row, status: row.status === "sent" && row.expiresAt.getTime() < now ? ("expired" as const) : row.status === "sending" && now - row.createdAt.getTime() > 120_000 ? ("failed" as const) : row.status })),
    };
  },
});

const WORDS: Record<string, string> = {
  "member.invited": "Invited someone", "member.invitation_sent": "Invitation sent", "member.invitation_failed": "Invitation not sent", "member.invitation_revoked": "Invitation cancelled", "member.joined": "Joined the team", "member.invitation_declined": "Declined the invitation",
  "member.changed": "Changed what a member may do", "member.removed": "Removed a member", "approval.requested": "Asked for approval", "approval.rejected": "Rejected a request",
  "business.ai_allowed": "Switched AI answers on", "business.ai_stopped": "Switched AI answers off", "business.voice_allowed": "Switched voice on", "business.voice_stopped": "Switched voice off",
};
const words = (action: string) => {
  const plain = action.split(/[._]/).join(" ");
  return WORDS[action] ?? plain[0]!.toUpperCase() + plain.slice(1);
};
/** One line about the event, from what it kept. Never a whole record. */
function about(details: Json): string | null {
  const text = (key: string) => (typeof details[key] === "string" && details[key] ? (details[key] as string) : null);
  return text("summary") ?? text("name") ?? text("title") ?? text("email") ?? (typeof details.number === "number" ? `Number ${details.number}` : null) ?? text("reason");
}

export const teamActivity = defineQuery({
  name: "team_activity",
  description: "Who did what, who asked for it and who approved it, newest first.",
  input: z.object({ userId: idInput.optional().describe("Only what this member did"), before: z.iso.datetime().optional().describe("Only what came earlier"), limit: limitInput }),
  minRole: "manager",
  copilot: false,
  async run(ctx, { userId, before, limit }) {
    const requester = alias(users, "requester");
    const rows = await ctx.tx
      .select({ id: auditEvents.id, action: auditEvents.action, actor: auditEvents.actor, details: auditEvents.details, at: auditEvents.createdAt, name: users.name, email: users.email, askedName: requester.name, askedEmail: requester.email })
      .from(auditEvents)
      .leftJoin(users, eq(users.id, auditEvents.userId))
      .leftJoin(requester, sql`${requester.id}::text = ${auditEvents.details} ->> 'requestedBy'`)
      .where(and(
        // The record that was approved has an event of its own, which says who approved it.
        notInArray(auditEvents.action, ["approval.executed"]),
        userId ? sql`(${auditEvents.userId} = ${userId} or ${auditEvents.details} ->> 'requestedBy' = ${userId})` : undefined,
        before ? sql`${auditEvents.createdAt} < ${before}` : undefined,
      ))
      .orderBy(desc(auditEvents.createdAt)).limit(limit + 1);
    return {
      more: rows.length > limit,
      rows: rows.slice(0, limit).map(({ details, name, email, askedName, askedEmail, ...row }) => {
        const kept = details as Json;
        const decided = typeof kept.approvalId === "string";
        const who = email && row.actor !== "system" ? nameOf({ name, email }) : "TILLWISE";
        const asked = askedEmail ? nameOf({ name: askedName, email: askedEmail }) : null;
        return {
          id: row.id, at: row.at, what: words(row.action), about: about(kept),
          by: decided ? (asked ?? who) : who,
          approvedBy: decided ? who : null,
          copilot: row.actor === "agent" || kept.requestedVia === "agent",
        };
      }),
    };
  },
});

/** Internal: src/auth/invitations.ts sends it through WorkOS and then says how that went. */
export const beginInvitation = defineCommand({
  name: "begin_invitation",
  description: "Write down an invitation that is about to be sent.",
  input: z.object({ email: emailInput, role: roleInput, permissions: permissionsInput }),
  minRole: "owner",
  copilot: false,
  internal: true,
  financial: false,
  async prepare(ctx, input) {
    const [member] = await ctx.tx.select({ role: memberships.role }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(here(ctx), sql`lower(${users.email}) = ${input.email}`, isNull(memberships.removedAt)));
    if (member) throw new AppError("conflict", "This person already works here");
    const [today] = await ctx.tx.select({ sent: count() }).from(invitations).where(gt(invitations.createdAt, new Date(Date.now() - 86_400_000)));
    if (today!.sent >= INVITATIONS_A_DAY) throw new AppError("conflict", `You can send ${INVITATIONS_A_DAY} invitations a day. Try again tomorrow`);
    return { input: { ...input, permissions: tidyPermissions(input.role, input.permissions) }, summary: `Invite ${input.email} as ${input.role}`, sensitive: null };
  },
  async run(ctx, { email, role, permissions }) {
    // A second invitation takes the place of the first, so only the newest can be used.
    const replaced = await ctx.tx.update(invitations).set({ status: "revoked", updatedAt: new Date() })
      .where(and(eq(invitations.email, email), inArray(invitations.status, ["sending", "sent"]))).returning({ workosId: invitations.workosInvitationId });
    const [row] = await ctx.tx.insert(invitations)
      .values({ businessId: ctx.business.id, email, role, permissions, invitedBy: ctx.userId, expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000) }).returning({ id: invitations.id });
    const [business] = await ctx.tx.select({ organizationId: businesses.workosOrganizationId }).from(businesses).where(eq(businesses.id, ctx.business.id));
    return {
      result: { invitationId: row!.id, replaced: replaced.flatMap(({ workosId }) => workosId ?? []), organizationId: business!.organizationId },
      audit: { action: "member.invited", entityType: "invitation", entityId: row!.id, details: { summary: `${email} as ${role}${changesOf(permissions) && ` (${changesOf(permissions)})`}` } },
    };
  },
});

export const finishInvitation = defineCommand({
  name: "finish_invitation",
  description: "Note how sending an invitation went.",
  input: z.object({ invitationId: idInput, organizationId: z.string().min(1).nullable(), workosInvitationId: z.string().min(1).optional(), expiresAt: z.iso.datetime().optional(), error: z.string().max(300).optional() }),
  minRole: "owner",
  copilot: false,
  internal: true,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: input.workosInvitationId ? "Invitation sent" : "Invitation not sent", sensitive: null };
  },
  async run(ctx, { invitationId, organizationId, workosInvitationId, expiresAt, error }) {
    if (organizationId) await ctx.tx.update(businesses).set({ workosOrganizationId: organizationId }).where(and(eq(businesses.id, ctx.business.id), isNull(businesses.workosOrganizationId)));
    const [row] = await ctx.tx.update(invitations)
      .set(workosInvitationId ? { status: "sent", workosInvitationId, updatedAt: new Date(), ...(expiresAt && { expiresAt: new Date(expiresAt) }) } : { status: "failed", error: error ?? "It was not sent", updatedAt: new Date() })
      .where(and(eq(invitations.id, invitationId), eq(invitations.status, "sending"))).returning({ email: invitations.email });
    if (!row) throw new AppError("conflict", "This invitation was changed in the meantime");
    return {
      result: { invitationId },
      audit: { action: workosInvitationId ? "member.invitation_sent" : "member.invitation_failed", entityType: "invitation", entityId: invitationId, details: { email: row.email, ...(error && { error }) } },
    };
  },
});

export const cancelInvitation = defineCommand({
  name: "cancel_invitation",
  description: "Cancel an invitation, so that it can't be used any more.",
  input: z.object({ invitationId: idInput }),
  minRole: "owner",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    const [row] = await ctx.tx.select({ email: invitations.email }).from(invitations).where(eq(invitations.id, input.invitationId));
    if (!row) throw new AppError("not_found", "Invitation not found");
    return { input, summary: `Cancel the invitation to ${row.email}`, sensitive: null };
  },
  async run(ctx, { invitationId }) {
    const [row] = await ctx.tx.update(invitations).set({ status: "revoked", updatedAt: new Date() })
      .where(and(eq(invitations.id, invitationId), inArray(invitations.status, ["sending", "sent", "failed", "declined"]))).returning({ email: invitations.email, workosId: invitations.workosInvitationId });
    if (!row) throw new AppError("conflict", "This invitation is not open any more");
    return { result: { invitationId, workosId: row.workosId }, audit: { action: "member.invitation_revoked", entityType: "invitation", entityId: invitationId, details: { email: row.email } } };
  },
  // It is already useless here. This also ends the link in the email.
  async afterwards(ctx, _input, result) {
    if (typeof result.workosId === "string") await tracked(ctx, "workos", "revoke", () => revokeInvitation(result.workosId as string));
  },
});

const memberInput = z.object({ userId: idInput });

export const changeMember = defineCommand({
  name: "change_member",
  description: "Change a member's role and what they may do.",
  input: memberInput.extend({ role: roleInput, permissions: permissionsInput }),
  minRole: "owner",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    const person = await loadMember(ctx, input.userId);
    return { input: { ...input, permissions: tidyPermissions(input.role, input.permissions) }, summary: `Make ${nameOf(person)} ${input.role}`, sensitive: null };
  },
  async run(ctx, { userId, role, permissions }) {
    const before = await loadMember(ctx, userId, true);
    await ctx.tx.update(memberships).set({ role, permissions }).where(and(here(ctx), eq(memberships.userId, userId)));
    const kept = changesOf(permissions);
    return {
      result: { userId },
      audit: { action: "member.changed", entityType: "member", entityId: userId, details: { summary: `${nameOf(before)}: ${before.role === role ? role : `${before.role} to ${role}`}${kept && ` (${kept})`}`, before: { role: before.role, permissions: before.permissions }, after: { role, permissions } } },
    };
  },
});

export const removeMember = defineCommand({
  name: "remove_member",
  description: "End a member's access to this business. What they recorded stays.",
  input: memberInput,
  minRole: "owner",
  copilot: false,
  financial: false,
  async prepare(ctx, input) {
    return { input, summary: `Remove ${nameOf(await loadMember(ctx, input.userId))} from the team`, sensitive: null };
  },
  async run(ctx, { userId }) {
    const person = await loadMember(ctx, userId, true);
    await ctx.tx.update(memberships).set({ removedAt: new Date(), removedBy: ctx.userId, workosMembershipId: null }).where(and(here(ctx), eq(memberships.userId, userId)));
    return { result: { userId, workosId: person.workosId }, audit: { action: "member.removed", entityType: "member", entityId: userId, details: { summary: `${nameOf(person)}, who was ${person.role}` } } };
  },
  // Their access here ended with the change above. This also ends their membership in WorkOS.
  async afterwards(ctx, _input, result) {
    if (typeof result.workosId === "string") await tracked(ctx, "workos", "remove", () => removeMembership(result.workosId as string));
  },
});

/** Takes a demo shop out of its owner's list, when they start a fresh one. Its records stay, as every record does. */
export const leaveDemo = defineCommand({
  name: "leave_demo",
  description: "Leave a demo shop.",
  input: z.object({}),
  minRole: "owner",
  copilot: false,
  internal: true,
  financial: false,
  async prepare(ctx, input) {
    if (!ctx.business.isDemo) throw new AppError("forbidden", "Only a demo shop can be set aside");
    return { input, summary: "Set this demo shop aside", sensitive: null };
  },
  async run(ctx) {
    await ctx.tx.update(memberships).set({ removedAt: new Date(), removedBy: ctx.userId }).where(and(here(ctx), eq(memberships.userId, ctx.userId)));
    return { result: {}, audit: { action: "business.demo_set_aside", entityType: "business", entityId: ctx.business.id, details: {} } };
  },
});

async function loadMember(ctx: TxCtx, userId: string, lock = false) {
  const found = ctx.tx
    .select({ name: users.name, email: users.email, role: memberships.role, permissions: memberships.permissions, workosId: memberships.workosMembershipId })
    .from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(here(ctx), eq(memberships.userId, userId), isNull(memberships.removedAt)));
  const [person] = await (lock ? found.for("update", { of: memberships }) : found);
  if (!person) throw new AppError("not_found", "This person does not work here");
  if (person.role === "owner") throw new AppError("forbidden", "The owner's place can't be changed here");
  return person;
}

// ── Joining. The person is signed in but belongs to no business here yet, so these are not registered operations. ──

export interface OpenInvitation { id: string; businessId: string; businessName: string; isDemo: boolean; role: Role; invitedBy: string; expiresAt: Date; workosInvitationId: string; organizationId: string }

/** Open invitations to the address the identity provider gave for this person. The caller makes sure it was verified. */
export async function invitationsFor(userId: string): Promise<OpenInvitation[]> {
  return withTenant({ businessId: null, userId }, async (tx) => {
    const { rows } = await tx.execute<{ id: string; business_id: string; business_name: string; is_demo: boolean; role: Role; invited_by: string; expires_at: Date | string; workos_invitation_id: string; workos_organization_id: string }>(sql`select * from app_invitations_for(${userId})`);
    return rows.map((row) => ({ id: row.id, businessId: row.business_id, businessName: row.business_name, isDemo: row.is_demo, role: row.role, invitedBy: row.invited_by, expiresAt: new Date(row.expires_at), workosInvitationId: row.workos_invitation_id, organizationId: row.workos_organization_id }));
  });
}

/** Takes an open invitation, once and only once. `workosMembershipId` is the proof that WorkOS agrees. */
export async function joinBusiness(userId: string, invitation: OpenInvitation, workosMembershipId: string): Promise<void> {
  await withTenant({ businessId: invitation.businessId, userId }, async (tx) => {
    const [taken] = await tx.update(invitations).set({ status: "accepted", acceptedBy: userId, updatedAt: new Date() })
      .where(and(eq(invitations.id, invitation.id), eq(invitations.status, "sent"), gt(invitations.expiresAt, new Date()))).returning();
    if (!taken || taken.role === "owner") throw new AppError("conflict", "This invitation is not open any more. Ask for a new one");
    const place = { role: taken.role, permissions: taken.permissions, workosMembershipId };
    await tx.insert(memberships).values({ businessId: invitation.businessId, userId, ...place })
      // Somebody who worked here before gets today's role, not the one they used to have. The owner's place is never touched.
      .onConflictDoUpdate({ target: [memberships.businessId, memberships.userId], set: { ...place, removedAt: null, removedBy: null }, setWhere: ne(memberships.role, "owner") });
    const [person] = await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId));
    await tx.insert(auditEvents).values({ businessId: invitation.businessId, actor: "user", userId, action: "member.joined", entityType: "member", entityId: userId, details: { summary: `As ${taken.role}`, invitedBy: taken.invitedBy } });
    await tx.insert(notifications).values({ businessId: invitation.businessId, kind: "team", title: "Someone joined the team", body: `${nameOf(person!)} joined as ${taken.role}`, href: "/settings/team" });
  });
}

export async function declineInvitation(userId: string, invitation: OpenInvitation): Promise<void> {
  await withTenant({ businessId: invitation.businessId, userId }, async (tx) => {
    const [row] = await tx.update(invitations).set({ status: "declined", updatedAt: new Date() }).where(and(eq(invitations.id, invitation.id), eq(invitations.status, "sent"))).returning({ id: invitations.id });
    if (!row) throw new AppError("conflict", "This invitation is not open any more");
    await tx.insert(auditEvents).values({ businessId: invitation.businessId, actor: "user", userId, action: "member.invitation_declined", entityType: "invitation", entityId: invitation.id, details: {} });
  });
}
