import Link from "next/link";
import { Icon } from "@/components/icons";

interface Props {
  /** Whether any provider is set up. False means we show setup instructions instead of a button. */
  ready: boolean;
  devMode: boolean;
  /** An error hint from the URL, if the user got bounced back. */
  reason: string | null;
}

const MESSAGES: Record<string, string> = {
  "no-provider": "Sign-in is not connected yet. Follow the setup steps below.",
  "sign-in-failed": "That sign-in attempt did not finish. Please try again.",
};

/**
 * Right-hand panel of the welcome screen. A single sign-in route — the WorkOS hosted page,
 * configured for Google in the dashboard, so the Continue-with-Google button is what visitors see.
 *
 * `devMode` replaces the WorkOS redirect with an in-app bypass that signs every visitor in as the
 * DEV_USER_EMAIL account. That path is removed from production builds by the env check in
 * provider.ts.
 */
export function SignInPanel({ ready, devMode, reason }: Props) {
  // Devmode skips the WorkOS redirect and bounces straight into the app so local UI testing does
  // not need any OAuth round-trip. In production the Link hits the route handler which generates
  // the WorkOS URL (safe cookie mutation there) and redirects.
  const href = ready ? (devMode ? "/" : "/api/auth/sign-in") : "/welcome?reason=no-provider";
  return (
    <section className="flex flex-col justify-center gap-6 px-6 py-10 sm:px-12">
      <header className="flex flex-col gap-2">
        <h2 className="display text-2xl">Sign in</h2>
        <p className="text-muted">One account, every business you run. We never ask for your Gmail messages.</p>
      </header>
      {reason && MESSAGES[reason] && (
        <p role="alert" className="rounded-control border border-warn-soft bg-warn-soft px-4 py-3 text-warn">
          {MESSAGES[reason]}
        </p>
      )}
      {ready ? (
        <Link
          href={href}
          className="rise flex h-12 items-center justify-center gap-3 rounded-control border border-line bg-raised px-5 font-semibold shadow-card hover:bg-sunken focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
          data-testid="continue-with-google"
        >
          <GoogleGlyph />
          <span>Continue with Google</span>
        </Link>
      ) : (
        <SetupSteps />
      )}
      {devMode && (
        <p className="rounded-control border border-line bg-sunken px-4 py-3 text-sm text-muted">
          Development mode: you are signed in as <code className="font-mono">DEV_USER_EMAIL</code> automatically. Remove{" "}
          <code className="font-mono">AUTH_MODE=dev</code> before deploying.
        </p>
      )}
      <ul className="mt-2 grid gap-1 text-sm text-muted">
        <Tick>Nothing from Gmail or any other Google service. Only your name and email.</Tick>
        <Tick>Your data stays inside your own business workspace.</Tick>
        <Tick>Sign out, change device or lose your phone and your records are unchanged.</Tick>
      </ul>
    </section>
  );
}

function Tick({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <Icon name="check" className="mt-0.5 size-4 shrink-0 text-brand" />
      <span>{children}</span>
    </li>
  );
}

function SetupSteps() {
  return (
    <div className="rounded-control border border-line bg-sunken px-5 py-4 text-sm">
      <p className="mb-2 font-semibold text-ink">Sign-in is not connected yet.</p>
      <ol className="ml-5 list-decimal space-y-1 text-muted">
        <li>
          Create a free WorkOS account and copy the <code className="font-mono">Client ID</code> and{" "}
          <code className="font-mono">API Key</code> into <code className="font-mono">.env</code>.
        </li>
        <li>Enable Google OAuth in WorkOS → Authentication, with your Google Cloud OAuth client.</li>
        <li>
          Add <code className="font-mono">{"http://localhost:3000/callback"}</code> as a redirect URI.
        </li>
        <li>
          See <code className="font-mono">docs/AUTH.md</code> for the full checklist.
        </li>
      </ol>
    </div>
  );
}

function GoogleGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-5">
      <path
        fill="#4285F4"
        d="M43.6 20.5H42V20.3H24v7.4h11.1c-1.5 4.3-5.6 7.4-11.1 7.4a12.1 12.1 0 1 1 0-24.2c3.1 0 5.9 1.2 8 3l5.2-5.2A20 20 0 1 0 24 44c10.4 0 20-8 20-20 0-1.3-.1-2.5-.4-3.5Z"
      />
      <path
        fill="#34A853"
        d="M6.3 14.1l6.1 4.5A12.1 12.1 0 0 1 24 11c3.1 0 5.9 1.2 8 3l5.2-5.2A20 20 0 0 0 6.3 14.1Z"
      />
      <path
        fill="#FBBC04"
        d="M24 44c5.3 0 10.1-2 13.8-5.3l-6.4-5.4A12 12 0 0 1 12.9 29l-6.1 4.7A20 20 0 0 0 24 44Z"
      />
      <path
        fill="#EA4335"
        d="M43.6 20.5H42V20.3H24v7.4h11.1a12.1 12.1 0 0 1-3.7 5.6l6.4 5.4A20 20 0 0 0 44 24c0-1.3-.1-2.5-.4-3.5Z"
      />
    </svg>
  );
}
