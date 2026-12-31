/** What the server checks about itself before it takes a request, and what it says when it is told to stop. */
import { getDb } from "@/db/client";
import { log } from "./log";

/** Settings that work on a laptop and fail quietly on a server. Names only: a value could be a secret. */
export function settingProblems(env: Record<string, string | undefined>): string[] {
  if (env.NODE_ENV !== "production") return [];
  const problems: string[] = [];
  for (const name of ["DATABASE_URL", "APP_URL", "STORAGE_PROVIDER", "WORKOS_CLIENT_ID", "WORKOS_API_KEY", "WORKOS_COOKIE_PASSWORD", "NEXT_PUBLIC_WORKOS_REDIRECT_URI"]) if (!env[name]) problems.push(`${name} is not set`);
  // The database may be on this machine. Addresses that a visitor's browser is sent to may not.
  for (const name of ["APP_URL", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_WORKOS_REDIRECT_URI"]) if (/localhost|127\.0\.0\.1/.test(env[name] ?? "")) problems.push(`${name} points at localhost`);
  if (env.WORKOS_COOKIE_PASSWORD && env.WORKOS_COOKIE_PASSWORD.length < 32) problems.push("WORKOS_COOKIE_PASSWORD is shorter than 32 characters");
  if (env.STORAGE_PROVIDER === "local" && !env.STORAGE_DIR) problems.push("STORAGE_DIR is not set, so files would go inside the app folder");
  return problems;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** After a cold start the database can come up a little later than the app. */
async function databaseReady(): Promise<boolean> {
  for (let tries = 1; tries <= 10; tries += 1) {
    try {
      await getDb();
      return true;
    } catch (error) {
      log("warn", "database not ready", { tries, error });
      await wait(tries * 500);
    }
  }
  return false;
}

export async function startup(): Promise<void> {
  const problems = settingProblems(process.env);
  for (const problem of problems) log("error", "setting", { problem });
  // The server starts either way, so that /api/health can say what is wrong. It connects again by itself later.
  const database = process.env.DATABASE_URL ? await databaseReady() : false;
  log(problems.length || !database ? "error" : "info", "started", { version: process.env.BUILD_COMMIT, node: process.version, database, problems: problems.length, storage: process.env.STORAGE_PROVIDER, copilot: process.env.COPILOT_PROVIDER ?? "test mode" });
  // Next finishes the open requests and the work they left running, and then ends the process.
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => log("info", "stopping", { signal, upForSeconds: Math.round(process.uptime()) }));
}
