
import { z } from "zod";

const accountTypes = [
  "bank",
  "credit_card",
  "wallet",
  "cash",
  "loan",
  "investment",
] as const;

const bigintString = z
  .string()
  .regex(/^-?(0|[1-9]\d{0,18})$/, "Enter a valid integer amount.")
  .refine(
    (value) => {
      const amount = BigInt(value);
      return (
        amount >= -9223372036854775808n &&
        amount <= 9223372036854775807n
      );
    },
    "Amount exceeds the supported limit.",
  );

const accountFields = {
  name: z.string().trim().min(1).max(100),
  type: z.enum(accountTypes),
  institution: z.string().trim().max(150).nullable(),
  last4: z
    .string()
    .regex(/^\d{4}$/, "Last four digits must contain exactly 4 digits.")
    .nullable(),
  openingBalanceMinor: bigintString,
  currency: z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter uppercase currency code."),
  isLiability: z.boolean(),
  billingCycleDay: z.number().int().min(1).max(31).nullable(),
  dueDay: z.number().int().min(1).max(31).nullable(),
  creditLimitMinor: bigintString.nullable(),
  includeInNetWorth: z.boolean(),
};

export const createAccountSchema = z
  .object({
    name: accountFields.name,
    type: accountFields.type,
    institution: accountFields.institution.optional(),
    last4: accountFields.last4.optional(),
    openingBalanceMinor: accountFields.openingBalanceMinor.optional(),
    currency: accountFields.currency.optional(),
    isLiability: accountFields.isLiability.optional(),
    billingCycleDay: accountFields.billingCycleDay.optional(),
    dueDay: accountFields.dueDay.optional(),
    creditLimitMinor: accountFields.creditLimitMinor.optional(),
    includeInNetWorth: accountFields.includeInNetWorth.optional(),
  })
  .strict();

export const updateAccountSchema = z
  .object({
    name: accountFields.name.optional(),
    type: accountFields.type.optional(),
    institution: accountFields.institution.optional(),
    last4: accountFields.last4.optional(),
    openingBalanceMinor: accountFields.openingBalanceMinor.optional(),
    currency: accountFields.currency.optional(),
    isLiability: accountFields.isLiability.optional(),
    billingCycleDay: accountFields.billingCycleDay.optional(),
    dueDay: accountFields.dueDay.optional(),
    creditLimitMinor: accountFields.creditLimitMinor.optional(),
    includeInNetWorth: accountFields.includeInNetWorth.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update.",
  });

export const accountIdSchema = z.string().uuid();

export const accountListQuerySchema = z.object({
  includeArchived: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});

export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
