/**
 * The identity provider: either WorkOS AuthKit in production, or a development stub.
 *
 * The stub signs every request in as DEV_USER_EMAIL and never runs in production — `inDevMode`
 * fails the build if the two line up, so a forgotten `AUTH_MODE=dev` cannot slip into a deployed
 * image. Routes and server components ask `getIdentity()`; what they get back is identical in
 * shape and in privacy (http-only session cookie, server-only validation).
 *
 * WorkOS stays untouched during tests: the stub is picked by the environment, not imported by
 * name from the places that use it, so Jest/Vitest need no mocks.
 */
// Server-only by convention: only session.ts and server routes import this. Client code does not,
// and the dynamic imports of @workos-inc/authkit-nextjs below keep the WorkOS surface out of any
// bundle that does not reach a WorkOS code path.
import { AppError } from "@/core/errors";

export interface Identity {
  workosUserId: string;
  email: string;
  /** The provider has checked that this person really receives mail at this address. */
  emailVerified?: boolean;
  name?: string;
}

/** Development stub: active only when NODE_ENV !== "production" AND AUTH_MODE === "dev". */
export function inDevMode(): boolean {
  const mode = process.env.AUTH_MODE?.toLowerCase();
  const prod = process.env.NODE_ENV === "production";
  if (mode === "dev" && prod) {
    throw new AppError(
      "server_error",
      "AUTH_MODE=dev is a local-only switch. Remove it before running in production.",
    );
  }
  return mode === "dev" && !prod;
}

export function workosConfigured(): boolean {
  return Boolean(process.env.WORKOS_CLIENT_ID && process.env.WORKOS_API_KEY && process.env.WORKOS_COOKIE_PASSWORD);
}

/** Current identity, or null when nobody is signed in. Never throws for a missing session. */
export async function getIdentity(): Promise<Identity | null> {
  if (inDevMode()) {
    const email = process.env.DEV_USER_EMAIL;
    if (!email) return null;
    return { workosUserId: `dev:${email}`, email, emailVerified: true, name: "Demo Owner" };
  }
  if (!workosConfigured()) return null;
  // Short-circuit for unauthenticated visitors: skip withAuth (which can try to mutate cookies in
  // an RSC and 500 on Next.js 16) when the session cookie isn't even set.
  const { cookies } = await import("next/headers");
  const cookieName = process.env.WORKOS_COOKIE_NAME || "wos-session";
  if (!(await cookies()).get(cookieName)) return null;
  const { withAuth } = await import("@workos-inc/authkit-nextjs");
  let session: Awaited<ReturnType<typeof withAuth>>;
  try {
    session = await withAuth();
  } catch (error) {
    // Treated as signed out, but never silently: a real fault here would otherwise look like a sign-in loop.
    console.error("Could not read the session:", error instanceof Error ? error.message : "unknown error");
    return null;
  }
  if (!session.user) return null;
  const user = session.user;
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || undefined;
  return { workosUserId: user.id, email: user.email, emailVerified: user.emailVerified, name };
}

/** URL to send the browser to for sign-in. Returns null when nothing is configured. */
export async function signInUrl(returnTo?: string, options: { invitationToken?: string } = {}): Promise<string | null> {
  if (inDevMode()) return returnTo ?? "/";
  if (!workosConfigured()) return null;
  const { getSignInUrl } = await import("@workos-inc/authkit-nextjs");
  return getSignInUrl({ returnTo, ...(options.invitationToken && { invitationToken: options.invitationToken }) });
}

/**
 * Clears the session cookie and returns the URL the browser should land on. `returnTo` must be a full address that
 * is listed under Sign-out URIs in WorkOS: given only a path, WorkOS uses its default one instead.
 */
export async function signOut(returnTo: string): Promise<string> {
  if (inDevMode() || !workosConfigured()) return returnTo;
  const { signOut: workosSignOut } = await import("@workos-inc/authkit-nextjs");
  await workosSignOut({ returnTo });
  return returnTo;
}
