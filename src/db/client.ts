import { log } from "@/core/log";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Survives Next.js hot reloads, which would otherwise leak a pool per reload. */
const shared = globalThis as unknown as { tillwiseDb?: Promise<Database> };

async function connect(): Promise<Database> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString, max: 10 });
  pool.on("error", (error) => log("error", "idle database connection failed", { error }));

  // Row-level security is silently skipped for superusers and table owners. Refuse to run that way.
  const { rows } = await pool.query<{ unsafe: boolean }>(`
    select r.rolsuper or r.rolbypassrls or exists (
      select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and pg_has_role(c.relowner, 'member')
    ) as unsafe from pg_roles r where r.rolname = current_user`);
  if (rows[0]?.unsafe !== false) {
    await pool.end();
    throw new Error("DATABASE_URL must use the tillwise_app role: this login bypasses tenant isolation");
  }
  return drizzle(pool, { schema });
}

export function getDb(): Promise<Database> {
  shared.tillwiseDb ??= connect().catch((error) => {
    shared.tillwiseDb = undefined;
    throw error;
  });
  return shared.tillwiseDb;
}
