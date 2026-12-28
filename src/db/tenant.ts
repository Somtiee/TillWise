import { sql } from "drizzle-orm";
import { getDb, type Tx } from "./client";

export interface TenantScope {
  businessId: string | null;
  userId: string | null;
}

/**
 * The only way application code reaches the database. Settings are transaction-local, so a pooled
 * connection never carries one tenant's scope into another tenant's request.
 */
export async function withTenant<T>(scope: TenantScope, work: (tx: Tx) => Promise<T>): Promise<T> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.business_id', ${scope.businessId ?? ""}, true), set_config('app.user_id', ${scope.userId ?? ""}, true)`,
    );
    return work(tx);
  });
}
