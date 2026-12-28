import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// The server sees its own address on every request; the visitor is on the public one.
const INTERNAL = "http://localhost:3000";
const PUBLIC = "https://shop.example";

const handleAuth = vi.fn();
const signOut = vi.fn();
vi.mock("@workos-inc/authkit-nextjs", () => ({ handleAuth, signOut }));

beforeEach(() => {
  vi.stubEnv("AUTH_MODE", "workos");
  vi.stubEnv("APP_URL", PUBLIC);
  vi.stubEnv("WORKOS_CLIENT_ID", "client_test");
  vi.stubEnv("WORKOS_API_KEY", "placeholder");
  vi.stubEnv("WORKOS_COOKIE_PASSWORD", "placeholder-placeholder-placeholder-1234");
  handleAuth.mockReset().mockReturnValue(() => new Response());
  signOut.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it("finishes sign-in on the public address", async () => {
  const { GET } = await import("../src/app/callback/route");
  await GET(new NextRequest(`${INTERNAL}/callback?code=c&state=s`));
  const options = handleAuth.mock.calls[0]![0];
  expect(options.baseURL).toBe(`${PUBLIC}/`);
  const failed: Response = options.onError({ error: new Error("cancelled") });
  expect(failed.headers.get("location")).toBe(`${PUBLIC}/welcome?reason=sign-in-failed`);
});

it("asks WorkOS to return to the public welcome page after sign-out", async () => {
  const { POST } = await import("../src/app/api/auth/signout/route");
  const response = await POST(new NextRequest(`${INTERNAL}/api/auth/signout`, { method: "POST" }));
  expect(signOut).toHaveBeenCalledWith({ returnTo: `${PUBLIC}/welcome` });
  expect(response.headers.get("location")).toBe(`${PUBLIC}/welcome`);
});

it("keeps every redirect on the public address when no provider is set up", async () => {
  vi.stubEnv("WORKOS_API_KEY", "");
  const signIn = await import("../src/app/api/auth/sign-in/route");
  const callback = await import("../src/app/callback/route");
  for (const response of [
    await signIn.GET(new NextRequest(`${INTERNAL}/api/auth/sign-in`)),
    await callback.GET(new NextRequest(`${INTERNAL}/callback`)),
  ]) {
    expect(response.headers.get("location")).toBe(`${PUBLIC}/welcome?reason=no-provider`);
  }
});
