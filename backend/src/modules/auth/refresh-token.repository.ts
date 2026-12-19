
import {
  and,
  eq,
  isNull,
} from "drizzle-orm";

import { withUserContext } from "../../db/with-user-context.js";
import { refreshTokens } from "../../db/schema/refresh-tokens.js";

import type { GeneratedRefreshToken } from "./refresh-token.service.js";

export interface RefreshTokenMetadata {
  userAgent: string | null;
  ip: string | null;
}

export type RotationResult =
  | {
      status: "rotated";
      familyId: string;
    }
  | {
      status: "invalid";
    }
  | {
      status: "expired";
    }
  | {
      status: "reuse_detected";
    };

/**
 * Stores the initial refresh token for a user.
 */
export async function storeRefreshToken(
  userId: string,
  token: GeneratedRefreshToken,
  metadata: RefreshTokenMetadata,
): Promise<void> {
  await withUserContext(userId, async (tx) => {
    await tx.insert(refreshTokens).values({
      userId,
      tokenHash: token.tokenHash,
      familyId: token.familyId,
      expiresAt: token.expiresAt,
      userAgent: metadata.userAgent,
      ip: metadata.ip,
    });
  });
}

/**
 * Rotates a refresh token atomically.
 *
 * Row locking prevents concurrent requests from successfully
 * rotating the same token.
 *
 * Reuse of a previously revoked token revokes its entire family.
 */
export async function rotateRefreshToken(
  userId: string,
  oldTokenHash: string,
  newToken: GeneratedRefreshToken,
  metadata: RefreshTokenMetadata,
): Promise<RotationResult> {
  return withUserContext(userId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.userId, userId),
          eq(refreshTokens.tokenHash, oldTokenHash),
        ),
      )
      .for("update");

    if (!existing) {
      return { status: "invalid" };
    }

    const now = new Date();

    // A previously revoked token is being reused.
    if (existing.revokedAt !== null) {
      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshTokens.userId, userId),
            eq(refreshTokens.familyId, existing.familyId),
            isNull(refreshTokens.revokedAt),
          ),
        );

      return { status: "reuse_detected" };
    }

    // Expired tokens cannot be rotated.
    if (existing.expiresAt <= now) {
      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(eq(refreshTokens.id, existing.id));

      return { status: "expired" };
    }

    // Revoke the old token.
    await tx
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(refreshTokens.id, existing.id),
          isNull(refreshTokens.revokedAt),
        ),
      );

    // Save the replacement in the same family.
    await tx.insert(refreshTokens).values({
      userId,
      tokenHash: newToken.tokenHash,
      familyId: existing.familyId,
      expiresAt: newToken.expiresAt,
      userAgent: metadata.userAgent,
      ip: metadata.ip,
    });

    return {
      status: "rotated",
      familyId: existing.familyId,
    };
  });
}

/**
 * Revokes one refresh token.
 */
export async function revokeRefreshToken(
  userId: string,
  tokenHash: string,
): Promise<void> {
  await withUserContext(userId, async (tx) => {
    await tx
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.userId, userId),
          eq(refreshTokens.tokenHash, tokenHash),
          isNull(refreshTokens.revokedAt),
        ),
      );
  });
}

/**
 * Revokes every active refresh token in a family.
 */
export async function revokeRefreshTokenFamily(
  userId: string,
  familyId: string,
): Promise<void> {
  await withUserContext(userId, async (tx) => {
    await tx
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.userId, userId),
          eq(refreshTokens.familyId, familyId),
          isNull(refreshTokens.revokedAt),
        ),
      );
  });
}
