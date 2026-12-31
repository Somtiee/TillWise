import type { Metadata } from "next";
import Link from "next/link";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Back } from "@/components/ui/facts";
import { Chip, Empty } from "@/components/ui/states";
import { Invite } from "@/components/team/invite-form";
import { InvitationActions, MemberRow } from "@/components/team/member-rows";
import { ActivityList } from "@/components/team/activity";
import { canInvite } from "@/integrations/workos";
import { runQuery } from "@/core/operations";
import { teamActivity, teamMembers } from "@/modules/team";
import type { Role } from "@/core/context";
import { pageCtx } from "@/app/page-context";

export const metadata: Metadata = { title: "Team" };

interface Members {
  members: { id: string; name: string; role: Role; isMe: boolean; email?: string; permissions?: Record<string, boolean>; abilities?: string[]; joinedAt: string | Date; lastActiveAt?: string | Date | null }[];
  former: { id: string; name: string; role: Role; isMe: boolean; email?: string; joinedAt: string | Date; removedAt: string | Date }[];
  invitations: { id: string; email: string; role: Role; permissions: Record<string, boolean>; status: string; error: string | null; expiresAt: string | Date; createdAt: string | Date }[];
}
interface Activity { more: boolean; rows: { id: string; at: string | Date; what: string; about: string | null; by: string; approvedBy: string | null; copilot: boolean }[] }

export default async function TeamPage() {
  const ctx = await pageCtx();
  const isOwner = ctx.role === "owner";
  const [team, activity] = await Promise.all([
    runQuery(ctx, teamMembers, {}) as Promise<Members>,
    isOwner ? (runQuery(ctx, teamActivity, { limit: 20 }) as Promise<Activity>) : null,
  ]);
  const workosReady = canInvite();
  return (
    <Page>
      <Back href="/settings">Settings</Back>
      <PageHeader title="Team" note="Who works in this business, and what each may do." />
      {!workosReady && isOwner && (
        <div className="mb-4 rounded-card border border-line bg-sunken px-4 py-3 text-sm text-pretty text-muted">
          Inviting someone needs WorkOS. It is not set up on this server, so invitations can&rsquo;t be sent yet.
        </div>
      )}
      <div className="grid gap-4 @4xl:grid-cols-3">
        <div className="space-y-4 @4xl:col-span-2">
          <Card title="Members" flush order={1}>
            <ul className="divide-y divide-line">
              {team.members.map((member) => (<li key={member.id}><MemberRow member={member} isOwner={isOwner} /></li>))}
            </ul>
          </Card>
          {team.invitations.length > 0 && (
            <Card title="Invitations" flush order={2}>
              <ul className="divide-y divide-line">
                {team.invitations.map((invitation) => (
                  <li key={invitation.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-all">{invitation.email}</span>
                      <span className="block text-sm text-muted">Invited as {invitation.role} · {new Date(invitation.createdAt).toLocaleDateString()}{invitation.error && ` · ${invitation.error}`}</span>
                    </span>
                    <Chip tone={invitation.status === "sent" ? "ok" : invitation.status === "failed" || invitation.status === "declined" ? "danger" : "warn"}>{invitation.status}</Chip>
                    {isOwner && <InvitationActions id={invitation.id} />}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {team.former.length > 0 && isOwner && (
            <Card title="No longer in the team" flush order={3}>
              <ul className="divide-y divide-line">
                {team.former.map((member) => (
                  <li key={member.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{member.name}</span>
                      <span className="block text-sm text-muted">{member.email ?? ""} · Left {new Date(member.removedAt).toLocaleDateString()}</span>
                    </span>
                    <Chip>Removed</Chip>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          {isOwner ? <Card title="Invite someone" order={4}><Invite disabled={!workosReady} /></Card> : <Card title="Invitations" order={4}><p className="text-sm text-muted">Only the owner invites people to the team.</p></Card>}
          {activity && (
            <Card title="Team activity" flush order={5} action={<Link href="/approvals" className="text-sm font-semibold text-brand hover:underline">Approvals</Link>}>
              {activity.rows.length === 0 ? <div className="p-4"><Empty icon="clock" title="Nothing yet" /></div> : <ActivityList rows={activity.rows} />}
            </Card>
          )}
        </div>
      </div>
    </Page>
  );
}
