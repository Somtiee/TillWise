/** Sending and taking invitations: WorkOS does its part first, and TILLWISE says it happened only when WorkOS did. */
import { log } from "@/core/log";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { submitCommand } from "@/core/operations";
import { canInvite, ensureOrganization, revokeInvitation, sendInvitation, settleInvitation } from "@/integrations/workos";
import { tracked } from "@/modules/connections";
import { beginInvitation, declineInvitation, finishInvitation, INVITATION_DAYS, invitationsFor, joinBusiness } from "@/modules/team";
import type { Identity } from "./provider";

type Person = Identity & { userId: string };

export async function inviteMember(ctx: Ctx, me: Identity, input: unknown, key: string) {
  if (!canInvite()) throw new AppError("unavailable", "Invitations need WorkOS, and it is not set up on this server");
  const begun = await submitCommand(ctx, beginInvitation, input, key);
  if (begun.status !== "executed") throw new AppError("forbidden", "Only the owner can invite people");
  const { invitationId, replaced, organizationId: known } = begun.result as { invitationId: string; replaced: string[]; organizationId: string | null };
  const { email } = beginInvitation.input.parse(input) as { email: string };
  let organizationId = known;
  try {
    const sent = await tracked(ctx, "workos", "invite", async () => {
      organizationId = await ensureOrganization(ctx.business, known, me.workosUserId);
      for (const earlier of replaced) await revokeInvitation(earlier);
      return sendInvitation({ email, organizationId, inviterWorkosId: me.workosUserId, days: INVITATION_DAYS });
    });
    await submitCommand(ctx, finishInvitation, { invitationId, organizationId, workosInvitationId: sent.id, expiresAt: sent.expiresAt.toISOString() }, `${key}:sent`);
    return { invitationId, email, expiresAt: sent.expiresAt };
  } catch (error) {
    const message = error instanceof AppError ? error.message : "It could not be sent";
    await submitCommand(ctx, finishInvitation, { invitationId, organizationId, error: message }, `${key}:failed`).catch((failure) => log("error", "an invitation that failed was not noted", { error: failure }));
    throw error;
  }
}

/** Only for an address the identity provider has verified, so that nobody joins by claiming someone else's. */
export const openInvitations = async (person: Person) => (person.emailVerified ? invitationsFor(person.userId) : []);

async function mine(person: Person, invitationId: string) {
  const invitation = (await openInvitations(person)).find((item) => item.id === invitationId);
  if (!invitation) throw new AppError("not_found", "This invitation is not open, or it is for another address");
  return invitation;
}

export async function acceptInvitation(person: Person, invitationId: string) {
  const invitation = await mine(person, invitationId);
  const membershipId = await settleInvitation(invitation.workosInvitationId, invitation.organizationId, person.workosUserId);
  await joinBusiness(person.userId, invitation, membershipId);
  return { businessId: invitation.businessId, name: invitation.businessName };
}

export async function refuseInvitation(person: Person, invitationId: string) {
  const invitation = await mine(person, invitationId);
  await declineInvitation(person.userId, invitation);
  await revokeInvitation(invitation.workosInvitationId).catch((error) => log("error", "a declined invitation is still open in WorkOS", { error }));
}
