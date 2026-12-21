import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import argon2 from "argon2";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import {
  forgotPasswordSchema,
  resetPasswordSchema,
} from "./auth.validation.js";

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Enter a valid email address.",
    });
    return;
  }

  try {
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

    const result = await db.execute<{
      user_id: string;
      email: string;
      full_name: string | null;
    }>(sql`
      SELECT user_id, email, full_name
      FROM public.auth_create_password_reset(
        ${parsed.data.email},
        ${tokenHash},
        ${expiresAt.toISOString()}::timestamptz
      )
    `);

    const row = result.rows[0];
    if (!row) {
      res.status(404).json({
        success: false,
        message: "No account found with this email address.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Account verified. Enter your new password below.",
      data: {
        resetToken: rawToken,
        email: row.email,
        fullName: row.full_name,
      },
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to process password reset request.",
    });
  }
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid password reset input.",
    });
    return;
  }

  try {
    const tokenHash = hashResetToken(parsed.data.token);
    const passwordHash = await argon2.hash(parsed.data.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    const result = await db.execute<{
      user_id: string;
      email: string;
    }>(sql`
      SELECT user_id, email
      FROM public.auth_consume_password_reset(${tokenHash}, ${passwordHash})
    `);

    if (!result.rows[0]) {
      res.status(400).json({
        success: false,
        message: "This password reset session is invalid or has expired. Please try again.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Your password has been updated. You can now sign in with your new password.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to reset password.",
    });
  }
}
