import { Icon } from "@/components/icons";

const MESSAGES: Record<string, string> = {
  "no-provider": "Sign-in is not connected on this server yet.",
  "sign-in-failed": "That sign-in did not finish. Please try again.",
};

/** What a visitor needs to know when sign-in bounced them back, or when this server cannot offer it. */
export function SignInNotice({ ready, reason }: { ready: boolean; reason: string | null }) {
  const message = ready ? MESSAGES[reason ?? ""] : MESSAGES["no-provider"];
  if (!message) return null;
  return (
    <div role="alert" className="rise mt-4 flex gap-2.5 rounded-control bg-warn-soft px-4 py-3 text-warn">
      <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
      <p>
        <span className="font-semibold">{message}</span>
        {!ready && <> Running this copy yourself? <code className="font-mono text-sm">docs/AUTH.md</code> has the setup steps.</>}
      </p>
    </div>
  );
}
