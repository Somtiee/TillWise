/**
 * Routes that need a signed-in user are enforced here first, then again inside the server
 * components / API routes that touch data. The middleware is a cheap gate that keeps WorkOS's
 * session cookie fresh; the real check is `requireIdentity()`, which reads the sealed cookie on
 * the server and is the only place a user id ever enters the application.
 *
 * In development with AUTH_MODE=dev, WorkOS is not installed. We let the request through — the
 * dev provider signs every request in as DEV_USER_EMAIL and routes pick that up directly.
 */
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

const PUBLIC = [
  /^\/welcome$/,
  /^\/sign-in$/,
  /^\/callback$/,
  /^\/api\/auth\//,
  /^\/api\/health$/,
  /^\/_next\//,
  /^\/favicon\.ico$/,
  /^\/opengraph-image\.png$/,
  /^\/icon\./,
  /^\/apple-icon\./,
  /^\/manifest\.webmanifest$/,
  /^\/brand\//,
];

export const config = { matcher: ["/((?!_next/|.*\\.).*)"] };

async function workosMiddleware(request: NextRequest) {
  // authkitProxy imported dynamically so pure-dev images do not need @workos-inc/authkit-nextjs at
  // runtime. The module does run under `pnpm build`; it is only skipped when WorkOS is unset.
  const { authkitProxy } = await import("@workos-inc/authkit-nextjs");
  const unauthenticatedPaths = PUBLIC.map((p) => p.source).map((s) => s.replace(/^\^|\$$/g, ""));
  const proxy = authkitProxy({
    middlewareAuth: {
      enabled: true,
      unauthenticatedPaths: [...unauthenticatedPaths, "/welcome", "/sign-in", "/callback"],
    },
  });
  return proxy(request, undefined as never);
}

export default async function middleware(request: NextRequest) {
  const mode = process.env.AUTH_MODE?.toLowerCase();
  const prod = process.env.NODE_ENV === "production";
  const devMode = mode === "dev" && !prod;
  const hasWorkos = Boolean(process.env.WORKOS_CLIENT_ID && process.env.WORKOS_API_KEY && process.env.WORKOS_COOKIE_PASSWORD);
  if (devMode || !hasWorkos) return NextResponse.next();
  return workosMiddleware(request);
}
