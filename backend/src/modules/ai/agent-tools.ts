import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, ilike, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { db } from "../../db/index.js";
import {
  budgets,
  categories,
  goals,
  knowledgeChunks,
  taxConfigs,
  transactions,
  userProfiles,
} from "../../db/schema/index.js";
import { calculateBudgetAmounts } from "../budgets/budget-calculations.js";
import { calculateGoalProjection, simulateGoalPlan } from "../planning/goal-calculations.js";
import { compareTaxRegimes } from "../planning/tax-calculations.js";
import { computeMonthlySpendForecast } from "../insights/forecast-calculations.js";
import { createEmbedding, type AiToolDefinition } from "./ai.service.js";
import { maskPiiForLlm } from "./pii-guard.js";

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface AgentChartSpec {
  type: "bar" | "line" | "pie";
  title: string;
  xKey: string;
  yKey: string;
  unit: "INR" | "minor";
  data: Array<Record<string, string | number>>;
}

export interface AgentPendingAction {
  actionId: string;
  kind: "create_budget" | "create_goal";
  status: "pending" | "confirmed" | "cancelled";
  summary: string;
  payload: Record<string, unknown>;
}

export interface ToolRunResult {
  output: Record<string, unknown>;
  chartSpec?: AgentChartSpec;
  pendingAction?: AgentPendingAction;
}

export const AGENT_TOOL_DEFINITIONS: AiToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "query_transactions",
      description: "Query and aggregate the authenticated user's transactions by date range, direction, category name, or merchant keyword.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string", description: "Start ISO date YYYY-MM-DD" },
          to: { type: "string", description: "End ISO date YYYY-MM-DD" },
          direction: { type: "string", enum: ["debit", "credit"] },
          categoryName: { type: "string" },
          merchantQuery: { type: "string" },
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_budget_status",
      description: "Get the user's monthly budgets vs actual spending for a given YYYY-MM-01 month.",
      parameters: {
        type: "object",
        properties: {
          month: { type: "string", description: "First day of month YYYY-MM-01" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "forecast_spend",
      description: "Forecast next-month overall spending using the user's historical spend series.",
      parameters: {
        type: "object",
        properties: {
          horizon: { type: "integer", minimum: 1, maximum: 3 },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "simulate_goal",
      description: "Run a what-if savings simulation on one of the user's savings goals.",
      parameters: {
        type: "object",
        properties: {
          goalName: { type: "string" },
          monthlySavingMinor: { type: "string", description: "Monthly saving amount in minor units (paise)" },
        },
        required: ["monthlySavingMinor"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "compare_tax_regimes",
      description: "Compare India Old vs New tax regime for the given salary and deductions using DB tax_configs.",
      parameters: {
        type: "object",
        properties: {
          fy: { type: "string", description: "Financial year like 2025-26" },
          grossSalaryMinor: { type: "string" },
          sec80CMinor: { type: "string" },
          sec80DMinor: { type: "string" },
          sec80CCD1BMinor: { type: "string" },
        },
        required: ["grossSalaryMinor"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_knowledge",
      description: "Search FinPilot's India personal finance & tax knowledge base (RAG).",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_create_budget",
      description: "Propose creating or updating a monthly budget. Always requires user confirmation before modifying the database.",
      parameters: {
        type: "object",
        properties: {
          categoryName: { type: "string", description: "Expense category name, or omit for overall budget" },
          limitMinor: { type: "string", description: "Positive integer limit in paise (100 paise = 1 INR)" },
          month: { type: "string", description: "First day of month YYYY-MM-01" },
        },
        required: ["limitMinor"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_create_goal",
      description: "Propose creating a new savings goal. Always requires user confirmation before modifying the database.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          targetMinor: { type: "string", description: "Positive integer target in paise" },
          deadline: { type: "string", description: "Future YYYY-MM-DD date" },
        },
        required: ["name", "targetMinor"],
      },
    },
  },
];

function currentMonthStart(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export async function runAgentTool(
  tx: DbTx,
  userId: string,
  toolName: string,
  rawArgs: unknown,
): Promise<ToolRunResult> {
  const args = (rawArgs && typeof rawArgs === "object" ? rawArgs : {}) as Record<string, unknown>;

  if (toolName === "query_transactions") {
    const parsed = z.object({
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      direction: z.enum(["debit", "credit"]).optional(),
      categoryName: z.string().trim().max(80).optional(),
      merchantQuery: z.string().trim().max(80).optional(),
      limit: z.coerce.number().int().min(1).max(50).default(20),
    }).safeParse(args);
    if (!parsed.success) return { output: { error: "Invalid query_transactions arguments." } };

    const conds = [eq(transactions.userId, userId), eq(transactions.isTransfer, false), isNull(transactions.deletedAt)];
    if (parsed.data.from) conds.push(gte(transactions.occurredAt, new Date(`${parsed.data.from}T00:00:00.000Z`)));
    if (parsed.data.to) conds.push(lte(transactions.occurredAt, new Date(`${parsed.data.to}T23:59:59.999Z`)));
    if (parsed.data.direction) conds.push(eq(transactions.direction, parsed.data.direction));
    if (parsed.data.merchantQuery) {
      conds.push(or(
        ilike(transactions.merchantName, `%${parsed.data.merchantQuery}%`),
        ilike(transactions.rawDescription, `%${parsed.data.merchantQuery}%`),
      )!);
    }

    let matchedCatId: string | null = null;
    if (parsed.data.categoryName) {
      const [cat] = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(
            or(isNull(categories.userId), eq(categories.userId, userId)),
            ilike(categories.name, `%${parsed.data.categoryName}%`),
          ),
        )
        .limit(1);
      if (cat) {
        matchedCatId = cat.id;
        conds.push(eq(transactions.categoryId, cat.id));
      }
    }

    const rows = await tx
      .select({
        occurredAt: transactions.occurredAt,
        amountMinor: transactions.amountMinor,
        direction: transactions.direction,
        currency: transactions.currency,
        merchantName: transactions.merchantName,
        rawDescription: transactions.rawDescription,
        categoryId: transactions.categoryId,
      })
      .from(transactions)
      .where(and(...conds))
      .orderBy(desc(transactions.occurredAt))
      .limit(200);

    const debitMinor = rows.filter((r) => r.direction === "debit").reduce((s, r) => s + r.amountMinor, 0n);
    const creditMinor = rows.filter((r) => r.direction === "credit").reduce((s, r) => s + r.amountMinor, 0n);

    const byMerchant = new Map<string, bigint>();
    for (const r of rows) {
      if (r.direction !== "debit") continue;
      const m = maskPiiForLlm(r.merchantName || r.rawDescription).slice(0, 40);
      byMerchant.set(m, (byMerchant.get(m) ?? 0n) + r.amountMinor);
    }
    const topMerchants = [...byMerchant.entries()]
      .sort((a, b) => (b[1] > a[1] ? 1 : -1))
      .slice(0, 6)
      .map(([merchant, totalMinor]) => ({ merchant, amountInr: Number(totalMinor) / 100 }));

    const chartSpec: AgentChartSpec | undefined = topMerchants.length > 0
      ? {
          type: "bar",
          title: "Top Merchants Spend (INR)",
          xKey: "merchant",
          yKey: "amountInr",
          unit: "INR",
          data: topMerchants,
        }
      : undefined;

    return {
      output: {
        matchedCount: rows.length,
        categoryFiltered: Boolean(matchedCatId),
        totalDebitMinor: debitMinor.toString(),
        totalCreditMinor: creditMinor.toString(),
        sampleTransactions: rows.slice(0, parsed.data.limit).map((r) => ({
          date: r.occurredAt.toISOString().slice(0, 10),
          direction: r.direction,
          amountMinor: r.amountMinor.toString(),
          currency: r.currency.trim(),
          merchant: maskPiiForLlm(r.merchantName || r.rawDescription),
        })),
      },
      ...(chartSpec ? { chartSpec } : {}),
    };
  }

  if (toolName === "get_budget_status") {
    const month = typeof args.month === "string" && /^\d{4}-\d{2}-01$/.test(args.month)
      ? args.month
      : currentMonthStart();
    const start = new Date(`${month}T00:00:00.000Z`);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);

    const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, userId)).limit(1);
    const currency = profile?.currency ?? "INR";
    const userBudgets = await tx.select().from(budgets).where(and(eq(budgets.userId, userId), eq(budgets.period, "monthly"), eq(budgets.month, month)));
    const catList = await tx
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .where(or(isNull(categories.userId), eq(categories.userId, userId)));
    const catNames = new Map(catList.map((c) => [c.id, c.name]));

    const monthTxns = await tx
      .select({ categoryId: transactions.categoryId, amountMinor: transactions.amountMinor })
      .from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.currency, currency), eq(transactions.direction, "debit"), eq(transactions.isTransfer, false), isNull(transactions.deletedAt), gte(transactions.occurredAt, start), lte(transactions.occurredAt, end)));

    const items = userBudgets.map((b) => {
      const spent = monthTxns
        .filter((t) => b.categoryId === null || t.categoryId === b.categoryId)
        .reduce((s, t) => s + t.amountMinor, 0n);
      const calc = calculateBudgetAmounts(b.limitMinor, spent, 0n);
      return {
        budgetId: b.id,
        categoryName: b.categoryId ? (catNames.get(b.categoryId) ?? "Category") : "Overall",
        limitMinor: b.limitMinor.toString(),
        spentMinor: spent.toString(),
        remainingMinor: calc.remainingMinor.toString(),
        percentageUsed: calc.percentageUsed,
        isExceeded: calc.isExceeded,
      };
    });

    const chartSpec: AgentChartSpec | undefined = items.length > 0
      ? {
          type: "bar",
          title: `Budget Usage (${month})`,
          xKey: "category",
          yKey: "spentInr",
          unit: "INR",
          data: items.slice(0, 8).map((i) => ({
            category: i.categoryName,
            spentInr: Number(i.spentMinor) / 100,
            limitInr: Number(i.limitMinor) / 100,
          })),
        }
      : undefined;

    return { output: { month, currency, count: items.length, budgets: items }, ...(chartSpec ? { chartSpec } : {}) };
  }

  if (toolName === "forecast_spend") {
    const horizon = typeof args.horizon === "number" && args.horizon >= 1 && args.horizon <= 3 ? Math.trunc(args.horizon) : 1;
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const rows = await tx
      .select({ amountMinor: transactions.amountMinor, occurredAt: transactions.occurredAt })
      .from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.direction, "debit"), eq(transactions.isTransfer, false), gte(transactions.occurredAt, start), lte(transactions.occurredAt, end), isNull(transactions.deletedAt)));

    const monthly = new Map<string, bigint>();
    for (const r of rows) {
      const m = `${r.occurredAt.getUTCFullYear()}-${String(r.occurredAt.getUTCMonth() + 1).padStart(2, "0")}-01`;
      monthly.set(m, (monthly.get(m) ?? 0n) + r.amountMinor);
    }
    const keys: string[] = [];
    for (let i = 12; i >= 1; i -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      keys.push(d.toISOString().slice(0, 10));
    }
    const hist = keys.map((k) => monthly.get(k) ?? 0n);
    const point = computeMonthlySpendForecast(hist, horizon);
    return {
      output: {
        horizonMonths: horizon,
        yhatMinor: point.yhatMinor.toString(),
        lowerMinor: point.lowerMinor.toString(),
        upperMinor: point.upperMinor.toString(),
        model: point.model,
        backtestMape: point.backtestMape,
      },
    };
  }

  if (toolName === "simulate_goal") {
    const monthlyStr = typeof args.monthlySavingMinor === "string" && /^\d{1,18}$/.test(args.monthlySavingMinor)
      ? args.monthlySavingMinor
      : null;
    if (!monthlyStr || BigInt(monthlyStr) <= 0n) return { output: { error: "Provide a positive monthlySavingMinor." } };
    const allGoals = await tx.select().from(goals).where(eq(goals.userId, userId)).orderBy(desc(goals.createdAt));
    if (!allGoals.length) return { output: { error: "No savings goals found for this user." } };

    const goalNameQuery = typeof args.goalName === "string" ? args.goalName.toLowerCase() : "";
    const targetGoal = (goalNameQuery
      ? allGoals.find((g) => g.name.toLowerCase().includes(goalNameQuery))
      : allGoals[0]) ?? allGoals[0]!;

    const sim = simulateGoalPlan({
      targetMinor: targetGoal.targetMinor,
      savedMinor: targetGoal.savedMinor,
      deadline: targetGoal.deadline,
      monthlySavingMinor: BigInt(monthlyStr),
    });
    const proj = calculateGoalProjection({
      targetMinor: targetGoal.targetMinor,
      savedMinor: targetGoal.savedMinor,
      deadline: targetGoal.deadline,
      recent3MonthsContributionTotalMinor: 0n,
    });
    return {
      output: { goalId: targetGoal.id, goalName: targetGoal.name, currentPace: proj.paceStatus, simulation: sim },
      chartSpec: {
        type: "line",
        title: `${targetGoal.name} Projected Growth (INR)`,
        xKey: "month",
        yKey: "projectedInr",
        unit: "INR",
        data: sim.trajectory.slice(0, 12).map((p) => ({
          month: p.month,
          projectedInr: Number(p.projectedSavedMinor) / 100,
        })),
      },
    };
  }

  if (toolName === "compare_tax_regimes") {
    const fy = typeof args.fy === "string" && /^20\d{2}-\d{2}$/.test(args.fy) ? args.fy : "2025-26";
    const gross = typeof args.grossSalaryMinor === "string" && /^\d{1,18}$/.test(args.grossSalaryMinor)
      ? args.grossSalaryMinor
      : null;
    if (!gross) return { output: { error: "Provide grossSalaryMinor in minor units." } };

    const cfgs = await tx.select().from(taxConfigs).where(eq(taxConfigs.fy, fy));
    const oldCfg = cfgs.find((c) => c.regime === "old")?.config;
    const newCfg = cfgs.find((c) => c.regime === "new")?.config;
    if (!oldCfg || !newCfg) return { output: { error: `Tax configs for FY ${fy} not found.` } };

    const comparison = compareTaxRegimes({
      grossSalaryMinor: gross,
      sec80CMinor: typeof args.sec80CMinor === "string" ? args.sec80CMinor : "0",
      sec80DMinor: typeof args.sec80DMinor === "string" ? args.sec80DMinor : "0",
      sec80CCD1BMinor: typeof args.sec80CCD1BMinor === "string" ? args.sec80CCD1BMinor : "0",
    }, oldCfg, newCfg);

    return { output: { fy, ...comparison } };
  }

  if (toolName === "search_knowledge") {
    const query = typeof args.query === "string" ? args.query.trim() : "";
    if (!query) return { output: { error: "Provide a search query." } };
    let chunks: Array<{ title: string; source: string; content: string }> = [];
    try {
      const emb = await createEmbedding(query, "RETRIEVAL_QUERY");
      if (emb) {
        const vectorLiteral = `[${emb.join(",")}]`;
        const res = await tx.execute(sql`SELECT title, source, content FROM public.knowledge_chunks WHERE embedding IS NOT NULL ORDER BY embedding <=> ${vectorLiteral}::vector LIMIT 4`);
        chunks = res.rows as typeof chunks;
      }
    } catch {
      // Fallback to keyword match if embedding endpoint unavailable
    }
    if (chunks.length === 0) {
      chunks = await tx
        .select({ title: knowledgeChunks.title, source: knowledgeChunks.source, content: knowledgeChunks.content })
        .from(knowledgeChunks)
        .where(or(ilike(knowledgeChunks.title, `%${query}%`), ilike(knowledgeChunks.content, `%${query}%`)))
        .limit(4);
    }
    return { output: { count: chunks.length, citations: chunks } };
  }

  if (toolName === "propose_create_budget") {
    const limitStr = typeof args.limitMinor === "string" && /^[1-9]\d{0,17}$/.test(args.limitMinor) ? args.limitMinor : null;
    if (!limitStr) return { output: { error: "limitMinor must be a positive integer string in paise." } };
    const month = typeof args.month === "string" && /^\d{4}-\d{2}-01$/.test(args.month) ? args.month : currentMonthStart();
    let categoryId: string | null = null;
    let categoryLabel = "Overall";
    if (typeof args.categoryName === "string" && args.categoryName.trim()) {
      const [cat] = await tx
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .where(and(eq(categories.kind, "expense"), ilike(categories.name, `%${args.categoryName.trim()}%`)))
        .limit(1);
      if (cat) {
        categoryId = cat.id;
        categoryLabel = cat.name;
      }
    }
    const actionId = randomUUID();
    const limitInr = (Number(limitStr) / 100).toLocaleString("en-IN");
    const pendingAction: AgentPendingAction = {
      actionId,
      kind: "create_budget",
      status: "pending",
      summary: `Create/update ${categoryLabel} monthly budget for ${month} with limit INR ${limitInr}`,
      payload: { categoryId, categoryName: categoryLabel, period: "monthly", month, limitMinor: limitStr },
    };
    return {
      output: { proposed: true, requiresConfirmation: true, actionId, summary: pendingAction.summary },
      pendingAction,
    };
  }

  if (toolName === "propose_create_goal") {
    const name = typeof args.name === "string" ? args.name.trim().slice(0, 120) : "";
    const targetStr = typeof args.targetMinor === "string" && /^[1-9]\d{0,17}$/.test(args.targetMinor) ? args.targetMinor : null;
    if (!name || !targetStr) return { output: { error: "Provide goal name and positive targetMinor." } };
    const deadline = typeof args.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.deadline) ? args.deadline : null;
    const actionId = randomUUID();
    const targetInr = (Number(targetStr) / 100).toLocaleString("en-IN");
    const pendingAction: AgentPendingAction = {
      actionId,
      kind: "create_goal",
      status: "pending",
      summary: `Create savings goal "${name}" for INR ${targetInr}${deadline ? ` by ${deadline}` : ""}`,
      payload: { name, targetMinor: targetStr, deadline },
    };
    return {
      output: { proposed: true, requiresConfirmation: true, actionId, summary: pendingAction.summary },
      pendingAction,
    };
  }

  return { output: { error: `Unknown tool: ${toolName}` } };
}

/** Execute a user-confirmed pending write action inside RLS transaction context. */
export async function executeConfirmedAction(
  tx: DbTx,
  userId: string,
  action: AgentPendingAction,
): Promise<Record<string, unknown>> {
  if (action.kind === "create_budget") {
    const categoryId = typeof action.payload.categoryId === "string" ? action.payload.categoryId : null;
    const month = typeof action.payload.month === "string" ? action.payload.month : currentMonthStart();
    const period = action.payload.period === "weekly" || action.payload.period === "yearly" ? action.payload.period : "monthly";
    const limitMinor = BigInt(String(action.payload.limitMinor));

    const existingCond = categoryId === null
      ? and(eq(budgets.userId, userId), eq(budgets.period, period), eq(budgets.month, month), isNull(budgets.categoryId))
      : and(eq(budgets.userId, userId), eq(budgets.period, period), eq(budgets.month, month), eq(budgets.categoryId, categoryId));
    const [existing] = await tx.select({ id: budgets.id }).from(budgets).where(existingCond).limit(1);
    if (existing) {
      const [updated] = await tx.update(budgets).set({ limitMinor }).where(eq(budgets.id, existing.id)).returning();
      return { action: "budget_updated", budget: { ...updated, limitMinor: updated?.limitMinor.toString() } };
    }
    const [created] = await tx.insert(budgets).values({ userId, categoryId, period, month, limitMinor, rollover: false, alertThresholds: [50, 80, 100] }).returning();
    return { action: "budget_created", budget: { ...created, limitMinor: created?.limitMinor.toString() } };
  }

  if (action.kind === "create_goal") {
    const name = String(action.payload.name);
    const targetMinor = BigInt(String(action.payload.targetMinor));
    const deadline = typeof action.payload.deadline === "string" ? action.payload.deadline : null;
    const [created] = await tx.insert(goals).values({ userId, name, targetMinor, savedMinor: 0n, deadline, status: "active" }).returning();
    return { action: "goal_created", goal: { ...created, targetMinor: created?.targetMinor.toString(), savedMinor: created?.savedMinor.toString() } };
  }

  throw new Error("UNSUPPORTED_ACTION_KIND");
}
