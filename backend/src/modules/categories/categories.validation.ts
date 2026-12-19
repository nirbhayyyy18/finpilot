
import { z } from "zod";

const categoryKindSchema = z.enum(["expense", "income", "transfer"]);

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required.").max(100),
  kind: categoryKindSchema,
  parentId: z.string().uuid().nullable().optional(),
  icon: z.string().trim().max(50).nullable().optional(),
  color: z.string().trim().max(30).nullable().optional(),
});

export const updateCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    kind: categoryKindSchema.optional(),
    parentId: z.string().uuid().nullable().optional(),
    icon: z.string().trim().max(50).nullable().optional(),
    color: z.string().trim().max(30).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided.",
  });

export const categoryIdSchema = z.object({
  id: z.string().uuid("Invalid category ID."),
});

export const listCategoriesQuerySchema = z.object({
  kind: categoryKindSchema.optional(),
  parentId: z.string().uuid().optional(),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type ListCategoriesQuery = z.infer<typeof listCategoriesQuerySchema>;
