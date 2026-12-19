import dotenv from "dotenv";
const shellDatabaseUrl = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
dotenv.config();

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, "..");
const drizzleDir = path.join(backendRoot, "drizzle");

function resolveDatabaseSsl(connectionString) {
  const mode = (process.env.DB_SSL || "auto").toLowerCase();
  if (mode === "true") return { rejectUnauthorized: false };
  if (mode === "false") return undefined;

  try {
    const parsed = new URL(connectionString);
    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
    if (sslMode === "disable") return undefined;
    if (["require", "no-verify", "verify-ca", "verify-full"].includes(sslMode || "")) {
      return { rejectUnauthorized: false };
    }
    const host = parsed.hostname.toLowerCase();
    const isLocalHost = ["localhost", "127.0.0.1", "::1", "postgres", "db"].includes(host);
    if (
      !isLocalHost &&
      (process.env.NODE_ENV === "production" ||
        host.endsWith(".render.com") ||
        host.startsWith("dpg-") ||
        host.endsWith(".supabase.com") ||
        host.endsWith(".supabase.co"))
    ) {
      return { rejectUnauthorized: false };
    }
  } catch {
    if (process.env.NODE_ENV === "production") return { rejectUnauthorized: false };
  }

  return undefined;
}

function adaptSqlForManagedPostgres(sqlText, currentUser, extSchemas = {}) {
  const quotedUser = `"${currentUser.replace(/"/g, "\"\"")}"`;
  let adapted = sqlText;

  // Managed Postgres (Supabase, Render) does not grant superuser, and PG 16+ restricts OWNER TO non-superusers.
  adapted = adapted.replace(/CREATE\s+ROLE\s+finpilot_auth_helper[\s\S]*?;/gi, "");
  adapted = adapted.replace(/ALTER\s+FUNCTION\s+[\s\S]*?\s+OWNER\s+TO\s+finpilot_auth_helper\s*;/gi, "");
  adapted = adapted.replace(/GRANT\s+CREATE\s+ON\s+SCHEMA\s+public\s+TO\s+finpilot_auth_helper\s*;/gi, "");
  adapted = adapted.replace(/REVOKE\s+CREATE\s+ON\s+SCHEMA\s+public\s+FROM\s+finpilot_auth_helper\s*;/gi, "");
  adapted = adapted.replace(/GRANT\s+USAGE\s+ON\s+SCHEMA\s+public\s+TO\s+(?:"?finpilot_app"?|finpilot_auth_helper)\s*;/gi, "");
  adapted = adapted.replace(/"finpilot_app"|finpilot_app\b|finpilot_auth_helper\b/gi, quotedUser);

  // Supabase may already have citext or vector installed in the "extensions" schema.
  if (extSchemas.citext && extSchemas.citext !== "public") {
    const schema = extSchemas.citext;
    adapted = adapted.replace(/public\.citext/gi, `${schema}.citext`);
    adapted = adapted.replace(/(?<![.\w])"citext"/g, `${schema}.citext`);
  }
  if (extSchemas.vector && extSchemas.vector !== "public") {
    const schema = extSchemas.vector;
    adapted = adapted.replace(/public\.vector/gi, `${schema}.vector`);
    adapted = adapted.replace(/(?<![.\w])vector\((\d+)\)/gi, `${schema}.vector($1)`);
    adapted = adapted.replace(/(?<![.\w])vector_cosine_ops\b/gi, `${schema}.vector_cosine_ops`);
  }

  return adapted;
}

async function ensureExtensions(client) {
  const extensions = ["citext", "pg_trgm", "uuid-ossp", "vector"];
  const extSchemas = {};

  for (const ext of extensions) {
    const existing = await client.query(
      `SELECT n.nspname AS schema_name
       FROM pg_extension e
       JOIN pg_namespace n ON n.oid = e.extnamespace
       WHERE e.extname = $1`,
      [ext],
    );

    if (existing.rows.length > 0) {
      extSchemas[ext] = existing.rows[0].schema_name;
      continue;
    }

    await client.query(`CREATE EXTENSION IF NOT EXISTS "${ext}" WITH SCHEMA public`);
    extSchemas[ext] = "public";
  }

  return extSchemas;
}

function buildPoolConfig(rawConnectionString) {
  const ssl = resolveDatabaseSsl(rawConnectionString);
  if (!ssl) return { connectionString: rawConnectionString, ssl: undefined };

  // Strip ?sslmode=... so pg-connection-string does not force verify-full over rejectUnauthorized: false.
  const cleanConnectionString = rawConnectionString
    .replace(/([?&])sslmode=[^&#]*&?/gi, "$1")
    .replace(/[?&]$/, "");

  return { connectionString: cleanConnectionString, ssl };
}

async function main() {
  const connectionString = shellDatabaseUrl || process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("MIGRATION_DATABASE_URL or DATABASE_URL must be set for database deployment.");
  }

  try {
    const u = new URL(connectionString);
    console.log(`[db:deploy] Target: ${u.username}@${u.hostname}:${u.port || 5432}${u.pathname}`);
  } catch {}

  const poolConfig = buildPoolConfig(connectionString);
  const pool = new Pool({
    connectionString: poolConfig.connectionString,
    ssl: poolConfig.ssl,
    max: 3,
    connectionTimeoutMillis: 15_000,
  });

  const client = await pool.connect();
  let isSuperuser = false;
  let currentUser = "";
  let extSchemas = {};

  try {
    extSchemas = await ensureExtensions(client);

    const roleRes = await client.query(
      `SELECT current_user AS "currentUser", r.rolsuper AS "rolsuper"
       FROM pg_roles r WHERE r.rolname = current_user`,
    );
    const info = roleRes.rows[0];
    currentUser = info.currentUser;
    isSuperuser = Boolean(info.rolsuper);

    if (isSuperuser) {
      await client.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'finpilot_app') THEN
            CREATE ROLE finpilot_app NOLOGIN;
          END IF;
        END $$;
      `);
    }
  } finally {
    client.release();
  }

  if (isSuperuser) {
    await pool.end();
    console.log(`[db:deploy] Superuser "${currentUser}" detected; running drizzle-kit migrate...`);
    const drizzleBin = path.join(backendRoot, "node_modules", ".bin", process.platform === "win32" ? "drizzle-kit.cmd" : "drizzle-kit");
    execFileSync(drizzleBin, ["migrate"], {
      cwd: backendRoot,
      stdio: "inherit",
      shell: process.platform === "win32",
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: connectionString,
      },
    });
    console.log("[db:deploy] Migrations completed via drizzle-kit.");
    return;
  }

  console.log(`[db:deploy] Managed PostgreSQL mode for user "${currentUser}" (extensions: ${JSON.stringify(extSchemas)}).`);
  const runnerClient = await pool.connect();
  try {
    await runnerClient.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
    await runnerClient.query(`
      CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
        id serial PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      )
    `);

    const appliedRes = await runnerClient.query(
      `SELECT hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at DESC`,
    );
    const appliedHashes = new Set(appliedRes.rows.map((r) => r.hash));
    const lastCreatedAt = appliedRes.rows.length > 0 ? Number(appliedRes.rows[0].created_at) : -1;

    const journalPath = path.join(drizzleDir, "meta", "_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));

    let appliedCount = 0;
    for (const entry of journal.entries) {
      const sqlFile = path.join(drizzleDir, `${entry.tag}.sql`);
      const rawSql = fs.readFileSync(sqlFile, "utf8");
      const hash = crypto.createHash("sha256").update(rawSql).digest("hex");

      if (appliedHashes.has(hash) || Number(entry.when) <= lastCreatedAt) {
        continue;
      }

      const adaptedSql = adaptSqlForManagedPostgres(rawSql, currentUser, extSchemas);
      const statements = adaptedSql
        .split("--> statement-breakpoint")
        .map((chunk) => chunk.trim())
        .filter(Boolean);

      console.log(`[db:deploy] Applying migration ${entry.tag} (${statements.length} statements)...`);
      await runnerClient.query("BEGIN");
      try {
        const searchPath = Array.from(new Set(["public", ...Object.values(extSchemas)])).join(", ");
        await runnerClient.query(`SET LOCAL search_path TO ${searchPath}`);
        for (const stmt of statements) {
          await runnerClient.query(stmt);
        }
        await runnerClient.query(
          `INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)`,
          [hash, entry.when],
        );
        await runnerClient.query("COMMIT");
        appliedCount += 1;
      } catch (err) {
        await runnerClient.query("ROLLBACK");
        throw new Error(`Migration ${entry.tag} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    console.log(`[db:deploy] Complete. Applied ${appliedCount} new migration(s).`);
  } finally {
    runnerClient.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("❌ [db:deploy] Failed:", err);
  process.exit(1);
});
