import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import argon2 from "argon2";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import {
  forgotPasswordSchema,
  resetPasswordSchema,
} from "./auth.validation.js";
import {
  buildPasswordResetUrl,
  isMailerConfigured,
  sendPasswordResetEmail,
} from "./mailer.service.js";

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function normalizeOriginHeader(req: Request): string | undefined {
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin.trim()) {
    return origin.trim();
  }
  const forwardedHost = req.headers["x-forwarded-host"];
  if (typeof forwardedHost === "string" && forwardedHost.trim()) {
    const proto =
      typeof req.headers["x-forwarded-proto"] === "string"
        ? req.headers["x-forwarded-proto"].split(",")[0]?.trim() || "https"
        : "https";
    return `${proto}://${forwardedHost.split(",")[0]!.trim()}`;
  }
  return undefined;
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

  const emailConfigured = isMailerConfigured();
  if (!emailConfigured && process.env.NODE_ENV === "production") {
    res.status(503).json({
      success: false,
      code: "EMAIL_NOT_CONFIGURED",
      message:
        "Password reset emails are not configured yet on the server. Add SMTP_USER / SMTP_PASS or RESEND_API_KEY in Render environment variables.",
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
      res.status(200).json({
        success: true,
        message:
          "If an account exists for that email address, a password reset link has been sent.",
      });
      return;
    }

    const resetUrl = buildPasswordResetUrl(normalizeOriginHeader(req), rawToken);

    if (!emailConfigured) {
      // Development-only preview when no SMTP/Resend key is set locally
      res.status(200).json({
        success: true,
        message: "Password reset link generated (development preview — email transport not configured).",
        data: { previewResetUrl: resetUrl },
      });
      return;
    }

    const delivery = await sendPasswordResetEmail({
      to: row.email,
      fullName: row.full_name,
      resetUrl,
    });

    if (!delivery.delivered) {
      console.error("Password reset email delivery failed:", delivery.error);
      res.status(502).json({
        success: false,
        message: "Unable to send password reset email right now. Please try again shortly.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message:
        "If an account exists for that email address, a password reset link has been sent.",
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
        message: "This password reset link is invalid or has expired. Please request a new one.",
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
