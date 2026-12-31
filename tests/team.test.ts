import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { withTenant } from "@/db/tenant";
import { businessesOf, createBusiness } from "@/modules/business";

/** Stands in for WorkOS. What is tested is what TILLWISE does with its answers, not the service. */
const workos = vi.hoisted(() => ({
  canInvite: vi.fn(() => true),
  ensureOrganization: vi.fn(async (business: { id: string }) => `org_${business.id}`),
  sendInvitation: vi.fn(),
  revokeInvitation: vi.fn(async () => {}),
  settleInvitation: vi.fn(async () => "om_1"),
  removeMembership: vi.fn(async () => {}),
}));
vi.mock("@/integrations/workos", () => workos);
const { acceptInvitation, inviteMember, openInvitations, refuseInvitation } = await import("@/auth/invitations");
const { addMember, everything, execute, newBusiness, query } = await import("./helpers");

async function person(emailVerified = true) {
  const workosUserId = `user_${randomUUID()}`;
  const email = `${workosUserId}@example.test`;
  const userId = await withTenant({ businessId: null, userId: null }, async (tx) => (await tx.execute<{ id: string }>(sql`select app_upsert_user(${workosUserId}, ${email}, null) as id`)).rows[0]!.id);
  return { workosUserId, email, emailVerified, userId };
}
const boss = { workosUserId: "user_boss", email: "boss@example.test", emailVerified: true };
const invite = (owner: Ctx, email: string, role = "staff", permissions = {}) => inviteMember(owner, boss, { email, role, permissions }, randomUUID());

beforeEach(() => {
  vi.clearAllMocks();
  workos.sendInvitation.mockImplementation(async () => ({ id: `inv_${randomUUID()}`, expiresAt: new Date(Date.now() + 7 * 86_400_000) }));
});

describe("a person with two businesses", () => {
  it("is listed once in each, and an invitation to the other one is not refused", async () => {
    const first = await newBusiness("First");
    const second: Ctx = { ...first, business: await createBusiness(first.userId, { name: "Second", category: "retail", country: "NG", currency: "NGN", timezone: "Africa/Lagos" }) };
    for (const ctx of [first, second]) expect((await query(ctx, "team_members")).members).toHaveLength(1);
    const guest = await person();
    await invite(first, guest.email, "manager");
    await acceptInvitation(guest, (await openInvitations(guest))[0]!.id);
    await invite(second, guest.email, "staff");
    expect((await query(second, "team_members")).invitations).toHaveLength(1);
    expect((await query(first, "team_members")).members).toHaveLength(2);
  });
});

describe("inviting someone", () => {
  it("lets them in with the role the owner chose, once they accept", async () => {
    const owner = await newBusiness("Harbour Stores");
    const guest = await person();
    await invite(owner, guest.email.toUpperCase(), "manager", { pay_suppliers: false });
    const [invitation] = await openInvitations(guest);
    expect(invitation).toMatchObject({ businessName: "Harbour Stores", role: "manager" });
    await acceptInvitation(guest, invitation!.id);
    const [joined] = await businessesOf(guest.userId);
    expect(joined).toMatchObject({ role: "manager", permissions: { pay_suppliers: false }, business: { id: owner.business.id } });
    expect(await openInvitations(guest)).toEqual([]);
    await expect(acceptInvitation(guest, invitation!.id)).rejects.toThrow("not open");
    expect((await query(owner, "team_members")).members).toHaveLength(2);
  });

  it("does not say it was sent when WorkOS refused it", async () => {
    const owner = await newBusiness();
    const guest = await person();
    workos.sendInvitation.mockRejectedValueOnce(new AppError("unavailable", "WorkOS did not answer. Try again in a moment"));
    await expect(invite(owner, guest.email)).rejects.toThrow("did not answer");
    expect((await query(owner, "team_members")).invitations).toMatchObject([{ status: "failed", error: "WorkOS did not answer. Try again in a moment" }]);
    expect(await openInvitations(guest)).toEqual([]);
  });

  it("is only for a verified address, and only for the person it was sent to", async () => {
    const owner = await newBusiness();
    const guest = await person();
    await invite(owner, guest.email);
    const [invitation] = await openInvitations(guest);
    expect(await openInvitations({ ...guest, emailVerified: false })).toEqual([]);
    await expect(acceptInvitation(await person(), invitation!.id)).rejects.toThrow("another address");
  });

  it("lets nobody in when WorkOS does not agree that they accepted", async () => {
    const owner = await newBusiness();
    const guest = await person();
    await invite(owner, guest.email);
    workos.settleInvitation.mockRejectedValueOnce(new AppError("forbidden", "Someone else accepted this invitation"));
    await expect(acceptInvitation(guest, (await openInvitations(guest))[0]!.id)).rejects.toThrow("Someone else");
    expect(await businessesOf(guest.userId)).toEqual([]);
  });

  it("replaces an earlier invitation, and ends a declined or cancelled one", async () => {
    const owner = await newBusiness();
    const guest = await person();
    await invite(owner, guest.email, "manager");
    await invite(owner, guest.email, "staff");
    expect(workos.revokeInvitation).toHaveBeenCalledTimes(1);
    const open = await openInvitations(guest);
    expect(open.map(({ role }) => role)).toEqual(["staff"]);
    await refuseInvitation(guest, open[0]!.id);
    expect(await openInvitations(guest)).toEqual([]);
    const again = await invite(owner, guest.email);
    await execute(owner, "cancel_invitation", { invitationId: again.invitationId });
    expect(await openInvitations(guest)).toEqual([]);
  });

  it("is refused for managers, staff, and anyone asking for the owner's place", async () => {
    const owner = await newBusiness();
    for (const role of ["manager", "staff"] as const) await expect(invite(await addMember(owner, role), "x@example.test")).rejects.toThrow("owner");
    await expect(invite(owner, "x@example.test", "owner")).rejects.toThrow();
    expect(workos.sendInvitation).not.toHaveBeenCalled();
  });
});

describe("removing someone", () => {
  it("ends their access at once, keeps what they recorded, and ends their WorkOS membership", async () => {
    const owner = await newBusiness();
    const guest = await person();
    await invite(owner, guest.email);
    await acceptInvitation(guest, (await openInvitations(guest))[0]!.id);
    const [joined] = await businessesOf(guest.userId);
    await execute({ ...joined!, userId: guest.userId, via: "user" }, "record_expense", { category: "transport", description: "Bus", amount: "500", method: "cash" });
    await execute(owner, "remove_member", { userId: guest.userId });
    expect(await businessesOf(guest.userId)).toEqual([]);
    const seen = await withTenant({ businessId: null, userId: guest.userId }, async (tx) => (await tx.execute(sql`select id from businesses`)).rows);
    expect(seen).toEqual([]);
    expect(await query(owner, "list_expenses", everything)).toHaveLength(1);
    expect((await query(owner, "team_members")).former).toHaveLength(1);
    await vi.waitFor(() => expect(workos.removeMembership).toHaveBeenCalledWith("om_1"));
  });

  it("never touches the owner", async () => {
    const owner = await newBusiness();
    await expect(execute(owner, "remove_member", { userId: owner.userId })).rejects.toThrow("owner's place");
    await expect(execute(owner, "change_member", { userId: owner.userId, role: "staff" })).rejects.toThrow("owner's place");
  });
});
