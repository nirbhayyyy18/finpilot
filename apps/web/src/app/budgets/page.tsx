"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Copy, Plus, Sparkles, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, ProgressBar, Skeleton, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatMinor, majorToMinorString } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

interface CategoryItem {
  id: string;
  name: string;
  kind: "income" | "expense";
}

interface BudgetRow {
  id: string;
  categoryId: string | null;
  period: string;
  month: string;
  limitMinor: string;
  rollover: boolean;
  alertThresholds: number[];
}

interface BudgetProgress {
  budget: BudgetRow;
  limitMinor: string;
  rolloverMinor: string;
  effectiveLimitMinor: string;
  spentMinor: string;
  remainingMinor: string;
  exceededMinor: string;
  percentageUsed: number;
  isExceeded: boolean;
  idealTodayMinor?: string;
  projectedMinor?: string;
  isOverPace?: boolean;
  elapsedDays?: number;
  totalDays?: number;
}

interface BudgetSuggestion {
  categoryId: string;
  categoryName: string;
  suggestedLimitMinor: string;
  currentLimitMinor: string | null;
  deltaMinor: string | null;
}

interface SuggestResponse {
  targetMonth: string;
  suggestedOverallMinor: string;
  fiftyThirtyTwenty?: {
    needs50Minor: string;
    wants30Minor: string;
    savings20Minor: string;
  } | null;
  suggestions: BudgetSuggestion[];
}

function getCurrentMonthIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
}

export default function BudgetsPage() {
  const queryClient = useQueryClient();
  const masked = useUiStore((s) => s.maskAmounts);
  const [month, setMonth] = useState<string>(getCurrentMonthIso());
  const [showCreate, setShowCreate] = useState(false);
  const [categoryId, setCategoryId] = useState<string>("");
  const [limitRupees, setLimitRupees] = useState<string>("5000");
  const [rollover, setRollover] = useState<boolean>(false);
  const [suggestionResult, setSuggestionResult] = useState<SuggestResponse | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const categoriesQ = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ data: CategoryItem[] }>("/api/categories"),
  });

  const budgetsQ = useQuery({
    queryKey: ["budgets", month],
    queryFn: () => apiFetch<{ data: BudgetRow[] }>(`/api/budgets?period=monthly&month=${encodeURIComponent(month)}`),
  });

  const historyQ = useQuery({
    queryKey: ["budgets-history"],
    queryFn: () => apiFetch<{ data: BudgetRow[] }>("/api/budgets/history"),
  });

  const progressQ = useQuery({
    queryKey: ["budgets-progress", month, budgetsQ.data?.data.map((b) => b.id).join(",")],
    enabled: Boolean(budgetsQ.data?.data.length),
    queryFn: async () => {
      const list = budgetsQ.data?.data ?? [];
      return Promise.all(
        list.map((b) => apiFetch<{ data: BudgetProgress }>(`/api/budgets/${b.id}/progress`).then((r) => r.data)),
      );
    },
  });

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categoriesQ.data?.data ?? []) map.set(c.id, c.name);
    return map;
  }, [categoriesQ.data]);

  const expenseCategories = useMemo(
    () => (categoriesQ.data?.data ?? []).filter((c) => c.kind === "expense"),
    [categoriesQ.data],
  );

  const upsertBudget = async (payload: {
    categoryId: string | null;
    period: string;
    month: string;
    limitMinor: string;
    rollover: boolean;
  }) => {
    const existing = (budgetsQ.data?.data ?? []).find(
      (b) => (b.categoryId ?? null) === payload.categoryId && b.month === payload.month,
    );
    if (existing) {
      return apiFetch(`/api/budgets/${existing.id}`, {
        method: "PATCH",
        body: JSON.stringify({ limitMinor: payload.limitMinor, rollover: payload.rollover }),
      });
    }
    return apiFetch("/api/budgets", { method: "POST", body: JSON.stringify(payload) });
  };

  const createBudget = useMutation({
    mutationFn: upsertBudget,
    onSuccess: () => {
      setShowCreate(false);
      setErrorMsg(null);
      setFeedback("Budget saved.");
      void queryClient.invalidateQueries({ queryKey: ["budgets"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not save budget."),
  });

  const deleteBudget = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/budgets/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setFeedback("Budget deleted.");
      void queryClient.invalidateQueries({ queryKey: ["budgets"] });
    },
  });

  const copyPrevious = useMutation({
    mutationFn: () =>
      apiFetch<{ message?: string; data: { copied: number; skipped: number } }>("/api/budgets/copy-previous", {
        method: "POST",
        body: JSON.stringify({ period: "monthly", month }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setFeedback(res.message || `Copied ${res.data.copied} budget(s) (${res.data.skipped} skipped).`);
      void queryClient.invalidateQueries({ queryKey: ["budgets"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not copy previous budgets."),
  });

  const suggestBudgets = useMutation({
    mutationFn: () =>
      apiFetch<{ data: SuggestResponse }>("/api/budgets/suggest", {
        method: "POST",
        body: JSON.stringify({ month, lookbackMonths: 3 }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setSuggestionResult(res.data);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not generate suggestions."),
  });

  const applySuggestions = async () => {
    if (!suggestionResult) return;
    try {
      for (const s of suggestionResult.suggestions) {
        await upsertBudget({
          categoryId: s.categoryId,
          period: "monthly",
          month,
          limitMinor: s.suggestedLimitMinor,
          rollover: false,
        });
      }
      setSuggestionResult(null);
      setFeedback("Applied budget suggestions for the selected month.");
      void queryClient.invalidateQueries({ queryKey: ["budgets"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not apply all budget suggestions.");
    }
  };

  const progressRows = progressQ.data ?? [];
  const totalLimitMinor = progressRows.reduce((sum, p) => sum + BigInt(p.effectiveLimitMinor), 0n);
  const totalSpentMinor = progressRows.reduce((sum, p) => sum + BigInt(p.spentMinor), 0n);
  const overPaceCount = progressRows.filter((p) => p.isOverPace || p.isExceeded).length;

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Monthly Budgets</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Track category limits, daily pace markers, rollover carry-forwards, and AI suggestions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={month.slice(0, 7)}
              onChange={(e) => setMonth(`${e.target.value}-01`)}
              className="fin-input h-9 px-3 text-sm"
            />
            <Button variant="secondary" onClick={() => copyPrevious.mutate()} disabled={copyPrevious.isPending}>
              <Copy className="h-4 w-4" />
              Copy Previous Month
            </Button>
            <Button variant="secondary" onClick={() => suggestBudgets.mutate()} disabled={suggestBudgets.isPending}>
              <Sparkles className="h-4 w-4 text-indigo-400" />
              {suggestBudgets.isPending ? "Analyzing..." : "Suggest Budgets"}
            </Button>
            <Button onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-4 w-4" /> New Budget
            </Button>
          </div>
        </div>

        {feedback ? (
          <div className="flex items-center justify-between rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-sm text-indigo-300">
            <span>{feedback}</span>
            <button onClick={() => setFeedback(null)} className="text-xs underline">
              Dismiss
            </button>
          </div>
        ) : null}

        {errorMsg ? (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Total Effective Budget"
            value={formatMinor(totalLimitMinor, "INR", { masked })}
            sub={`For ${month.slice(0, 7)}`}
          />
          <StatCard
            label="Total Spent So Far"
            value={formatMinor(totalSpentMinor, "INR", { masked })}
            tone={totalSpentMinor > totalLimitMinor && totalLimitMinor > 0n ? "expense" : "neutral"}
          />
          <StatCard
            label="Categories Over Pace"
            value={String(overPaceCount)}
            tone={overPaceCount > 0 ? "warning" : "income"}
            sub={overPaceCount === 0 ? "All tracked budgets on pace" : "Needs attention before month-end"}
          />
        </div>

        {showCreate ? (
          <Card className="space-y-4">
            <h2 className="text-base font-semibold">Create or Update Monthly Budget</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Category</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="fin-input h-9 w-full px-3 text-sm"
                >
                  <option value="">Overall Budget (All Categories)</option>
                  {expenseCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Limit (₹)</label>
                <input
                  type="number"
                  min={1}
                  value={limitRupees}
                  onChange={(e) => setLimitRupees(e.target.value)}
                  className="fin-input h-9 w-full px-3 text-sm"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={rollover} onChange={(e) => setRollover(e.target.checked)} />
                  Enable Rollover
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button
                disabled={createBudget.isPending}
                onClick={() =>
                  createBudget.mutate({
                    categoryId: categoryId || null,
                    period: "monthly",
                    month,
                    limitMinor: majorToMinorString(limitRupees),
                    rollover,
                  })
                }
              >
                {createBudget.isPending ? "Saving..." : "Save Budget"}
              </Button>
            </div>
          </Card>
        ) : null}

        {suggestionResult ? (
          <Card className="space-y-4 border-indigo-500/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">AI Budget Suggestions (3-Month Lookback)</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Recommended overall cap: {formatMinor(suggestionResult.suggestedOverallMinor, "INR", { masked })}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setSuggestionResult(null)}>
                  Close
                </Button>
                <Button onClick={() => void applySuggestions()}>Apply All Suggestions</Button>
              </div>
            </div>
            {suggestionResult.fiftyThirtyTwenty ? (
              <div className="grid gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <div className="text-[var(--text-muted)]">50% Needs Target</div>
                  <div className="text-sm font-semibold">
                    {formatMinor(suggestionResult.fiftyThirtyTwenty.needs50Minor, "INR", { masked })}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <div className="text-[var(--text-muted)]">30% Wants Target</div>
                  <div className="text-sm font-semibold">
                    {formatMinor(suggestionResult.fiftyThirtyTwenty.wants30Minor, "INR", { masked })}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <div className="text-[var(--text-muted)]">20% Savings Target</div>
                  <div className="text-sm font-semibold text-emerald-400">
                    {formatMinor(suggestionResult.fiftyThirtyTwenty.savings20Minor, "INR", { masked })}
                  </div>
                </div>
              </div>
            ) : null}
            <div className="divide-y divide-[var(--border)]">
              {suggestionResult.suggestions.map((s) => (
                <div key={s.categoryId} className="flex items-center justify-between py-2 text-sm">
                  <span>{s.categoryName}</span>
                  <div className="flex items-center gap-4 tabular-nums">
                    <span className="text-xs text-[var(--text-muted)]">
                      Current: {s.currentLimitMinor ? formatMinor(s.currentLimitMinor, "INR", { masked }) : "None"}
                    </span>
                    <span className="font-semibold text-indigo-400">
                      Suggested: {formatMinor(s.suggestedLimitMinor, "INR", { masked })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ) : null}

        {budgetsQ.isLoading || progressQ.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-36" />
            <Skeleton className="h-36" />
          </div>
        ) : progressRows.length === 0 ? (
          <EmptyState
            title="No budgets set for this month"
            description="Create a category budget, copy last month's limits, or generate recommendations from your past spending."
            action={
              <Button onClick={() => suggestBudgets.mutate()}>
                <Sparkles className="h-4 w-4" /> Suggest Budgets
              </Button>
            }
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {progressRows.map((p) => {
              const name = p.budget.categoryId
                ? categoryMap.get(p.budget.categoryId) || "Category"
                : "Overall Monthly Budget";
              const pacePercent =
                p.elapsedDays && p.totalDays ? Math.round((p.elapsedDays / p.totalDays) * 100) : undefined;
              const tone = p.isExceeded
                ? "expense"
                : p.isOverPace || p.percentageUsed >= 80
                  ? "warning"
                  : "income";

              return (
                <Card key={p.budget.id} interactive className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold">{name}</h3>
                        {p.budget.rollover ? <Badge variant="info">Rollover</Badge> : null}
                        {p.isExceeded ? (
                          <Badge variant="expense">Exceeded</Badge>
                        ) : p.isOverPace ? (
                          <Badge variant="warning">Over Pace</Badge>
                        ) : (
                          <Badge variant="income">On Track</Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {formatMinor(p.spentMinor, "INR", { masked })} spent of{" "}
                        {formatMinor(p.effectiveLimitMinor, "INR", { masked })}
                        {BigInt(p.rolloverMinor) > 0n
                          ? ` (incl. ${formatMinor(p.rolloverMinor, "INR", { masked })} rollover)`
                          : ""}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => deleteBudget.mutate(p.budget.id)}
                      title="Delete budget"
                    >
                      <Trash2 className="h-4 w-4 text-rose-400" />
                    </Button>
                  </div>

                  <ProgressBar percent={p.percentageUsed} tone={tone} pacePercent={pacePercent} />

                  <div className="flex flex-wrap items-center justify-between text-xs text-[var(--text-muted)] tabular-nums">
                    <span>{p.percentageUsed.toFixed(0)}% used</span>
                    {p.projectedMinor ? (
                      <span>Projected month-end: {formatMinor(p.projectedMinor, "INR", { masked })}</span>
                    ) : null}
                    <span>
                      {p.isExceeded
                        ? `Over by ${formatMinor(p.exceededMinor, "INR", { masked })}`
                        : `${formatMinor(p.remainingMinor, "INR", { masked })} left`}
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        {(historyQ.data?.data ?? []).length > 0 ? (
          <Card className="space-y-3">
            <h2 className="text-base font-semibold">Previous Months Archive</h2>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {(historyQ.data?.data ?? []).slice(0, 6).map((b) => (
                <div key={b.id} className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm">
                  <div>
                    <div className="font-medium">
                      {b.categoryId ? categoryMap.get(b.categoryId) || "Category" : "Overall"}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">{b.month.slice(0, 7)}</div>
                  </div>
                  <div className="font-semibold tabular-nums">{formatMinor(b.limitMinor, "INR", { masked })}</div>
                </div>
              ))}
            </div>
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}
