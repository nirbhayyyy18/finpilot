import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";

import { env } from "../config/env.js";

function resolveDatabaseSsl(connectionString: string): { rejectUnauthorized: false } | undefined {
  if (env.DB_SSL === "true") return { rejectUnauthorized: false };
  if (env.DB_SSL === "false") return undefined;

  try {
    const parsed = new URL(connectionString);
    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
    if (sslMode === "disable") return undefined;
    if (sslMode === "require" || sslMode === "no-verify" || sslMode === "verify-ca" || sslMode === "verify-full") {
      return { rejectUnauthorized: false };
    }

    const host = parsed.hostname.toLowerCase();
    const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "postgres" || host === "db";
    if (
      !isLocalHost &&
      (env.NODE_ENV === "production" ||
        host.endsWith(".render.com") ||
        host.startsWith("dpg-") ||
        host.endsWith(".supabase.com") ||
        host.endsWith(".supabase.co"))
    ) {
      return { rejectUnauthorized: false };
    }
  } catch {
    if (env.NODE_ENV === "production") return { rejectUnauthorized: false };
  }

  return undefined;
}

function buildPoolConfig(rawConnectionString: string): {
  connectionString: string;
  ssl: { rejectUnauthorized: false } | undefined;
} {
  const ssl = resolveDatabaseSsl(rawConnectionString);
  if (!ssl) {
    return { connectionString: rawConnectionString, ssl: undefined };
  }

  // Strip ?sslmode=... so pg-connection-string does not treat sslmode=require as verify-full
  // and override rejectUnauthorized: false on managed clouds (Supabase/Render).
  const cleanConnectionString = rawConnectionString
    .replace(/([?&])sslmode=[^&#]*&?/gi, "$1")
    .replace(/[?&]$/, "");

  return { connectionString: cleanConnectionString, ssl };
}

const poolConfig = buildPoolConfig(env.DATABASE_URL);

export const pool = new Pool({
  connectionString: poolConfig.connectionString,
  ssl: poolConfig.ssl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

export const db = drizzle(pool);

export async function checkDatabaseConnection(): Promise<void> {
  const client = await pool.connect();

  try {
    await client.query("SELECT 1");
    console.log("✅ PostgreSQL connected successfully");
  } finally {
    client.release();
  }
}

export async function closeDatabaseConnection(): Promise<void> {
  await pool.end();
}
