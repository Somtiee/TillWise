"use client";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { post } from "@/client/api";
import { ABILITIES, ABILITY_KEYS, type Ability, mayHold } from "@/core/permissions";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import type { Role } from "@/core/context";

const ROLES: readonly { value: Exclude<Role, "owner">; label: string; description: string }[] = [
  { value: "manager", label: "Manager", description: "Full access to day-to-day operations, finances and suppliers." },
  { value: "staff", label: "Staff", description: "Record sales and expenses. Sees no finances unless you give it to them." },
];

export function Invite({ disabled = false }: { disabled?: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<Role, "owner">>("staff");
  const [permissions, setPermissions] = useState<Partial<Record<Ability, boolean>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true); setError(null);
    try {
      const result = await post<{ email: string }>("/api/team/invitations", { email: email.trim(), role, permissions });
      toast.success("Invitation sent", { description: `WorkOS will email ${result.email}` });
      setEmail(""); setPermissions({}); router.refresh();
    } catch (failure) {
      setError((failure as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <TextField label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required disabled={disabled} autoComplete="off" placeholder="name@example.com" />
      <SelectField label="Role" value={role} onChange={(event) => { setRole(event.target.value as typeof role); setPermissions({}); }} hint={ROLES.find((option) => option.value === role)?.description} disabled={disabled}>
        {ROLES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </SelectField>
      <details className="rounded-control border border-line">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-semibold text-muted">What they may do <span className="text-xs">(optional)</span></summary>
        <ul className="space-y-1 border-t border-line p-3">
          {ABILITY_KEYS.filter((ability) => mayHold(role, ability)).map((ability) => {
            const checked = permissions[ability] ?? ABILITIES[ability].usual;
            return (
              <li key={ability}>
                <label className="flex min-h-11 cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={checked} onChange={(event) => setPermissions((current) => ({ ...current, [ability]: event.target.checked }))} className="mt-1 size-5 shrink-0 accent-brand" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{ABILITIES[ability].label}</span>
                    <span className="block text-xs text-muted">{ABILITIES[ability].note}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </details>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button variant="primary" busy={busy} disabled={disabled || !email.trim()}>Send invitation</Button>
    </form>
  );
}
