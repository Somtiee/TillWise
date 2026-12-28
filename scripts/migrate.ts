/**
 * Creates the database and runtime role if they are missing, then applies migrations.
 * Uses MIGRATION_DATABASE_URL (an admin login). The app itself only ever uses DATABASE_URL.
 */
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const RUNTIME_ROLE = "tillwise_app";

export async function setupDatabase(adminUrl: string, runtimeUrl: string) {
  const runtime = new URL(runtimeUrl);
  if (runtime.username !== RUNTIME_ROLE) throw new Error(`DATABASE_URL must log in as ${RUNTIME_ROLE}`);
  const password = decodeURIComponent(runtime.password);
  if (!password) throw new Error("DATABASE_URL must include a password");
  const database = new URL(adminUrl).pathname.slice(1);
  if (runtime.pathname.slice(1) !== database) throw new Error("Both database URLs must name the same database");

  const maintenanceUrl = new URL(adminUrl);
  maintenanceUrl.pathname = "/postgres";
  const maintenance = new pg.Client({ connectionString: maintenanceUrl.toString() });
  await maintenance.connect();
  try {
    const db = await maintenance.query("select 1 from pg_database where datname = $1", [database]);
    if (db.rowCount === 0) await maintenance.query(`create database ${pg.escapeIdentifier(database)}`);
    const role = await maintenance.query("select 1 from pg_roles where rolname = $1", [RUNTIME_ROLE]);
    const verb = role.rowCount === 0 ? "create" : "alter";
    await maintenance.query(`${verb} role ${RUNTIME_ROLE} login password ${pg.escapeLiteral(password)}`);
  } finally {
    await maintenance.end();
  }

  const pool = new pg.Pool({ connectionString: adminUrl, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { MIGRATION_DATABASE_URL, DATABASE_URL } = process.env;
  if (!MIGRATION_DATABASE_URL || !DATABASE_URL) {
    throw new Error("Set MIGRATION_DATABASE_URL and DATABASE_URL (see .env.example)");
  }
  await setupDatabase(MIGRATION_DATABASE_URL, DATABASE_URL);
  console.log("Database is up to date.");
}
