
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

import { env } from "../../config/env.js";

export interface GeneratedRefreshToken {
  token: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
}

const uuidSchema = z.string().uuid();

function getRefreshTokenLifetime(): number {
  const match = env.JWT_REFRESH_EXPIRES_IN.match(/^(\d+)([smhd])$/);

  if (!match || !match[1] || !match[2]) {
    throw new Error("Invalid JWT_REFRESH_EXPIRES_IN configuration.");
  }

  const value = Number(match[1]);

  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("JWT_REFRESH_EXPIRES_IN must be a positive integer.");
  }

  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };

  const multiplier = multipliers[match[2]];

  if (multiplier === undefined) {
    throw new Error("Unsupported refresh token expiry unit.");
  }

  return value * multiplier;
}

export function generateRefreshToken(
  userId: string,
  familyId?: string,
  role = "user",
): GeneratedRefreshToken {
  const parsedUserId = uuidSchema.safeParse(userId);

  if (!parsedUserId.success) {
    throw new Error("Invalid user ID.");
  }

  if (!role.trim()) {
    throw new Error("Invalid user role.");
  }

  const encodedRole = Buffer.from(role, "utf8").toString("base64url");
  const secret = randomBytes(32).toString("base64url");

  const token = `${userId}.${encodedRole}.${secret}`;
  const tokenHash = hashRefreshToken(token);
  const expiresAt = new Date(Date.now() + getRefreshTokenLifetime());

  return {
    token,
    tokenHash,
    familyId: familyId ?? randomUUID(),
    expiresAt,
  };
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function extractRefreshTokenUserId(token: string): string | null {
  const parts = token.split(".");

  if (parts.length !== 3 || !parts[2]) {
    return null;
  }

  const parsed = uuidSchema.safeParse(parts[0]);

  return parsed.success ? parsed.data : null;
}

export function extractRefreshTokenRole(token: string): string | null {
  const parts = token.split(".");

  if (parts.length !== 3 || !parts[1] || !parts[2]) {
    return null;
  }

  try {
    const role = Buffer.from(parts[1], "base64url").toString("utf8");

    if (!role.trim()) {
      return null;
    }

    return role;
  } catch {
    return null;
  }
}
