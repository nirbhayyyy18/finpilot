
import type { Request, Response } from "express";
import { and, asc, eq, isNull, or } from "drizzle-orm";

import { db } from "../../db/index.js";
import { withUserContext } from "../../db/with-user-context.js";
import { categories } from "../../db/schema/index.js";
import { ensureDefaultCategoriesForUser } from "./default-categories.service.js";

import {
  createCategorySchema,
  updateCategorySchema,
  categoryIdSchema,
  listCategoriesQuerySchema,
} from "./categories.validation.js";

// ---------------------------------------------
// DATABASE TRANSACTION TYPE
// ---------------------------------------------

type DbTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

// ---------------------------------------------
// VALIDATION ERROR HANDLER
// ---------------------------------------------

function sendValidationError(
  error: {
    issues: Array<{
      message: string;
      path: PropertyKey[];
    }>;
  },
  res: Response,
): void {
  res.status(400).json({
    success: false,
    message: "Invalid request data.",
    errors: error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  });
}

// ---------------------------------------------
// CATEGORY ID VALIDATOR
// ---------------------------------------------

function getCategoryId(
  req: Request,
  res: Response,
): string | null {
  const parsed = categoryIdSchema.safeParse({
    id: req.params.id,
  });

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid category ID.",
    });

    return null;
  }

  return parsed.data.id;
}

// ---------------------------------------------
// CATEGORY SERIALIZER
// ---------------------------------------------

function serializeCategory(
  category: typeof categories.$inferSelect,
) {
  return {
    id: category.id,
    userId: category.userId,
    parentId: category.parentId,
    name: category.name,
    icon: category.icon,
    color: category.color,
    kind: category.kind,
  };
}

// ---------------------------------------------
// VALIDATE PARENT CATEGORY
// ---------------------------------------------

async function validateParentCategory(
  tx: DbTransaction,
  parentId: string | null | undefined,
  currentCategoryId?: string,
): Promise<boolean> {
  if (parentId === undefined || parentId === null) {
    return true;
  }

  let currentParentId: string | null = parentId;
  const visited = new Set<string>();

  while (currentParentId !== null) {
    // Prevent a category from becoming its own parent.
    if (currentParentId === currentCategoryId) {
      return false;
    }

    // Prevent circular parent relationships.
    if (visited.has(currentParentId)) {
      return false;
    }

    visited.add(currentParentId);

    // RLS allows only system categories and the user's own categories.
    const [parent] = await tx
      .select({
        id: categories.id,
        parentId: categories.parentId,
      })
      .from(categories)
      .where(eq(categories.id, currentParentId))
      .limit(1);

    if (!parent) {
      return false;
    }

    currentParentId = parent.parentId;
  }

  return true;
}

// ---------------------------------------------
// CREATE CATEGORY
// POST /api/categories
// ---------------------------------------------

export async function createCategory(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = createCategorySchema.safeParse(req.body);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    const result = await withUserContext(userId, async (tx) => {
      const validParent = await validateParentCategory(
        tx,
        input.parentId,
      );

      if (!validParent) {
        return { error: "PARENT_CATEGORY_NOT_FOUND" as const };
      }

      const [category] = await tx
        .insert(categories)
        .values({
          userId,
          name: input.name,
          kind: input.kind,
          parentId: input.parentId ?? null,
          icon: input.icon ?? null,
          color: input.color ?? null,
        })
        .returning();

      return { category };
    });

    if ("error" in result) {
      res.status(400).json({
        success: false,
        message: "Parent category not found or not accessible.",
      });
      return;
    }

    if (!result.category) {
      res.status(500).json({
        success: false,
        message: "Failed to create category.",
      });
      return;
    }

    res.status(201).json({
      success: true,
      message: "Category created successfully.",
      data: serializeCategory(result.category),
    });
  } catch (error) {
    console.error("Create category error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create category.",
    });
  }
}

// ---------------------------------------------
// GET ALL CATEGORIES
// GET /api/categories
// ---------------------------------------------

export async function getCategories(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = listCategoriesQuerySchema.safeParse(req.query);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    const data = await withUserContext(userId, async (tx) => {
      await ensureDefaultCategoriesForUser(tx, userId);

      const accessibilityCondition = or(
        isNull(categories.userId),
        eq(categories.userId, userId),
      );
      const conditions = [];
      if (accessibilityCondition) {
        conditions.push(accessibilityCondition);
      }

      if (input.kind) {
        conditions.push(eq(categories.kind, input.kind));
      }

      if (input.parentId) {
        conditions.push(eq(categories.parentId, input.parentId));
      }

      const rows = await tx
        .select()
        .from(categories)
        .where(and(...conditions))
        .orderBy(asc(categories.name));

      // Deduplicate by (kind, lower(name)) preferring user-owned rows
      const deduped = new Map<string, (typeof rows)[number]>();
      for (const row of rows) {
        const key = `${row.kind}:${row.name.trim().toLowerCase()}`;
        const existing = deduped.get(key);
        if (!existing || (existing.userId === null && row.userId === userId)) {
          deduped.set(key, row);
        }
      }

      return Array.from(deduped.values()).map(serializeCategory);
    });

    res.status(200).json({
      success: true,
      message: "Categories fetched successfully.",
      count: data.length,
      data,
    });
  } catch (error) {
    console.error("Get categories error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch categories.",
    });
  }
}

// ---------------------------------------------
// GET CATEGORY BY ID
// GET /api/categories/:id
// ---------------------------------------------

export async function getCategoryById(
  req: Request,
  res: Response,
): Promise<void> {
  const categoryId = getCategoryId(req, res);

  if (!categoryId) {
    return;
  }

  try {
    const userId = req.auth!.id;

    const category = await withUserContext(userId, async (tx) => {
      const [row] = await tx
        .select()
        .from(categories)
        .where(
        and(
          eq(categories.id, categoryId),
          or(isNull(categories.userId), eq(categories.userId, userId)),
        ),
      )
        .limit(1);

      return row ?? null;
    });

    if (!category) {
      res.status(404).json({
        success: false,
        message: "Category not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Category fetched successfully.",
      data: serializeCategory(category),
    });
  } catch (error) {
    console.error("Get category error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch category.",
    });
  }
}

// ---------------------------------------------
// UPDATE CATEGORY
// PATCH /api/categories/:id
// ---------------------------------------------

export async function updateCategory(
  req: Request,
  res: Response,
): Promise<void> {
  const categoryId = getCategoryId(req, res);

  if (!categoryId) {
    return;
  }

  const parsed = updateCategorySchema.safeParse(req.body);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    const result = await withUserContext(userId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(categories)
        .where(
        and(
          eq(categories.id, categoryId),
          or(isNull(categories.userId), eq(categories.userId, userId)),
        ),
      )
        .limit(1);

      if (!existing) {
        return { error: "CATEGORY_NOT_FOUND" as const };
      }

      if (existing.userId === null) {
        return { error: "SYSTEM_CATEGORY_READ_ONLY" as const };
      }

      const nextParentId =
        input.parentId !== undefined
          ? input.parentId
          : existing.parentId;

      const validParent = await validateParentCategory(
        tx,
        nextParentId,
        categoryId,
      );

      if (!validParent) {
        return { error: "INVALID_PARENT_CATEGORY" as const };
      }

      const [updated] = await tx
        .update(categories)
        .set({
          ...(input.name !== undefined && { name: input.name }),
          ...(input.kind !== undefined && { kind: input.kind }),
          ...(input.parentId !== undefined && {
            parentId: input.parentId,
          }),
          ...(input.icon !== undefined && { icon: input.icon }),
          ...(input.color !== undefined && { color: input.color }),
        })
        .where(
          and(
            eq(categories.id, categoryId),
            eq(categories.userId, userId),
          ),
        )
        .returning();

      return { category: updated ?? null };
    });

    if ("error" in result) {
      if (result.error === "CATEGORY_NOT_FOUND") {
        res.status(404).json({
          success: false,
          message: "Category not found.",
        });
        return;
      }

      if (result.error === "SYSTEM_CATEGORY_READ_ONLY") {
        res.status(403).json({
          success: false,
          message: "System categories cannot be modified.",
        });
        return;
      }

      res.status(400).json({
        success: false,
        message:
          "Parent category not found, inaccessible, or creates a circular relationship.",
      });
      return;
    }

    if (!result.category) {
      res.status(404).json({
        success: false,
        message: "Category not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Category updated successfully.",
      data: serializeCategory(result.category),
    });
  } catch (error) {
    console.error("Update category error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update category.",
    });
  }
}

// ---------------------------------------------
// DELETE CATEGORY
// DELETE /api/categories/:id
// ---------------------------------------------

export async function deleteCategory(
  req: Request,
  res: Response,
): Promise<void> {
  const categoryId = getCategoryId(req, res);

  if (!categoryId) {
    return;
  }

  try {
    const userId = req.auth!.id;

    const result = await withUserContext(userId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(categories)
        .where(
        and(
          eq(categories.id, categoryId),
          or(isNull(categories.userId), eq(categories.userId, userId)),
        ),
      )
        .limit(1);

      if (!existing) {
        return { error: "CATEGORY_NOT_FOUND" as const };
      }

      if (existing.userId === null) {
        return { error: "SYSTEM_CATEGORY_READ_ONLY" as const };
      }

      const [deleted] = await tx
        .delete(categories)
        .where(
          and(
            eq(categories.id, categoryId),
            eq(categories.userId, userId),
          ),
        )
        .returning();

      return { category: deleted ?? null };
    });

    if ("error" in result) {
      if (result.error === "CATEGORY_NOT_FOUND") {
        res.status(404).json({
          success: false,
          message: "Category not found.",
        });
        return;
      }

      res.status(403).json({
        success: false,
        message: "System categories cannot be deleted.",
      });
      return;
    }

    if (!result.category) {
      res.status(404).json({
        success: false,
        message: "Category not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Category deleted successfully.",
      data: serializeCategory(result.category),
    });
  } catch (error) {
    console.error("Delete category error:", error);

    res.status(500).json({
      success: false,
      message:
        "Failed to delete category. It may be referenced by existing records.",
    });
  }
}
