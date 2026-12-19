import { sql } from "drizzle-orm";
import { db } from "./index.js";

type DbTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

/**
 * Executes database operations inside a transaction with
 * the authenticated user's ID set for PostgreSQL RLS policies.
 *
 * IMPORTANT:
 * - userId must come from a verified authentication context.
 * - All user-protected queries must use the supplied tx object.
 * - Never execute protected queries through the global db object
 *   inside this callback.
 */
export async function withUserContext<T>(
  userId: string,
  callback: (tx: DbTransaction) => Promise<T>,
): Promise<T> {
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!uuidRegex.test(userId)) {
    throw new Error("Invalid user ID: expected a valid UUID");
  }

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT set_config('app.current_user_id', ${userId}, true)`,
    );

    return callback(tx);
  });
}