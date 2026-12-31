import { describe, expect, it, vi } from "vitest";
import { log, requestId, withRequest } from "@/core/log";
import { settingProblems } from "@/core/startup";

const live = {
  NODE_ENV: "production", DATABASE_URL: "postgres://tillwise_app:x@localhost/tillwise", APP_URL: "https://shop.example", STORAGE_PROVIDER: "box",
  WORKOS_CLIENT_ID: "c", WORKOS_API_KEY: "k", WORKOS_COOKIE_PASSWORD: "x".repeat(32), NEXT_PUBLIC_WORKOS_REDIRECT_URI: "https://shop.example/callback",
};

describe("settings at start", () => {
  it("are fine when complete, with the database on the same machine", () => expect(settingProblems(live)).toEqual([]));
  it("name what is missing or still set for a laptop, and never show a value", () => {
    const problems = settingProblems({ ...live, APP_URL: "http://localhost:3000", WORKOS_API_KEY: undefined, WORKOS_COOKIE_PASSWORD: "short-secret", STORAGE_PROVIDER: "local" });
    expect(problems).toHaveLength(4);
    expect(problems.join()).not.toContain("short-secret");
  });
  it("are not checked while developing", () => expect(settingProblems({ NODE_ENV: "development" })).toEqual([]));
});

describe("the log", () => {
  const lines = (work: () => void) => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    work();
    const written = spy.mock.calls.map(([line]) => JSON.parse(line as string));
    spy.mockRestore();
    return written;
  };
  it("keeps a query's values out", () => {
    const [line] = lines(() => log("error", "x", { error: new Error("Failed query: insert into sales values ($1)\nparams: Bright Canteen,500000", { cause: new Error("duplicate key") }) }));
    expect(JSON.stringify(line)).not.toMatch(/Bright Canteen|500000/);
    expect(line.error).toMatchObject({ message: "Failed query: insert into sales values ($1)", cause: "duplicate key" });
  });
  it("carries the request's id through everything that happens in it", async () => {
    expect(await withRequest("abc", async () => { await Promise.resolve(); return requestId(); })).toBe("abc");
    expect(requestId()).toBeUndefined();
  });
});
