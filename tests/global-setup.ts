import pg from "pg";
import type { TestProject } from "vitest/node";
import { setupDatabase } from "../scripts/migrate";

/** Rebuilds the test database from the real migrations on every run. */
export default async function setup(project: TestProject) {
  const { DATABASE_URL, TEST_ADMIN_DATABASE_URL } = project.config.env as Record<string, string>;
  const name = new URL(TEST_ADMIN_DATABASE_URL!).pathname.slice(1);
  if (!name.endsWith("_test")) throw new Error(`Refusing to drop "${name}": the test database name must end in _test`);
  const maintenance = new URL(TEST_ADMIN_DATABASE_URL!);
  maintenance.pathname = "/postgres";
  const client = new pg.Client({ connectionString: maintenance.toString() });
  await client.connect();
  await client.query(`drop database if exists ${pg.escapeIdentifier(name)} with (force)`);
  await client.end();
  await setupDatabase(TEST_ADMIN_DATABASE_URL!, DATABASE_URL!);
}
