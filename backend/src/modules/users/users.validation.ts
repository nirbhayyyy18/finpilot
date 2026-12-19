
import { z } from "zod";

const monthlyIncomeSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,18})$/, "Monthly income must be a non-negative integer string.")
  .refine(
    (value) => BigInt(value) <= 9223372036854775807n,
    "Monthly income exceeds the supported limit.",
  )
  .nullable()
  .optional();

const optionalNullableText = (maxLength: number) =>
  z.string().trim().max(maxLength).nullable().optional();

export const updateProfileSchema = z
  .object({
    monthlyIncomeMinor: monthlyIncomeSchema,
    currency: z.string().trim().length(3).regex(/^[A-Z]{3}$/).optional(),
    locale: optionalNullableText(20),
    timezone: optionalNullableText(100),
    riskProfile: optionalNullableText(50),
    taxRegime: optionalNullableText(50),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one profile field to update.",
  });

export const updatePreferencesSchema = z
  .object({
    maskAmounts: z.boolean().optional(),
    notificationPrefs: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one preference to update.",
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type UpdatePreferencesInput = z.infer<
  typeof updatePreferencesSchema
>;
