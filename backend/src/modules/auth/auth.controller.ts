import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import type { QueryResultRow } from "pg";
import argon2 from "argon2";

import { pool } from "../../db/index.js";
import { withUserContext } from "../../db/with-user-context.js";
import { env } from "../../config/env.js";
import { seedSampleDataForUser } from "./demo-seed.service.js";
import {
  registerSchema,
  loginSchema,
} from "./auth.validation.js";

import { generateAccessToken } from "./jwt.service.js";
import {
    generateRefreshToken, 
    hashRefreshToken, 
    extractRefreshTokenUserId, 
    extractRefreshTokenRole, 
} from "./refresh-token.service.js";

import {
    storeRefreshToken,
    rotateRefreshToken,
    revokeRefreshToken, 
} from "./refresh-token.repository.js";

const REFRESH_COOKIE_NAME = "finpilot_refresh_token";

interface RegisteredUser extends QueryResultRow {
  user_id: string;
  email: string;
  full_name: string | null;
  role: string;
  created_at: Date;
}

interface LoginUser extends QueryResultRow {
  user_id: string;
  email: string;
  password_hash: string | null;
  full_name: string | null;
  role: string;
  is_demo: boolean;
  email_verified_at: Date | null;
}

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production" || env.COOKIE_SAME_SITE === "none",
    sameSite: env.COOKIE_SAME_SITE,
    path: "/api/auth",
  };
}

function setRefreshCookie(res: Response, token: {
  token: string;
  expiresAt: Date;
}): void {
  res.cookie(REFRESH_COOKIE_NAME, token.token, {
    ...getRefreshCookieOptions(),
    maxAge: Math.max(0, token.expiresAt.getTime() - Date.now()),
  });
}

function getTokenMetadata(req: Request) {
  return {
    userAgent: req.get("user-agent") ?? null,
    ip: req.ip ?? null,
  };
}

function getDatabaseErrorCode(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }

  return undefined;
}

// POST /api/auth/register
export async function register(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = registerSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Please check the submitted details.",
      errors: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const { fullName, email, password } = parsed.data;

  try {
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
    });

    const result = await pool.query<RegisteredUser>(
      `SELECT * FROM public.auth_register_user($1, $2, $3)`,
      [email, passwordHash, fullName],
    );

    const user = result.rows[0];

    if (!user) {
      res.status(500).json({
        success: false,
        message: "Unable to create your account.",
      });
      return;
    }

    const accessToken = await generateAccessToken({
      id: user.user_id,
      role: user.role,
    });

    const refreshToken = generateRefreshToken(
        user.user_id,
        undefined,
        user.role,
    );

    await storeRefreshToken(
      user.user_id,
      refreshToken,
      getTokenMetadata(req),
    );

    setRefreshCookie(res, refreshToken);

    res.status(201).json({
      success: true,
      message: "Account created successfully.",
      data: {
        user: {
          id: user.user_id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
        },
        accessToken,
        ...(req.get("x-client") === "mobile" ? { refreshToken: refreshToken.token } : {}),
      },
    });
  } catch (error) {
    if (getDatabaseErrorCode(error) === "23505") {
      res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
      return;
    }

    console.error("Registration failed:", error);

    res.status(500).json({
      success: false,
      message: "Something went wrong while creating your account.",
    });
  }
}

// POST /api/auth/login
export async function login(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = loginSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Please enter valid login details.",
      errors: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const { email, password } = parsed.data;

  try {
    const result = await pool.query<LoginUser>(
      `SELECT * FROM public.auth_get_user_by_email($1)`,
      [email],
    );

    const user = result.rows[0];

    if (!user || !user.password_hash) {
      res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
      return;
    }

    const passwordMatches = await argon2.verify(
      user.password_hash,
      password,
    );

    if (!passwordMatches) {
      res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
      return;
    }

    const accessToken = await generateAccessToken({
      id: user.user_id,
      role: user.role,
    });

    const refreshToken = generateRefreshToken(
        user.user_id,
        undefined,
        user.role,
    );

    await storeRefreshToken(
      user.user_id,
      refreshToken,
      getTokenMetadata(req),
    );

    setRefreshCookie(res, refreshToken);

    res.status(200).json({
      success: true,
      message: "Login successful.",
      data: {
        user: {
          id: user.user_id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
          isDemo: user.is_demo,
          emailVerified: user.email_verified_at !== null,
        },
        accessToken,
        ...(req.get("x-client") === "mobile" ? { refreshToken: refreshToken.token } : {}),
      },
    });
  } catch (error) {
    console.error("Login failed:", error);

    res.status(500).json({
      success: false,
      message: "Something went wrong while logging in.",
    });
  }
}

// POST /api/auth/demo
export async function demoLogin(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const stamp = `${Date.now()}-${randomUUID().slice(0, 8)}`;
    const demoEmail = `demo.${stamp}@demo.finpilot.local`;
    const passwordHash = await argon2.hash(randomUUID(), { type: argon2.argon2id });

    const created = await pool.query<RegisteredUser>(
      `SELECT * FROM public.auth_create_demo_user($1, $2, $3)`,
      [demoEmail, passwordHash, "Aarav Mehta (Demo)"],
    );
    const user = created.rows[0];
    if (!user) {
      res.status(500).json({ success: false, message: "Unable to create demo session." });
      return;
    }

    const seedSummary = await withUserContext(user.user_id, (tx) => seedSampleDataForUser(tx, user.user_id));

    const accessToken = await generateAccessToken({ id: user.user_id, role: user.role });
    const refreshToken = generateRefreshToken(user.user_id, undefined, user.role);
    await storeRefreshToken(user.user_id, refreshToken, getTokenMetadata(req));
    setRefreshCookie(res, refreshToken);

    res.status(201).json({
      success: true,
      message: "Demo session ready.",
      data: {
        user: {
          id: user.user_id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
          isDemo: true,
        },
        accessToken,
        ...(req.get("x-client") === "mobile" ? { refreshToken: refreshToken.token } : {}),
        seedSummary,
      },
    });
  } catch (error) {
    console.error("Demo login failed:", error);
    res.status(500).json({ success: false, message: "Unable to start demo session." });
  }
}

// POST /api/auth/refresh
export async function refresh(
  req: Request,
  res: Response,
): Promise<void> {
  const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME];
  const bodyToken = typeof req.body?.refreshToken === "string" ? req.body.refreshToken : undefined;
  const refreshToken = typeof cookieToken === "string" && cookieToken ? cookieToken : bodyToken;

  if (typeof refreshToken !== "string" || !refreshToken) {
    res.status(401).json({
      success: false,
      message: "Refresh token is required.",
    });
    return;
  }

  const userId = extractRefreshTokenUserId(refreshToken);
  const role = extractRefreshTokenRole(refreshToken);

  if (!userId || !role) {
    res.clearCookie(
      REFRESH_COOKIE_NAME,
      getRefreshCookieOptions(),
    );

    res.status(401).json({
      success: false,
      message: "Invalid refresh token.",
    });
    return;
  }

  try {
    const newRefreshToken = generateRefreshToken(
      userId,
      undefined,
      role,
    );

    const result = await rotateRefreshToken(
      userId,
      hashRefreshToken(refreshToken),
      newRefreshToken,
      getTokenMetadata(req),
    );

    if (result.status !== "rotated") {
      res.clearCookie(
        REFRESH_COOKIE_NAME,
        getRefreshCookieOptions(),
      );

      res.status(401).json({
        success: false,
        message: "Session expired. Please log in again.",
      });
      return;
    }

    // The repository has already stored newRefreshToken.
    // Replace that stored token with the one returned to the client
    // only if both are identical. See the correction below.
    const accessToken = await generateAccessToken({
      id: userId,
      role,
    });

    res.cookie(
      REFRESH_COOKIE_NAME,
      newRefreshToken.token,
      {
        ...getRefreshCookieOptions(),
        maxAge: Math.max(
          0,
          newRefreshToken.expiresAt.getTime() - Date.now(),
        ),
      },
    );

    res.status(200).json({
      success: true,
      message: "Session refreshed successfully.",
      data: {
        accessToken,
        ...(req.get("x-client") === "mobile" ? { refreshToken: newRefreshToken.token } : {}),
      },
    });
  } catch (error) {
    console.error("Token refresh failed:", error);

    res.clearCookie(
      REFRESH_COOKIE_NAME,
      getRefreshCookieOptions(),
    );

    res.status(500).json({
      success: false,
      message: "Unable to refresh session.",
    });
  }
}

// POST /api/auth/logout
export async function logout(
  req: Request,
  res: Response,
): Promise<void> {
  const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME];
  const bodyToken = typeof req.body?.refreshToken === "string" ? req.body.refreshToken : undefined;
  const refreshToken = typeof cookieToken === "string" && cookieToken ? cookieToken : bodyToken;

  try {
    if (typeof refreshToken === "string" && refreshToken) {
      const userId = extractRefreshTokenUserId(refreshToken);

      if (userId) {
        await revokeRefreshToken(
          userId,
          hashRefreshToken(refreshToken),
        );
      }
    }

    res.clearCookie(
      REFRESH_COOKIE_NAME,
      getRefreshCookieOptions(),
    );

    res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    console.error("Logout failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to log out.",
    });
  }
}

