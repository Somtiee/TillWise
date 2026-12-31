import { sql } from "drizzle-orm";
import { log } from "@/core/log";
import { getDb } from "@/db/client";
import { workosConfigured } from "@/auth/provider";
import { storageStatus } from "@/storage";

export const dynamic = "force-dynamic";

/** For anyone to ask, so it says whether each part answers and nothing about who uses it or how it is set up. */
export async function GET() {
  let database = false;
  try {
    await (await getDb()).execute(sql`select 1`);
    database = true;
  } catch (error) {
    log("error", "health check failed", { error });
  }
  const checks = { database, files: storageStatus().ready, signIn: workosConfigured() || process.env.NODE_ENV !== "production" };
  const ok = Object.values(checks).every(Boolean);
  return Response.json({ ok, checks, version: process.env.BUILD_COMMIT || null, upForSeconds: Math.round(process.uptime()) }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
