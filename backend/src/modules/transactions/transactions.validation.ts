
import { z } from "zod";

const bigintString = z
  .string()
  .regex(
    /^[1-9]\d{0,18}$/,
    "Amount must be a positive integer in minor units.",
  )
  .refine(
    (value) => BigInt(value) <= 9223372036854775807n,
    "Amount exceeds the supported limit.",
  );

const isoDate = z.string().refine(
  (value) => !Number.isNaN(Date.parse(value)),
  "Enter a valid date and time.",
);

const transactionFields = {
  accountId: z.string().uuid(),
  occurredAt: isoDate,
  amountMinor: bigintString,
  direction: z.enum(["debit", "credit"]),
  rawDescription: z.string().trim().min(1).max(500),
  merchantName: z.string().trim().max(200).nullable(),
  categoryId: z.string().uuid().nullable(),
  notes: z.string().trim().max(2000).nullable(),
  isTransfer: z.boolean(),
};

const transactionSplitSchema = z.object({
  categoryId: z.string().uuid(),
  amountMinor: bigintString,
});

const splitsSchema = z
  .array(transactionSplitSchema)
  .min(2, "At least two splits are required.");

function validateSplits(
  data: {
    splits?: Array<{
      categoryId: string;
      amountMinor: string;
    }>;
    amountMinor?: string;
    direction?: "debit" | "credit";
    isTransfer?: boolean;
    categoryId?: string | null;
  },
  ctx: z.RefinementCtx,
) {
  if (!data.splits) return;

  if (data.direction === "credit") {
    ctx.addIssue({
      code: "custom",
      path: ["splits"],
      message: "Only debit transactions can have splits.",
    });
  }

  if (data.isTransfer === true) {
    ctx.addIssue({
      code: "custom",
      path: ["splits"],
      message: "Transfer transactions cannot have splits.",
    });
  }

  if (data.categoryId) {
    ctx.addIssue({
      code: "custom",
      path: ["categoryId"],
      message: "A split transaction cannot have a parent category.",
    });
  }

  if (data.amountMinor) {
    const splitTotal = data.splits.reduce(
      (total, split) => total + BigInt(split.amountMinor),
      0n,
    );

    if (splitTotal !== BigInt(data.amountMinor)) {
      ctx.addIssue({
        code: "custom",
        path: ["splits"],
        message: "Split amounts must equal the transaction amount.",
      });
    }
  }

  const categoryIds = data.splits.map(
    (split) => split.categoryId,
  );

  if (new Set(categoryIds).size !== categoryIds.length) {
    ctx.addIssue({
      code: "custom",
      path: ["splits"],
      message: "Duplicate categories are not allowed in splits.",
    });
  }
}

export const createTransactionSchema = z
  .object({
    accountId: transactionFields.accountId,
    occurredAt: transactionFields.occurredAt,
    amountMinor: transactionFields.amountMinor,
    direction: transactionFields.direction,
    rawDescription: transactionFields.rawDescription,
    merchantName: transactionFields.merchantName.optional(),
    categoryId: transactionFields.categoryId.optional(),
    notes: transactionFields.notes.optional(),
    isTransfer: transactionFields.isTransfer.optional(),
    splits: splitsSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    validateSplits(data, ctx);
  });

export const updateTransactionSchema = z
  .object({
    accountId: transactionFields.accountId.optional(),
    occurredAt: transactionFields.occurredAt.optional(),
    amountMinor: transactionFields.amountMinor.optional(),
    direction: transactionFields.direction.optional(),
    rawDescription: transactionFields.rawDescription.optional(),
    merchantName: transactionFields.merchantName.optional(),
    categoryId: transactionFields.categoryId.optional(),
    notes: transactionFields.notes.optional(),
    isTransfer: transactionFields.isTransfer.optional(),
    splits: splitsSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update.",
  })
  .superRefine((data, ctx) => {
    validateSplits(data, ctx);
  });

export const transactionIdSchema = z.string().uuid();

export const transactionListQuerySchema = z.object({
  accountId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  direction: z.enum(["debit", "credit"]).optional(),
  needsReview: z.enum(["true", "false"]).optional(),
  isTransfer: z.enum(["true", "false"]).optional(),
  deletedOnly: z.enum(["true", "false"]).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});

export type CreateTransactionInput = z.infer<
  typeof createTransactionSchema
>;

export type UpdateTransactionInput = z.infer<
  typeof updateTransactionSchema
>;
