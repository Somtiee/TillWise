/**
 * The OAuth callback target. WorkOS seals the session into an http-only cookie here, then sends
 * the browser on to the path we set via `handleAuth` (overview by default, or wherever
 * `returnTo` was before sign-in). WorkOS already verifies the state parameter against the cookie
 * it set at the start of the flow, so CSRF is handled by the SDK; we do not get to skip it.
 *
 * `onSuccess` runs after the cookie is set, so an identity row for a brand-new Google user is
 * created on their first visit instead of later, on the next server request.
 */
import { NextResponse, type NextRequest } from "next/server";
import { publicUrl } from "@/auth/public-url";
import { upsertUser } from "@/auth/session";
import { workosConfigured } from "@/auth/provider";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!workosConfigured()) {
    return NextResponse.redirect(publicUrl("/welcome?reason=no-provider", request.url));
  }
  const { handleAuth } = await import("@workos-inc/authkit-nextjs");
  const handler = handleAuth({
    returnPathname: "/",
    // Without this the library sends the browser to the address the server sees, which is localhost.
    baseURL: publicUrl("/", request.url),
    onSuccess: async ({ user }) => {
      const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || undefined;
      await upsertUser({ workosUserId: user.id, email: user.email, name });
    },
    // A cancelled, expired or replayed sign-in goes back to the welcome page with a reason, not to an error page.
    onError: ({ error }) => {
      console.error("Sign-in callback failed:", error instanceof Error ? error.message : "unknown error");
      return NextResponse.redirect(publicUrl("/welcome?reason=sign-in-failed", request.url));
    },
  });
  return handler(request);
}
