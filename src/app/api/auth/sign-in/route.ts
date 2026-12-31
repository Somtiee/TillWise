/**
 * Generates the WorkOS sign-in URL in a route handler (where cookie mutation is allowed) and
 * redirects. The welcome page links here instead of pre-computing the URL in RSC, which would
 * trip Next.js 16's "cookies can only be modified in a Server Action or Route Handler" guard.
 *
 * An `invitation_token` on the query string is passed through to WorkOS, so AuthKit's Initiate
 * login URI can land here and still send the person to the right account once they sign in.
 */
import { NextResponse, type NextRequest } from "next/server";
import { publicUrl } from "@/auth/public-url";
import { signInUrl } from "@/auth/provider";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const incoming = new URL(request.url);
  const invitationToken = incoming.searchParams.get("invitation_token") ?? undefined;
  const returnTo = incoming.searchParams.get("return_to") || "/";
  const url = await signInUrl(returnTo.startsWith("/") ? returnTo : "/", { invitationToken });
  if (!url) {
    return NextResponse.redirect(publicUrl("/welcome?reason=no-provider", request.url), { status: 302 });
  }
  return NextResponse.redirect(publicUrl(url, request.url), { status: 302 });
}
