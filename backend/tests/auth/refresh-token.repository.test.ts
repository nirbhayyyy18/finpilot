
import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Pool } from "pg";

import { pool } from "../../src/db/index.js";
import { withUserContext } from "../../src/db/with-user-context.js";
import { refreshTokens } from "../../src/db/schema/refresh-tokens.js";

import {
  eq,
} from "drizzle-orm";

import {
  generateRefreshToken,
  hashRefreshToken,
} from "../../src/modules/auth/refresh-token.service.js";

import {
  storeRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeRefreshTokenFamily,
} from "../../src/modules/auth/refresh-token.repository.js";

import type {
  GeneratedRefreshToken,
} from "../../src/modules/auth/refresh-token.service.js";

const migrationDatabaseUrl = process.env.MIGRATION_DATABASE_URL;

if (!migrationDatabaseUrl) {
  throw new Error("MIGRATION_DATABASE_URL is required for integration tests.");
}

const adminPool = new Pool({
  connectionString: migrationDatabaseUrl,
});

const metadata = {
  userAgent: "FinPilot Integration Test",
  ip: "127.0.0.1",
};

async function getUserTokens(userId: string) {
  return withUserContext(userId, async (tx) => {
    return tx
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.userId, userId));
  });
}

test("Refresh token repository integration tests", async (t) => {
  let userId: string | undefined;

  try {
    // Create a temporary user through the actual registration function.
    const email = `refresh-test-${randomUUID()}@example.test`;

    const registration = await pool.query<{ user_id: string }>(
      `SELECT user_id
       FROM public.auth_register_user($1, $2, $3)`,
      [email, "integration-test-password-hash", "Refresh Test User"],
    );

    userId = registration.rows[0]?.user_id;

    assert.ok(userId, "Temporary test user should be created.");

    console.log("\nTemporary integration-test user created.");

    // TEST 1: Store a refresh token.
    await t.test("stores refresh token securely", async () => {
      const token = generateRefreshToken(userId!);

      await storeRefreshToken(userId!, token, metadata);

      const rows = await getUserTokens(userId!);
      const stored = rows.find(
        (row) => row.tokenHash === token.tokenHash,
      );

      assert.ok(stored, "Refresh token should exist in database.");
      assert.notEqual(stored.tokenHash, token.token);
      assert.equal(stored.familyId, token.familyId);
      assert.equal(stored.userAgent, metadata.userAgent);
      assert.equal(stored.ip, metadata.ip);
      assert.equal(stored.revokedAt, null);
    });

    // TEST 2: Rotate a valid refresh token.
    await t.test("rotates a valid refresh token", async () => {
      const oldToken = generateRefreshToken(userId!);
      const newToken = generateRefreshToken(userId!);

      await storeRefreshToken(userId!, oldToken, metadata);

      const result = await rotateRefreshToken(
        userId!,
        oldToken.tokenHash,
        newToken,
        metadata,
      );

      assert.equal(result.status, "rotated");

      if (result.status !== "rotated") return;

      assert.equal(result.familyId, oldToken.familyId);

      const rows = await getUserTokens(userId!);

      const oldRecord = rows.find(
        (row) => row.tokenHash === oldToken.tokenHash,
      );

      const newRecord = rows.find(
        (row) => row.tokenHash === newToken.tokenHash,
      );

      assert.ok(oldRecord?.revokedAt);
      assert.ok(newRecord);
      assert.equal(newRecord.revokedAt, null);
      assert.equal(newRecord.familyId, oldToken.familyId);
    });

    // TEST 3: Reject a token that does not exist.
    await t.test("rejects an invalid refresh token", async () => {
      const result = await rotateRefreshToken(
        userId!,
        hashRefreshToken(`missing-${randomUUID()}`),
        generateRefreshToken(userId!),
        metadata,
      );

      assert.equal(result.status, "invalid");
    });

    // TEST 4: Reject an expired refresh token.
    await t.test("rejects an expired refresh token", async () => {
      const expiredToken: GeneratedRefreshToken = {
        ...generateRefreshToken(userId!),
        expiresAt: new Date(Date.now() - 60_000),
      };

      await storeRefreshToken(userId!, expiredToken, metadata);

      const result = await rotateRefreshToken(
        userId!,
        expiredToken.tokenHash,
        generateRefreshToken(userId!),
        metadata,
      );

      assert.equal(result.status, "expired");

      const rows = await getUserTokens(userId!);
      const expiredRecord = rows.find(
        (row) => row.tokenHash === expiredToken.tokenHash,
      );

      assert.ok(expiredRecord?.revokedAt);
    });

    // TEST 5: Detect reuse and revoke the entire token family.
    await t.test("detects token reuse and revokes its family", async () => {
      const originalToken = generateRefreshToken(userId!);
      const replacementToken = generateRefreshToken(userId!);

      await storeRefreshToken(userId!, originalToken, metadata);

      const firstRotation = await rotateRefreshToken(
        userId!,
        originalToken.tokenHash,
        replacementToken,
        metadata,
      );

      assert.equal(firstRotation.status, "rotated");

      const secondRotation = await rotateRefreshToken(
        userId!,
        originalToken.tokenHash,
        generateRefreshToken(userId!),
        metadata,
      );

      assert.equal(secondRotation.status, "reuse_detected");

      const rows = await getUserTokens(userId!);

      const familyRecords = rows.filter(
        (row) => row.familyId === originalToken.familyId,
      );

      assert.ok(familyRecords.length >= 2);

      for (const record of familyRecords) {
        assert.ok(
          record.revokedAt,
          "Every token in the reused family should be revoked.",
        );
      }
    });

    // TEST 6: Revoke one individual token.
    await t.test("revokes an individual refresh token", async () => {
      const token = generateRefreshToken(userId!);

      await storeRefreshToken(userId!, token, metadata);

      await revokeRefreshToken(userId!, token.tokenHash);

      const rows = await getUserTokens(userId!);
      const record = rows.find(
        (row) => row.tokenHash === token.tokenHash,
      );

      assert.ok(record?.revokedAt);
    });

    // TEST 7: Revoke every active token in a family.
    await t.test("revokes an entire refresh token family", async () => {
      const familyId = randomUUID();

      const firstToken = generateRefreshToken(userId!, familyId);
      const secondToken = generateRefreshToken(userId!, familyId);

      await storeRefreshToken(userId!, firstToken, metadata);
      await storeRefreshToken(userId!, secondToken, metadata);

      await revokeRefreshTokenFamily(userId!, familyId);

      const rows = await getUserTokens(userId!);
      const familyRecords = rows.filter(
        (row) => row.familyId === familyId,
      );

      assert.equal(familyRecords.length, 2);

      for (const record of familyRecords) {
        assert.ok(record.revokedAt);
      }
    });

  } finally {
    // Delete the temporary user using the privileged test connection.
    // User profiles and refresh tokens are deleted through ON DELETE CASCADE.
    try {
      if (userId) {
        await adminPool.query(
          "DELETE FROM public.users WHERE id = $1",
          [userId],
        );

        console.log("Temporary integration-test user cleaned up.");
      }
    } finally {
      await Promise.all([
        pool.end(),
        adminPool.end(),
      ]);
    }
  }
});
