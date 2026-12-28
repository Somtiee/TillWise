import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

beforeAll(() => {
  vi.stubEnv("AUTH_MODE", "workos");
  vi.stubEnv("WORKOS_CLIENT_ID", "client_test");
  vi.stubEnv("WORKOS_API_KEY", "placeholder");
  vi.stubEnv("WORKOS_COOKIE_PASSWORD", "placeholder-placeholder-placeholder-1234");
  vi.stubEnv("NEXT_PUBLIC_WORKOS_REDIRECT_URI", "http://localhost:3000/callback");
});
afterAll(() => {
  vi.unstubAllEnvs();
});

async function visit(path: string) {
  const { default: middleware } = await import("../middleware");
  const response = await middleware(new NextRequest(`http://localhost:3000${path}`));
  return response!.headers.get("location");
}

it.each(["/", "/welcome", "/callback", "/api/health", "/api/auth/sign-in", "/api/auth/signout"])("lets a signed-out visitor reach %s", async (path) => {
  expect(await visit(path)).toBeNull();
});

it.each(["/transactions", "/settings", "/onboarding", "/api/commands/record_sale", "/api/queries/list_sales", "/api/copilot", "/welcome/extra", "/api/healthy"])("sends a signed-out visitor from %s to sign in", async (path) => {
  expect(await visit(path)).toMatch(/^https:\/\/api\.workos\.com\/user_management\/authorize/);
});
