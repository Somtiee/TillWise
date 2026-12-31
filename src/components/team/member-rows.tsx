"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { command, post } from "@/client/api";
import { ABILITIES, ABILITY_KEYS, type Ability, mayHold } from "@/core/permissions";
import type { Role } from "@/core/context";
import { OpenEntry } from "@/components/entry/open-entry";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { Chip } from "@/components/ui/states";

interface Member {
  id: string;
  name: string;
  email?: string;
  role: Role;
  isMe: boolean;
  permissions?: Partial<Record<Ability, boolean>>;
  abilities?: string[];
  lastActiveAt?: string | Date | null;
}

export function MemberRow({ member, isOwner }: { member: Member; isOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const canEdit = isOwner && !member.isMe && member.role !== "owner";
  return (
    <div className="px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{member.name}{member.isMe && <span className="ml-2 text-sm text-muted">(you)</span>}</span>
          <span className="block text-sm text-muted">{member.email ? `${member.email} · ` : ""}{member.role}{member.lastActiveAt && ` · Last active ${new Date(member.lastActiveAt).toLocaleDateString()}`}</span>
        </span>
        <Chip tone={member.role === "owner" ? "ok" : undefined}>{member.role}</Chip>
        {canEdit && <Button size="sm" variant="ghost" onClick={() => setOpen((current) => !current)}>{open ? "Close" : "Edit"}</Button>}
        {canEdit && <OpenEntry size="sm" variant="ghost" entry={{ kind: "confirm", command: "remove_member", input: { userId: member.id }, title: `Remove ${member.name}?`, note: "They lose access to this business right away. What they recorded stays, so the history still names them.", label: "Remove", danger: true }}>Remove</OpenEntry>}
      </div>
      {open && canEdit && <EditPanel member={member} onClose={() => setOpen(false)} />}
    </div>
  );
}

function EditPanel({ member, onClose }: { member: Member; onClose: () => void }) {
  const router = useRouter();
  const [role, setRole] = useState<Exclude<Role, "owner">>(member.role === "owner" ? "manager" : member.role);
  const [permissions, setPermissions] = useState<Partial<Record<Ability, boolean>>>(member.permissions ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true); setError(null);
    try {
      await command("change_member", { userId: member.id, role, permissions }, crypto.randomUUID());
      toast.success("Member updated");
      router.refresh();
      onClose();
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <div className="mt-3 space-y-3 rounded-control border border-line bg-sunken p-3">
      <SelectField label="Role" value={role} onChange={(event) => { setRole(event.target.value as typeof role); setPermissions({}); }}>
        <option value="staff">Staff</option>
        <option value="manager">Manager</option>
      </SelectField>
      <ul className="space-y-1">
        {ABILITY_KEYS.filter((ability) => mayHold(role, ability)).map((ability) => {
          const checked = permissions[ability] ?? ABILITIES[ability].usual;
          return (
            <li key={ability}>
              <label className="flex min-h-11 cursor-pointer items-start gap-3">
                <input type="checkbox" checked={checked} onChange={(event) => setPermissions((current) => ({ ...current, [ability]: event.target.checked }))} className="mt-1 size-5 shrink-0 accent-brand" />
                <span className="min-w-0"><span className="block text-sm font-semibold">{ABILITIES[ability].label}</span><span className="block text-xs text-muted">{ABILITIES[ability].note}</span></span>
              </label>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex gap-2"><Button size="sm" variant="primary" busy={busy} onClick={save}>Save</Button><Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button></div>
    </div>
  );
}

export function InvitationActions({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function cancel() {
    setBusy(true);
    try { await command("cancel_invitation", { invitationId: id }, crypto.randomUUID()); toast("Invitation cancelled"); router.refresh(); }
    catch (failure) { toast.error((failure as Error).message); }
    finally { setBusy(false); }
  }
  async function resend() {
    setBusy(true);
    try { await post("/api/team/invitations/resend", { invitationId: id }); toast.success("Invitation sent again"); router.refresh(); }
    catch (failure) { toast.error((failure as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="ghost" busy={busy} onClick={resend}>Resend</Button>
      <Button size="sm" variant="ghost" busy={busy} onClick={cancel}>Cancel</Button>
    </div>
  );
}
