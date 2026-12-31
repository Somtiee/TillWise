"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { post } from "@/client/api";
import { Button } from "@/components/ui/button";

interface Invitation { id: string; businessName: string; role: string; invitedBy: string; expiresAt: string | Date }

export function Invitations({ invitations }: { invitations: Invitation[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function decide(id: string, decision: "accept" | "decline") {
    setBusy(id);
    try {
      const result = await post<{ status: string; name?: string }>("/api/invitations", { invitationId: id, decision });
      if (result.status === "accepted") { toast.success(`Joined ${result.name}`); router.push("/"); router.refresh(); }
      else { toast("Invitation declined"); router.refresh(); }
    } catch (failure) { toast.error((failure as Error).message); }
    finally { setBusy(null); }
  }
  if (!invitations.length) return null;
  return (
    <section className="mb-6 rounded-card border border-line bg-surface p-5 shadow-card">
      <h2 className="display text-xl">You have been invited</h2>
      <p className="mt-1 text-sm text-muted">Join to work in this business too. It stays separate from any business of your own.</p>
      <ul className="mt-4 divide-y divide-line">
        {invitations.map((invitation) => (
          <li key={invitation.id} className="flex flex-wrap items-center gap-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{invitation.businessName}</span>
              <span className="block text-sm text-muted">Invited by {invitation.invitedBy} as {invitation.role}. Expires {new Date(invitation.expiresAt).toLocaleDateString()}.</span>
            </span>
            <Button size="sm" variant="primary" busy={busy === invitation.id} onClick={() => decide(invitation.id, "accept")}>Accept</Button>
            <Button size="sm" variant="ghost" busy={busy === invitation.id} onClick={() => decide(invitation.id, "decline")}>Decline</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
