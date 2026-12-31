/**
 * Organisations, invitations and memberships in WorkOS. TILLWISE decides who may do what; WorkOS sends the invitation and
 * proves who accepted it. Each business that invites someone gets one WorkOS organisation, marked with the business's id.
 * It uses the key that sign-in already needs. There is no second identity system.
 */
import { log } from "@/core/log";
import { AppError } from "@/core/errors";
import { inDevMode, workosConfigured } from "@/auth/provider";

export const canInvite = () => !inDevMode() && workosConfigured();

async function client() {
  if (!canInvite()) throw new AppError("unavailable", "Invitations need WorkOS, and it is not set up on this server");
  const { getWorkOS } = await import("@workos-inc/authkit-nextjs");
  return getWorkOS();
}

interface Failure { status?: number; code?: string; error?: string; message?: string }
const isStatus = (error: unknown, ...codes: number[]) => codes.includes((error as Failure)?.status ?? 0);

/** What went wrong in words that are safe to show and to keep. WorkOS's own words go to the server's log only. */
function plain(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const { status, code, message } = error as Failure;
  log("error", "partner refused", { partner: "WorkOS", status, code, said: message?.slice(0, 300) });
  if (status === 429) return new AppError("unavailable", "WorkOS has had too many requests for now. Try again later");
  if (status === 401 || status === 403) return new AppError("unavailable", "WorkOS refused this server's key");
  if (/already.*member/.test(`${code} ${message}`)) return new AppError("conflict", "This person already belongs to the business in WorkOS");
  if (/already.*invited/.test(`${code} ${message}`)) return new AppError("conflict", "WorkOS already has an open invitation for this address");
  if (status === 400 || status === 422) return new AppError("invalid", "WorkOS did not accept this invitation. Check the email address");
  return new AppError("unavailable", "WorkOS did not answer. Try again in a moment");
}
const asked = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw plain(error);
  }
};

/** The business's organisation, made the first time it is needed. Asking twice finds the same one. */
export const ensureOrganization = (business: { id: string; name: string }, known: string | null, ownerWorkosId: string) =>
  asked(async () => {
    const workos = await client();
    let id = known;
    if (!id) {
      const found = await workos.organizations.getOrganizationByExternalId(business.id).catch((error) => {
        if (isStatus(error, 404)) return null;
        throw error;
      });
      id = (found ?? (await workos.organizations.createOrganization({ name: business.name, externalId: business.id }))).id;
    }
    const { data } = await workos.userManagement.listOrganizationMemberships({ organizationId: id, userId: ownerWorkosId });
    if (!data.length) await workos.userManagement.createOrganizationMembership({ organizationId: id, userId: ownerWorkosId });
    return id;
  });

/** Resolves only when WorkOS has taken the invitation. WorkOS then sends the email. */
export const sendInvitation = (input: { email: string; organizationId: string; inviterWorkosId: string; days: number }) =>
  asked(async () => {
    const workos = await client();
    const sent = await workos.userManagement.sendInvitation({ email: input.email, organizationId: input.organizationId, inviterUserId: input.inviterWorkosId, expiresInDays: input.days });
    if (sent.state !== "pending") throw new AppError("unavailable", "WorkOS did not keep the invitation open");
    return { id: sent.id, expiresAt: new Date(sent.expiresAt) };
  });

/** Closing one that is already closed is fine. */
export const revokeInvitation = (id: string) =>
  asked(async () => {
    const workos = await client();
    await workos.userManagement.revokeInvitation(id).catch((error) => {
      if (!isStatus(error, 400, 404, 409, 422)) throw error;
    });
  });

/** Makes sure WorkOS agrees that this person took this invitation, and gives the id of their membership there. */
export const settleInvitation = (invitationId: string, organizationId: string, workosUserId: string) =>
  asked(async () => {
    const workos = await client();
    let invitation = await workos.userManagement.getInvitation(invitationId);
    if (invitation.organizationId !== organizationId) throw new AppError("conflict", "This invitation is for another business");
    // Someone who came through the link in the email has already accepted it there.
    if (invitation.state === "pending") invitation = await workos.userManagement.acceptInvitation(invitationId);
    if (invitation.state !== "accepted") throw new AppError("conflict", "This invitation is not open any more. Ask for a new one");
    if (invitation.acceptedUserId && invitation.acceptedUserId !== workosUserId) throw new AppError("forbidden", "Someone else accepted this invitation");
    const { data } = await workos.userManagement.listOrganizationMemberships({ organizationId, userId: workosUserId });
    const active = data.find((membership) => membership.status === "active");
    return (active ?? (await workos.userManagement.createOrganizationMembership({ organizationId, userId: workosUserId }))).id;
  });

export const removeMembership = (id: string) =>
  asked(async () => {
    const workos = await client();
    await workos.userManagement.deleteOrganizationMembership(id).catch((error) => {
      if (!isStatus(error, 404)) throw error;
    });
  });
