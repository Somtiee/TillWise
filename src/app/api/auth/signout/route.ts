/**
 * Signs the user out. POST only, so a cross-site GET cannot log anyone out, and the session
 * cookie is cleared by WorkOS before the browser is redirected home.
 */
import { NextResponse, type NextRequest } from "next/server";
import { signOut } from "@/auth/provider";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const url = await signOut("/welcome");
  return NextResponse.redirect(new URL(url, request.url), { status: 303 });
}
