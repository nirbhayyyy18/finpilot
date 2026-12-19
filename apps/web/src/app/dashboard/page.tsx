"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  Calendar,
  PiggyBank,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, ProgressBar, Skeleton, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatMinor } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

const CHART_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#a855f7", "#f43f5e", "#14b8a6"];

const TOOLTIP_STYLE = {
  backgroundColor: "var(--surface-solid)",
  borderColor: "var(--border-strong)",
  borderRadius: 12,
  color: "var(--text)",
  boxShadow: "0 12px 30px rgba(0,0,0,0.4)",
};

type PeriodPreset = "1m" | "3m" | "6m" | "1y" | "all";

function monthBounds(ym: string): { from: string; to: string } {
  const [yStr, mStr] = ym.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${ym}-01`,
    to: `${ym}-${String(lastDay).padStart(2, "0")}`,
  };
}

function presetRange(preset: PeriodPreset, selectedMonth: string): { from: string; to: string; label: string } {
  if (preset === "1m") {
    const { from, to } = monthBounds(selectedMonth);
    return { from, to, label: selectedMonth };
  }
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  if (preset === "all") {
    return { from: "2000-01-01", to: "2099-12-31", label: "All Time" };
  }
  const back = preset === "3m" ? 2 : preset === "6m" ? 5 : 11;
  const fromDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  return {
    from: fromDate.toISOString().slice(0, 10),
    to,
    label: preset === "3m" ? "3-Month" : preset === "6m" ? "6-Month" : "12-Month",
  };
}

export default function DashboardPage() {
  const { maskAmounts, setChatDrawerOpen } = useUiStore();
  const defaultMonth = new Date().toISOString().slice(0, 7);
  const [preset, setPreset] = useState<PeriodPreset>("1m");
  const [selectedMonth, setSelectedMonth] = useState<string>(defaultMonth);

  const range = useMemo(() => presetRange(preset, selectedMonth), [preset, selectedMonth]);

  // Selected period KPIs (default 1-month!)
  const overviewQuery = useQuery({
    queryKey: ["analytics", "overview", range.from, range.to],
    queryFn: () =>
      apiFetch<{
        data: {
          transactionCount: number;
          currencies: Array<{
            currency: string;
            incomeMinor: string;
            expenseMinor: string;
            netMinor: string;
            savingsRatePercent: number | null;
            netWorthMinor: string;
          }>;
          monthly: Array<{ month: string; incomeMinor: string; expenseMinor: string }>;
        };
      }>(`/api/insights/overview?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`),
  });

  // Always fetch multi-month cashflow history for the trend chart
  const trendChartQuery = useQuery({
    queryKey: ["analytics", "overview", "trend-all"],
    queryFn: () =>
      apiFetch<{
        data: {
          monthly: Array<{ month: string; incomeMinor: string; expenseMinor: string }>;
        };
      }>("/api/insights/overview?from=2000-01-01&to=2099-12-31"),
  });

  const breakdownQuery = useQuery({
    queryKey: ["analytics", "category-breakdown", range.from, range.to],
    queryFn: () =>
      apiFetch<{
        data: {
          categories: Array<{ categoryId: string | null; categoryName: string; expenseMinor: string; sharePercent: number }>;
        };
      }>(`/api/insights/category-breakdown?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`),
  });

  const netWorthQuery = useQuery({
    queryKey: ["net-worth"],
    queryFn: () => apiFetch<{ data: { netWorthMinor: string } }>("/api/insights/net-worth"),
  });

  const healthQuery = useQuery({
    queryKey: ["analytics", "health-score"],
    queryFn: () =>
      apiFetch<{
        data: {
          totalScore: number;
          grade: string;
          components: Array<{ key: string; label: string; score: number; maxScore: number }>;
        };
      }>("/api/insights/health-score"),
  });

  const projectionQuery = useQuery({
    queryKey: ["forecasts", "projection"],
    queryFn: () =>
      apiFetch<{
        data: {
          projectedEndOfMonthSpendMinor: string;
          budgetLimitMinor: string | null;
          projectedOverBudgetMinor: string;
          isProjectedOverBudget: boolean;
        };
      }>("/api/insights/forecasts/projection"),
  });

  const budgetsQuery = useQuery({
    queryKey: ["budgets", "current", selectedMonth],
    queryFn: () =>
      apiFetch<{ data: Array<{ id: string; categoryId: string | null; month: string; limitMinor: string }> }>(
        `/api/budgets?period=monthly&month=${encodeURIComponent(`${selectedMonth}-01`)}`,
      ),
  });

  const insightsQuery = useQuery({
    queryKey: ["insights", "list"],
    queryFn: () => apiFetch<{ data: Array<{ id: string; kind: string; title: string; body: string }> }>("/api/insights"),
  });

  const txnsQuery = useQuery({
    queryKey: ["transactions", "recent"],
    queryFn: () =>
      apiFetch<{
        data: Array<{
          id: string;
          occurredAt: string;
          amountMinor: string;
          direction: "debit" | "credit";
          currency: string;
          merchantName: string | null;
          rawDescription: string;
          needsReview: boolean;
        }>;
      }>("/api/transactions?page=1&pageSize=8"),
  });

  const reviewQuery = useQuery({
    queryKey: ["transactions", "needs-review-count"],
    queryFn: () => apiFetch<{ pagination?: { total: number } }>("/api/transactions?needsReview=true&pageSize=1"),
  });

  const primary = overviewQuery.data?.data?.currencies?.[0];
  const latestTxnMonth = txnsQuery.data?.data?.[0]?.occurredAt?.slice(0, 7) ?? null;
  const showJumpToLatestMonth =
    preset === "1m" &&
    overviewQuery.isFetched &&
    (overviewQuery.data?.data?.transactionCount ?? 0) === 0 &&
    latestTxnMonth &&
    latestTxnMonth !== selectedMonth;

  const cashFlowChartData = (trendChartQuery.data?.data?.monthly ?? []).slice(-12).map((m) => ({
    month: m.month.slice(0, 7),
    income: Number(m.incomeMinor) / 100,
    expense: Number(m.expenseMinor) / 100,
  }));

  const pieData = (breakdownQuery.data?.data?.categories ?? []).map((c) => ({
    name: c.categoryName,
    value: Number(c.expenseMinor) / 100,
  }));

  const proj = projectionQuery.data?.data;
  const needsReviewCount = reviewQuery.data?.pagination?.total ?? 0;
  const periodTitle = preset === "1m" ? selectedMonth : range.label;

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Financial Overview</h1>
            <p className="text-sm text-[var(--text-muted)]">
              1-month default cash flow, net worth, health score, and live projections
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 text-xs">
              {(["1m", "3m", "6m", "1y", "all"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPreset(p)}
                  className={`rounded-lg px-2.5 py-1 font-medium uppercase transition ${
                    preset === p
                      ? "bg-indigo-600 text-white"
                      : "text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            {preset === "1m" ? (
              <div className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 h-8">
                <Calendar className="h-3.5 w-3.5 text-indigo-400" />
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-transparent text-xs outline-none"
                />
              </div>
            ) : null}
            {needsReviewCount > 0 ? (
              <Link href="/transactions?tab=review">
                <Button variant="secondary" size="sm">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  Needs Review ({needsReviewCount})
                </Button>
              </Link>
            ) : null}
            <Link href="/import">
              <Button size="sm">Import Statement</Button>
            </Link>
          </div>
        </div>

        {showJumpToLatestMonth ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-4 py-3 text-sm">
            <span className="text-indigo-200">
              No transactions found in <strong>{selectedMonth}</strong>. Your latest statement activity is in{" "}
              <strong>{latestTxnMonth}</strong>.
            </span>
            <Button size="sm" onClick={() => setSelectedMonth(latestTxnMonth)}>
              Switch to {latestTxnMonth}
            </Button>
          </div>
        ) : null}

        {/* Month-end Projection Banner */}
        {proj?.isProjectedOverBudget ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
            <div className="flex items-center gap-2 text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                At this pace, your month-end spending may exceed your budget by{" "}
                <strong className="tabular-nums">
                  {formatMinor(proj.projectedOverBudgetMinor, "INR", { masked: maskAmounts })}
                </strong>
                .
              </span>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setChatDrawerOpen(true)}>
              <Bot className="h-3.5 w-3.5" />
              Ask AI why
            </Button>
          </div>
        ) : null}

        {/* Top 4 Stat Cards */}
        {overviewQuery.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Net Worth"
              value={formatMinor(netWorthQuery.data?.data?.netWorthMinor ?? primary?.netWorthMinor ?? "0", primary?.currency ?? "INR", { masked: maskAmounts })}
              sub="Accounts + assets - liabilities"
              tone="primary"
              icon={<Wallet className="h-4 w-4 text-indigo-400" />}
            />
            <StatCard
              label={`${periodTitle} Income`}
              value={formatMinor(primary?.incomeMinor ?? "0", primary?.currency ?? "INR", { masked: maskAmounts, showPlus: true })}
              sub="Excludes own transfers"
              tone="income"
              icon={<ArrowUpRight className="h-4 w-4 text-emerald-400" />}
            />
            <StatCard
              label={`${periodTitle} Expenses`}
              value={formatMinor(primary?.expenseMinor ?? "0", primary?.currency ?? "INR", { masked: maskAmounts })}
              sub="Variable + bills + subscriptions"
              tone="expense"
              icon={<ArrowDownRight className="h-4 w-4 text-rose-400" />}
            />
            <StatCard
              label="Savings Rate"
              value={primary?.savingsRatePercent !== null && primary?.savingsRatePercent !== undefined ? `${primary.savingsRatePercent.toFixed(1)}%` : "—"}
              sub={`Period: ${periodTitle} (Target >= 20%)`}
              tone="income"
              icon={<PiggyBank className="h-4 w-4 text-emerald-400" />}
            />
          </div>
        )}

        {/* Charts Row: Cash Flow + Health Score */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold">Monthly Income vs Expenses Trend</h2>
              <Link href="/insights" className="text-xs text-indigo-400 hover:underline">Full analytics &rarr;</Link>
            </div>
            <div className="h-64 w-full">
              {cashFlowChartData.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                  No cash-flow data yet. Import a statement or load sample data.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={cashFlowChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="month" stroke="var(--text-muted)" fontSize={12} />
                    <YAxis stroke="var(--text-muted)" fontSize={12} />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      itemStyle={{ color: "var(--text)" }}
                      labelStyle={{ color: "var(--text-muted)", fontWeight: 600 }}
                      formatter={(value: number) => `₹${Number(value).toLocaleString("en-IN")}`}
                    />
                    <Area type="monotone" dataKey="income" name="Income (₹)" stroke="#10b981" fill="#10b981" fillOpacity={0.18} />
                    <Area type="monotone" dataKey="expense" name="Expense (₹)" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.18} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </Card>

          <Card className="flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Financial Health Score</h2>
                <Badge variant={healthQuery.data?.data && healthQuery.data.data.totalScore >= 70 ? "income" : "warning"}>
                  {healthQuery.data?.data?.grade?.replace("_", " ") ?? "—"}
                </Badge>
              </div>
              <div className="mt-4 flex items-baseline gap-2">
                <span className="text-4xl font-extrabold tabular-nums text-indigo-400">
                  {healthQuery.data?.data?.totalScore ?? "—"}
                </span>
                <span className="text-sm text-[var(--text-muted)]">/ 100</span>
              </div>
              <div className="mt-4 space-y-2.5">
                {(healthQuery.data?.data?.components ?? []).map((comp) => (
                  <div key={comp.key} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--text-muted)]">{comp.label}</span>
                      <span className="tabular-nums font-medium">{comp.score} / {comp.maxScore}</span>
                    </div>
                    <ProgressBar percent={(comp.score / comp.maxScore) * 100} />
                  </div>
                ))}
              </div>
            </div>
            <Link href="/insights?tab=health" className="mt-4 text-xs text-indigo-400 hover:underline">
              View formula & tips &rarr;
            </Link>
          </Card>
        </div>

        {/* Category Donut + Insights + Budgets */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <h2 className="mb-3 font-semibold">{periodTitle} Spend by Category</h2>
            <div className="h-52 w-full">
              {pieData.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">No expenses in {periodTitle}</div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={2}>
                      {pieData.map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      itemStyle={{ color: "var(--text)" }}
                      labelStyle={{ color: "var(--text-muted)", fontWeight: 600 }}
                      formatter={(value: number) => `₹${Number(value).toLocaleString("en-IN")}`}
                    />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
            {pieData.length > 0 ? (
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                {pieData.slice(0, 6).map((item, idx) => (
                  <div key={item.name} className="flex items-center justify-between gap-1.5 truncate">
                    <span className="flex items-center gap-1.5 truncate text-[var(--text-muted)]">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span className="tabular-nums font-medium">
                      {maskAmounts ? "••••" : `₹${Math.round(item.value).toLocaleString("en-IN")}`}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </Card>

          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">AI & Rule Insights</h2>
              <Link href="/insights" className="text-xs text-indigo-400 hover:underline">See all</Link>
            </div>
            <div className="space-y-3">
              {(insightsQuery.data?.data ?? []).slice(0, 3).map((ins) => (
                <div key={ins.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-400">
                    <TrendingUp className="h-3.5 w-3.5" />
                    <span>{ins.title}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">{ins.body}</p>
                </div>
              ))}
              {(insightsQuery.data?.data?.length ?? 0) === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">Run Insight Scan on the Insights page to generate recommendations.</p>
              ) : null}
            </div>
          </Card>

          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Budgets ({selectedMonth})</h2>
              <Link href="/budgets" className="text-xs text-indigo-400 hover:underline">Manage</Link>
            </div>
            <div className="space-y-3">
              {(budgetsQuery.data?.data ?? []).slice(0, 4).map((b) => (
                <div key={b.id} className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs">
                  <span className="font-medium">{b.month}</span>
                  <span className="tabular-nums font-semibold">
                    Limit: {formatMinor(b.limitMinor, "INR", { masked: maskAmounts })}
                  </span>
                </div>
              ))}
              {(budgetsQuery.data?.data?.length ?? 0) === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">No budgets set for {selectedMonth}.</p>
              ) : null}
            </div>
          </Card>
        </div>

        {/* Recent Transactions */}
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Recent Transactions</h2>
            <Link href="/transactions" className="text-xs text-indigo-400 hover:underline">View all &rarr;</Link>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {(txnsQuery.data?.data ?? []).map((t) => (
              <div key={t.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-medium truncate">
                    <span>{t.merchantName || t.rawDescription}</span>
                    {t.needsReview ? <Badge variant="warning">Needs Review</Badge> : null}
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">{formatDateShort(t.occurredAt)}</div>
                </div>
                <div
                  className={`tabular-nums font-semibold ${
                    t.direction === "credit" ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {formatMinor(t.amountMinor, t.currency, {
                    masked: maskAmounts,
                    showPlus: t.direction === "credit",
                  })}
                </div>
              </div>
            ))}
            {(txnsQuery.data?.data?.length ?? 0) === 0 ? (
              <p className="py-4 text-sm text-[var(--text-muted)]">No transactions yet.</p>
            ) : null}
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
