
import type { Request, Response } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { pool } from "../../db/index.js";
import { withUserContext } from "../../db/with-user-context.js";
import {
  accounts,
  assets,
  budgets,
  categories,
  goals,
  loans,
  recurringSeries,
  refreshTokens,
  taxProfiles,
  transactions,
  userProfiles,
} from "../../db/schema/index.js";
import { seedSampleDataForUser } from "../auth/demo-seed.service.js";
import {
  updateProfileSchema,
  updatePreferencesSchema,
} from "./users.validation.js";

function handleValidationError(error: unknown, res: Response): boolean {
  if (
    typeof error === "object" &&
    error !== null &&
    "issues" in error &&
    Array.isArray(error.issues)
  ) {
    res.status(400).json({
      success: false,
      message: "Invalid request data.",
      errors: error.issues.map((issue: { message: string; path: PropertyKey[] }) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
    return true;
  }

  return false;
}

export async function getMyProfile(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const userId = req.auth!.id;

    const profile = await withUserContext(userId, async (tx) => {
      const [result] = await tx
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.userId, userId))
        .limit(1);

      return result;
    });

    if (!profile) {
      res.status(404).json({
        success: false,
        message: "User profile not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Profile fetched successfully.",
      data: {
        userId: profile.userId,
        monthlyIncomeMinor:
          profile.monthlyIncomeMinor?.toString() ?? null,
        currency: profile.currency,
        locale: profile.locale,
        timezone: profile.timezone,
        riskProfile: profile.riskProfile,
        taxRegime: profile.taxRegime,
        maskAmounts: profile.maskAmounts,
        notificationPrefs: profile.notificationPrefs ?? {},
      },
    });
  } catch (error) {
    console.error("Get profile error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to fetch profile.",
    });
  }
}

export async function updateMyProfile(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = updateProfileSchema.safeParse(req.body);

  if (!parsed.success) {
    handleValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    const updates = {
      ...(input.monthlyIncomeMinor !== undefined && {
        monthlyIncomeMinor:
          input.monthlyIncomeMinor === null
            ? null
            : BigInt(input.monthlyIncomeMinor),
      }),
      ...(input.currency !== undefined && { currency: input.currency }),
      ...(input.locale !== undefined && { locale: input.locale }),
      ...(input.timezone !== undefined && { timezone: input.timezone }),
      ...(input.riskProfile !== undefined && {
        riskProfile: input.riskProfile,
      }),
      ...(input.taxRegime !== undefined && { taxRegime: input.taxRegime }),
    };

    const profile = await withUserContext(userId, async (tx) => {
      const [result] = await tx
        .update(userProfiles)
        .set(updates)
        .where(eq(userProfiles.userId, userId))
        .returning();

      return result;
    });

    if (!profile) {
      res.status(404).json({
        success: false,
        message: "User profile not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
      data: {
        userId: profile.userId,
        monthlyIncomeMinor:
          profile.monthlyIncomeMinor?.toString() ?? null,
        currency: profile.currency,
        locale: profile.locale,
        timezone: profile.timezone,
        riskProfile: profile.riskProfile,
        taxRegime: profile.taxRegime,
      },
    });
  } catch (error) {
    console.error("Update profile error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to update profile.",
    });
  }
}

export async function getMyPreferences(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const userId = req.auth!.id;

    const preferences = await withUserContext(userId, async (tx) => {
      const [result] = await tx
        .select({
          maskAmounts: userProfiles.maskAmounts,
          notificationPrefs: userProfiles.notificationPrefs,
          currency: userProfiles.currency,
          locale: userProfiles.locale,
          timezone: userProfiles.timezone,
        })
        .from(userProfiles)
        .where(eq(userProfiles.userId, userId))
        .limit(1);

      return result;
    });

    if (!preferences) {
      res.status(404).json({
        success: false,
        message: "User preferences not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Preferences fetched successfully.",
      data: {
        ...preferences,
        notificationPrefs: preferences.notificationPrefs ?? {},
      },
    });
  } catch (error) {
    console.error("Get preferences error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to fetch preferences.",
    });
  }
}

export async function updateMyPreferences(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = updatePreferencesSchema.safeParse(req.body);

  if (!parsed.success) {
    handleValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    const updates = {
      ...(input.maskAmounts !== undefined && {
        maskAmounts: input.maskAmounts,
      }),
      ...(input.notificationPrefs !== undefined && {
        notificationPrefs: input.notificationPrefs,
      }),
    };

    const preferences = await withUserContext(userId, async (tx) => {
      const [result] = await tx
        .update(userProfiles)
        .set(updates)
        .where(eq(userProfiles.userId, userId))
        .returning({
          userId: userProfiles.userId,
          maskAmounts: userProfiles.maskAmounts,
          notificationPrefs: userProfiles.notificationPrefs,
        });

      return result;
    });

    if (!preferences) {
      res.status(404).json({
        success: false,
        message: "User preferences not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Preferences updated successfully.",
      data: {
        ...preferences,
        notificationPrefs: preferences.notificationPrefs ?? {},
      },
    });
  } catch (error) {
    console.error("Update preferences error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to update preferences.",
    });
  }
}

export async function exportMyData(req: Request, res: Response): Promise<void> {
  try {
    const userId = req.auth!.id;
    const payload = await withUserContext(userId, async (tx) => {
      const [profile] = await tx.select().from(userProfiles).where(eq(userProfiles.userId, userId)).limit(1);
      const userAccounts = await tx.select().from(accounts).where(eq(accounts.userId, userId));
      const userCategories = await tx.select().from(categories).where(eq(categories.userId, userId));
      const userTxns = await tx.select().from(transactions).where(eq(transactions.userId, userId));
      const userBudgets = await tx.select().from(budgets).where(eq(budgets.userId, userId));
      const userGoals = await tx.select().from(goals).where(eq(goals.userId, userId));
      const userLoans = await tx.select().from(loans).where(eq(loans.userId, userId));
      const userRecurring = await tx.select().from(recurringSeries).where(eq(recurringSeries.userId, userId));
      const userAssets = await tx.select().from(assets).where(eq(assets.userId, userId));
      const userTax = await tx.select().from(taxProfiles).where(eq(taxProfiles.userId, userId));

      return {
        exportedAt: new Date().toISOString(),
        profile: profile ? { ...profile, monthlyIncomeMinor: profile.monthlyIncomeMinor?.toString() ?? null, lowBalanceThresholdMinor: profile.lowBalanceThresholdMinor?.toString() ?? null } : null,
        accounts: userAccounts.map((a) => ({ ...a, openingBalanceMinor: a.openingBalanceMinor.toString(), creditLimitMinor: a.creditLimitMinor?.toString() ?? null })),
        categories: userCategories,
        transactions: userTxns.map((t) => ({ ...t, amountMinor: t.amountMinor.toString() })),
        budgets: userBudgets.map((b) => ({ ...b, limitMinor: b.limitMinor.toString() })),
        goals: userGoals.map((g) => ({ ...g, targetMinor: g.targetMinor.toString(), savedMinor: g.savedMinor.toString() })),
        loans: userLoans.map((l) => ({ ...l, principalMinor: l.principalMinor.toString(), emiMinor: l.emiMinor.toString() })),
        recurringSeries: userRecurring.map((r) => ({ ...r, avgAmountMinor: r.avgAmountMinor.toString() })),
        assets: userAssets.map((a) => ({ ...a, currentValueMinor: a.currentValueMinor.toString() })),
        taxProfiles: userTax.map((tp) => ({ ...tp, grossMinor: tp.grossMinor?.toString() ?? null })),
      };
    });
    res.setHeader("Content-Disposition", `attachment; filename="finpilot-export-${new Date().toISOString().slice(0, 10)}.json"`);
    res.status(200).json({ success: true, data: payload });
  } catch (error) {
    console.error("Export data error:", error);
    res.status(500).json({ success: false, message: "Unable to export user data." });
  }
}

export async function deleteMyAccount(req: Request, res: Response): Promise<void> {
  try {
    const userId = req.auth!.id;
    const deleted = await pool.query<{ auth_delete_user_account: boolean }>(
      `SELECT public.auth_delete_user_account($1)`,
      [userId],
    );
    if (!deleted.rows[0]?.auth_delete_user_account) {
      res.status(404).json({ success: false, message: "User account not found." });
      return;
    }
    res.clearCookie("finpilot_refresh_token", { path: "/api/auth" });
    res.status(200).json({ success: true, message: "Account and associated data permanently deleted." });
  } catch (error) {
    console.error("Delete account error:", error);
    res.status(500).json({ success: false, message: "Unable to delete account." });
  }
}

export async function listMySessions(req: Request, res: Response): Promise<void> {
  try {
    const userId = req.auth!.id;
    const sessions = await withUserContext(userId, (tx) =>
      tx
        .select({
          id: refreshTokens.id,
          familyId: refreshTokens.familyId,
          userAgent: refreshTokens.userAgent,
          ip: refreshTokens.ip,
          expiresAt: refreshTokens.expiresAt,
        })
        .from(refreshTokens)
        .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)))
        .orderBy(desc(refreshTokens.expiresAt))
        .limit(20),
    );
    res.status(200).json({ success: true, count: sessions.length, data: sessions });
  } catch (error) {
    console.error("List sessions error:", error);
    res.status(500).json({ success: false, message: "Unable to fetch active sessions." });
  }
}

export async function revokeMySession(req: Request, res: Response): Promise<void> {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) { res.status(400).json({ success: false, message: "Invalid session ID." }); return; }
  try {
    const userId = req.auth!.id;
    const [revoked] = await withUserContext(userId, (tx) =>
      tx
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.id, id.data), eq(refreshTokens.userId, userId)))
        .returning({ id: refreshTokens.id }),
    );
    if (!revoked) { res.status(404).json({ success: false, message: "Session not found." }); return; }
    res.status(200).json({ success: true, message: "Session revoked." });
  } catch (error) {
    console.error("Revoke session error:", error);
    res.status(500).json({ success: false, message: "Unable to revoke session." });
  }
}

export async function completeOnboarding(req: Request, res: Response): Promise<void> {
  const parsed = updateProfileSchema.safeParse(req.body ?? {});
  if (!parsed.success) { handleValidationError(parsed.error, res); return; }
  try {
    const userId = req.auth!.id;
    const input = parsed.data;
    const [updated] = await withUserContext(userId, (tx) =>
      tx
        .update(userProfiles)
        .set({
          ...(input.monthlyIncomeMinor !== undefined ? { monthlyIncomeMinor: input.monthlyIncomeMinor === null ? null : BigInt(input.monthlyIncomeMinor) } : {}),
          ...(input.currency !== undefined ? { currency: input.currency } : {}),
          ...(input.locale !== undefined ? { locale: input.locale } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(input.riskProfile !== undefined ? { riskProfile: input.riskProfile } : {}),
          ...(input.taxRegime !== undefined ? { taxRegime: input.taxRegime } : {}),
          onboardingCompletedAt: new Date(),
        })
        .where(eq(userProfiles.userId, userId))
        .returning(),
    );
    res.status(200).json({ success: true, message: "Onboarding completed.", data: { onboardingCompletedAt: updated?.onboardingCompletedAt ?? null } });
  } catch (error) {
    console.error("Complete onboarding error:", error);
    res.status(500).json({ success: false, message: "Unable to complete onboarding." });
  }
}

export async function loadSampleData(req: Request, res: Response): Promise<void> {
  try {
    const userId = req.auth!.id;
    const summary = await withUserContext(userId, async (tx) => {
      const existing = await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, userId)).limit(1);
      if (existing.length > 0) return { alreadySeeded: true };
      const result = await seedSampleDataForUser(tx, userId);
      return { alreadySeeded: false, ...result };
    });
    res.status(200).json({ success: true, data: summary });
  } catch (error) {
    console.error("Load sample data error:", error);
    res.status(500).json({ success: false, message: "Unable to load sample data." });
  }
}
