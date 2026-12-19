
import { z } from "zod";

const budgetPeriodSchema = z.enum(["weekly", "monthly", "yearly"]);

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format.")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value;
  }, "Invalid calendar date.");

const amountSchema = z
  .string()
  .regex(/^[1-9]\d*$/, "Budget amount must be a positive integer in minor units.")
  .refine((value) => BigInt(value) > 0n, "Budget amount must be positive.");

const alertThresholdsSchema = z
  .array(z.number().int().min(1).max(100))
  .min(1)
  .max(10)
  .refine(
    (values) => new Set(values).size === values.length,
    "Alert thresholds must be unique.",
  );

export const createBudgetSchema = z.object({
  categoryId: z.string().uuid().nullable().optional(),
  period: budgetPeriodSchema,
  month: dateSchema,
  limitMinor: amountSchema,
  rollover: z.boolean().optional(),
  alertThresholds: alertThresholdsSchema.optional(),
});

export const updateBudgetSchema = z
  .object({
    categoryId: z.string().uuid().nullable().optional(),
    period: budgetPeriodSchema.optional(),
    month: dateSchema.optional(),
    limitMinor: amountSchema.optional(),
    rollover: z.boolean().optional(),
    alertThresholds: alertThresholdsSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided.",
  });

export const budgetIdSchema = z.string().uuid("Invalid budget ID.");

export const budgetListQuerySchema = z.object({
  period: budgetPeriodSchema.optional(),
  month: dateSchema.optional(),
  categoryId: z.string().uuid().optional(),
});

export const suggestBudgetsSchema = z.object({
  month: dateSchema.optional(),
  lookbackMonths: z.number().int().min(3).max(6).default(3),
});

export const copyPreviousBudgetsSchema = z.object({
  period: budgetPeriodSchema.default("monthly"),
  month: dateSchema,
});

export type CreateBudgetInput = z.infer<typeof createBudgetSchema>;
export type UpdateBudgetInput = z.infer<typeof updateBudgetSchema>;
export type BudgetListQuery = z.infer<typeof budgetListQuerySchema>;
