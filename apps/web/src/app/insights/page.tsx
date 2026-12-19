"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, AlertCircle, AlertTriangle, Download, LineChart as LineIcon, Sparkles } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, ProgressBar, Skeleton, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatMinor } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

const COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#8b5cf6", "#f43f5e", "#64748b"];

interface TrendsResponse {
  mom?: {
    expenseCurrentMinor: string;
    expensePreviousMinor: string;
    expenseDeltaPercent: number | null;
    incomeCurrentMinor: string;
    incomeDeltaPercent: number | null;
  };
  yoy?: {
    expenseDeltaPercent: number | null;
  };
  monthlySeries: Array<{
    month: string;
    incomeMinor: string;
    expenseMinor: string;
    netMinor: string;
  }>;
}

interface TopMerchantsResponse {
  topMerchants: Array<{ merchant: string; totalMinor: string; transactionCount: number }>;
  weekdayPattern: Array<{ day: string; totalMinor: string; transactionCount: number }>;
}

interface HealthScoreResponse {
  totalScore: number;
  grade: string;
  components: Array<{ key: string; label: string; score: number; maxScore: number; metricValue?: string | number | null }>;
}

interface AnomalyItem {
  id: string;
  type: string;
  severity: string;
  status: string;
  explanation?: { reason?: string; merchant?: string } | null;
  createdAt: string;
}

interface ForecastProjectionResponse {
  currency: string;
  month: string;
  spentSoFarMinor: string;
  upcomingRecurringBillsMinor: string;
  expectedSalaryMinor: string;
  projectedEndOfMonthSpendMinor: string;
  budgetLimitMinor: string | null;
  projectedOverBudgetMinor: string;
  isProjectedOverBudget: boolean;
  liquidBalanceMinor: string;
  projectedEndBalanceMinor: string;
  lowBalanceWarning: boolean;
}

interface SavedForecastRow {
  id: string;
  categoryId: string | null;
  targetMonth: string;
  yhatMinor: string;
  lowerMinor: string | null;
  upperMinor: string | null;
  model: string;
}

interface InsightRow {
  id: string;
  kind: string;
  title: string;
  body: string;
  createdAt: string;
}

export default function InsightsPage() {
  const queryClient = useQueryClient();
  const masked = useUiStore((s) => s.maskAmounts);
  const [tab, setTab] = useState<"analytics" | "anomalies" | "forecasts" | "health">("analytics");
  const [selectedMonth, setSelectedMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const monthFrom = `${selectedMonth}-01`;
  const [yNum, mNum] = selectedMonth.split("-").map(Number);
  const lastDay = yNum && mNum ? new Date(Date.UTC(yNum, mNum, 0)).getUTCDate() : 28;
  const monthTo = `${selectedMonth}-${String(lastDay).padStart(2, "0")}`;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "analytics" || t === "anomalies" || t === "forecasts" || t === "health") {
      setTab(t);
    }
  }, []);

  const trendsQ = useQuery({
    queryKey: ["insights-trends"],
    queryFn: () => apiFetch<{ data: TrendsResponse }>("/api/insights/trends"),
  });

  const breakdownQ = useQuery({
    queryKey: ["insights-breakdown", monthFrom, monthTo],
    queryFn: () =>
      apiFetch<{ data: { categories: Array<{ categoryName: string; expenseMinor: string; sharePercent: number }> } }>(
        `/api/insights/category-breakdown?from=${encodeURIComponent(monthFrom)}&to=${encodeURIComponent(monthTo)}`,
      ),
  });

  const heatmapQ = useQuery({
    queryKey: ["insights-heatmap"],
    queryFn: () =>
      apiFetch<{ data: { days: Array<{ date: string; expenseMinor: string; intensity: number; transactionCount: number }> } }>(
        "/api/insights/heatmap?days=90",
      ),
  });

  const merchantsQ = useQuery({
    queryKey: ["insights-merchants"],
    queryFn: () => apiFetch<{ data: TopMerchantsResponse }>("/api/insights/top-merchants"),
  });

  const healthQ = useQuery({
    queryKey: ["insights-health"],
    queryFn: () => apiFetch<{ data: HealthScoreResponse }>("/api/insights/health-score"),
  });

  const anomaliesQ = useQuery({
    queryKey: ["insights-anomalies"],
    queryFn: () => apiFetch<{ data: AnomalyItem[] }>("/api/insights/anomalies"),
  });

  const projectionQ = useQuery({
    queryKey: ["insights-forecast-projection"],
    queryFn: () => apiFetch<{ data: ForecastProjectionResponse }>("/api/insights/forecasts/projection"),
  });

  const forecastsListQ = useQuery({
    queryKey: ["insights-forecasts-list"],
    queryFn: () => apiFetch<{ data: SavedForecastRow[] }>("/api/insights/forecasts"),
  });

  const insightsListQ = useQuery({
    queryKey: ["insights-feed"],
    queryFn: () => apiFetch<{ data: InsightRow[] }>("/api/insights"),
  });

  const detectAnomalies = useMutation({
    mutationFn: () => apiFetch<{ data: { created: number } }>("/api/insights/anomalies/detect", { method: "POST" }),
    onSuccess: (res) => {
      setStatusNotice(`Anomaly scan complete: ${res.data.created} new alert(s) found.`);
      void queryClient.invalidateQueries({ queryKey: ["insights-anomalies"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const updateAnomaly = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "dismissed" | "confirmed" }) =>
      apiFetch(`/api/insights/anomalies/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, userFeedback: status === "dismissed" ? "Normal hai" : "Verified alert" }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["insights-anomalies"] }),
  });

  const generateForecast = useMutation({
    mutationFn: () =>
      apiFetch("/api/insights/forecasts/generate", {
        method: "POST",
        body: JSON.stringify({ horizon: 3, includeCategories: true }),
      }),
    onSuccess: () => {
      setStatusNotice("3-month spending forecast generated.");
      void queryClient.invalidateQueries({ queryKey: ["insights-forecast-projection"] });
      void queryClient.invalidateQueries({ queryKey: ["insights-forecasts-list"] });
    },
  });

  const generateAiInsights = useMutation({
    mutationFn: () => apiFetch<{ data: { generatedCount: number } }>("/api/insights/generate", { method: "POST" }),
    onSuccess: (res) => {
      setStatusNotice(`Insights refreshed (${res.data.generatedCount} new generated).`);
      void queryClient.invalidateQueries({ queryKey: ["insights-feed"] });
    },
  });

  const exportCsv = async () => {
    try {
      const csv = await apiFetch<string>("/api/insights/export/csv");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `finpilot-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : "Could not export CSV.");
    }
  };

  const trendChartData = (trendsQ.data?.data?.monthlySeries ?? []).map((m) => ({
    month: m.month.slice(0, 7),
    income: Math.round(Number(m.incomeMinor) / 100),
    expense: Math.round(Number(m.expenseMinor) / 100),
  }));

  const weekdayChartData = (merchantsQ.data?.data?.weekdayPattern ?? []).map((w) => ({
    weekday: w.day,
    total: Math.round(Number(w.totalMinor) / 100),
  }));

  const pieData = (breakdownQ.data?.data?.categories ?? []).map((s) => ({
    name: s.categoryName,
    value: Math.round(Number(s.expenseMinor) / 100),
  }));

  const overallForecastSeries = (forecastsListQ.data?.data ?? [])
    .filter((f) => f.categoryId === null)
    .sort((a, b) => a.targetMonth.localeCompare(b.targetMonth))
    .map((f) => ({
      month: f.targetMonth.slice(0, 7),
      predicted: Math.round(Number(f.yhatMinor) / 100),
      low: f.lowerMinor ? Math.round(Number(f.lowerMinor) / 100) : undefined,
      high: f.upperMinor ? Math.round(Number(f.upperMinor) / 100) : undefined,
    }));

  const topMerchants = merchantsQ.data?.data?.topMerchants ?? [];
  const mom = trendsQ.data?.data?.mom;
  const proj = projectionQ.data?.data;
  const health = healthQ.data?.data;

  const anyError =
    trendsQ.error || breakdownQ.error || merchantsQ.error || healthQ.error || anomaliesQ.error || projectionQ.error;

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Insights, Forecasts &amp; Anomalies</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Spending analytics, 90-day intensity heatmap, MAD anomaly triage, and cashflow forecasting.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={exportCsv}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            <Button onClick={() => generateAiInsights.mutate()} disabled={generateAiInsights.isPending}>
              <Sparkles className="h-4 w-4" /> Refresh AI Insights
            </Button>
          </div>
        </div>

        {statusNotice ? (
          <div className="flex items-center justify-between rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-sm text-indigo-300">
            <span>{statusNotice}</span>
            <button onClick={() => setStatusNotice(null)} className="text-xs underline">
              Dismiss
            </button>
          </div>
        ) : null}

        {anyError ? (
          <Card className="border-rose-500/30 bg-rose-500/10 flex items-center gap-2 text-sm text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{anyError instanceof Error ? anyError.message : "Some analytics failed to load."}</span>
          </Card>
        ) : null}

        <div className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3">
          {[
            { id: "analytics", label: "Analytics" },
            { id: "anomalies", label: `Anomalies (${(anomaliesQ.data?.data ?? []).filter((a) => a.status === "open").length})` },
            { id: "forecasts", label: "Forecasts" },
            { id: "health", label: `Health Score (${health?.totalScore ?? "—"})` },
          ].map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={tab === item.id ? "primary" : "secondary"}
              onClick={() => setTab(item.id as typeof tab)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        {tab === "analytics" ? (
          <div className="space-y-6">
            {mom ? (
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard
                  label="This Month Spend"
                  value={formatMinor(mom.expenseCurrentMinor, "INR", { masked })}
                  tone="expense"
                  sub={
                    mom.expenseDeltaPercent !== null
                      ? `${mom.expenseDeltaPercent >= 0 ? "+" : ""}${mom.expenseDeltaPercent.toFixed(1)}% vs last month`
                      : "First tracked month"
                  }
                />
                <StatCard
                  label="Last Month Spend"
                  value={formatMinor(mom.expensePreviousMinor, "INR", { masked })}
                />
                <StatCard
                  label="This Month Income"
                  value={formatMinor(mom.incomeCurrentMinor, "INR", { masked })}
                  tone="income"
                  sub={
                    mom.incomeDeltaPercent !== null
                      ? `${mom.incomeDeltaPercent >= 0 ? "+" : ""}${mom.incomeDeltaPercent.toFixed(1)}% vs last month`
                      : undefined
                  }
                />
              </div>
            ) : null}

            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="space-y-3">
                <h2 className="text-base font-semibold">Income vs Expense Trend</h2>
                <div className="h-64">
                  {trendChartData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={trendChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{ backgroundColor: "var(--surface-solid)", borderColor: "var(--border-strong)", borderRadius: 12, color: "var(--text)" }}
                          itemStyle={{ color: "var(--text)" }}
                          labelStyle={{ color: "var(--text-muted)", fontWeight: 600 }}
                          formatter={(val: number) => `₹${val.toLocaleString("en-IN")}`}
                        />
                        <Legend />
                        <Line type="monotone" dataKey="income" name="Income" stroke="#10b981" strokeWidth={2.5} />
                        <Line type="monotone" dataKey="expense" name="Expense" stroke="#f43f5e" strokeWidth={2.5} />
                      </LineChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                      No monthly series yet.
                    </div>
                  )}
                </div>
              </Card>

              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">Category Share ({selectedMonth})</h2>
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="fin-input h-8 px-2 text-xs"
                  />
                </div>
                <div className="h-64">
                  {pieData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
                          {pieData.map((_, i) => (
                            <Cell key={i} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{ backgroundColor: "var(--surface-solid)", borderColor: "var(--border-strong)", borderRadius: 12, color: "var(--text)" }}
                          itemStyle={{ color: "var(--text)" }}
                          labelStyle={{ color: "var(--text-muted)", fontWeight: 600 }}
                          formatter={(val: number) => `₹${val.toLocaleString("en-IN")}`}
                        />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                      No expense breakdown data for this month yet.
                    </div>
                  )}
                </div>
              </Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="space-y-3">
                <h2 className="text-base font-semibold">Day-of-Week Spend Pattern (90d)</h2>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={weekdayChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="weekday" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "var(--surface-solid)", borderColor: "var(--border-strong)", borderRadius: 12, color: "var(--text)" }}
                          itemStyle={{ color: "var(--text)" }}
                          labelStyle={{ color: "var(--text-muted)", fontWeight: 600 }}
                        formatter={(val: number) => `₹${val.toLocaleString("en-IN")}`}
                      />
                      <Bar dataKey="total" name="Total Spend" fill="#6366f1" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <Card className="space-y-3">
                <h2 className="text-base font-semibold">Top Merchants</h2>
                {topMerchants.length === 0 ? (
                  <p className="text-sm text-[var(--text-muted)]">No merchant debit data in the last 90 days.</p>
                ) : (
                  <div className="divide-y divide-[var(--border)]">
                    {topMerchants.slice(0, 6).map((m) => (
                      <div key={m.merchant} className="flex items-center justify-between py-2.5 text-sm">
                        <div className="min-w-0 pr-2">
                          <span className="font-medium truncate block">{m.merchant}</span>
                          <span className="text-xs text-[var(--text-muted)]">{m.transactionCount} transaction(s)</span>
                        </div>
                        <span className="font-semibold tabular-nums">{formatMinor(m.totalMinor, "INR", { masked })}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">90-Day Spending Intensity Heatmap</h2>
                <span className="text-xs text-[var(--text-muted)]">Hover a tile for exact daily debit</span>
              </div>
              {(heatmapQ.data?.data?.days ?? []).length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">No daily activity in the last 90 days.</p>
              ) : (
                <div className="grid grid-cols-15 gap-1.5 sm:grid-cols-[repeat(30,minmax(0,1fr))]">
                  {(heatmapQ.data?.data?.days ?? []).map((d) => {
                    const bg =
                      d.intensity === 0
                        ? "bg-[var(--surface-2)]"
                        : d.intensity === 1
                          ? "bg-indigo-500/30"
                          : d.intensity === 2
                            ? "bg-indigo-500/60"
                            : d.intensity === 3
                              ? "bg-amber-500/75"
                              : "bg-rose-500";
                    return (
                      <div
                        key={d.date}
                        title={`${d.date}: ${formatMinor(d.expenseMinor, "INR", { masked })} (${d.transactionCount} txns)`}
                        className={`aspect-square rounded-sm transition hover:scale-110 ${bg}`}
                      />
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        ) : null}

        {tab === "anomalies" ? (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                <h2 className="text-base font-semibold">Unusual Spend &amp; Duplicate Alerts</h2>
              </div>
              <Button size="sm" onClick={() => detectAnomalies.mutate()} disabled={detectAnomalies.isPending}>
                {detectAnomalies.isPending ? "Scanning..." : "Scan for Anomalies"}
              </Button>
            </div>
            {(anomaliesQ.data?.data ?? []).length === 0 ? (
              <EmptyState
                title="No anomalies detected"
                description="FinPilot watches for duplicate debits within 24h, new merchant spikes, and subscription price hikes."
              />
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {(anomaliesQ.data?.data ?? []).map((a) => (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={a.severity === "high" ? "expense" : "warning"}>{a.severity}</Badge>
                        <Badge variant="info">{a.type.replace(/_/g, " ")}</Badge>
                        <Badge variant={a.status === "dismissed" ? "neutral" : "info"}>{a.status}</Badge>
                        <span className="text-xs text-[var(--text-muted)]">{formatDateShort(a.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-sm">
                        {a.explanation?.reason || `Unusual ${a.type.replace(/_/g, " ")} activity detected.`}
                      </p>
                    </div>
                    {a.status === "open" ? (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => updateAnomaly.mutate({ id: a.id, status: "dismissed" })}
                        >
                          Normal hai (Dismiss)
                        </Button>
                        <Button size="sm" onClick={() => updateAnomaly.mutate({ id: a.id, status: "confirmed" })}>
                          Confirm Alert
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        ) : null}

        {tab === "forecasts" ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
                <LineIcon className="h-5 w-5 text-indigo-400" />
                <span>
                  Current Month Projection &amp; 3-Month Baseline (
                  <strong className="text-[var(--text)]">
                    {forecastsListQ.data?.data?.[0]?.model || "Run forecast to generate"}
                  </strong>
                  )
                </span>
              </div>
              <Button size="sm" onClick={() => generateForecast.mutate()} disabled={generateForecast.isPending}>
                {generateForecast.isPending ? "Generating..." : "Generate 3-Month Forecast"}
              </Button>
            </div>

            {proj ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Current Liquid Balance"
                  value={formatMinor(proj.liquidBalanceMinor, "INR", { masked })}
                  tone="primary"
                />
                <StatCard
                  label="Spent So Far"
                  value={formatMinor(proj.spentSoFarMinor, "INR", { masked })}
                  sub={`Upcoming bills: ${formatMinor(proj.upcomingRecurringBillsMinor, "INR", { masked })}`}
                />
                <StatCard
                  label="Projected Month-End Spend"
                  value={formatMinor(proj.projectedEndOfMonthSpendMinor, "INR", { masked })}
                  tone={proj.isProjectedOverBudget ? "expense" : "warning"}
                  sub={
                    proj.budgetLimitMinor
                      ? `Budget limit: ${formatMinor(proj.budgetLimitMinor, "INR", { masked })}`
                      : undefined
                  }
                />
                <StatCard
                  label="Projected Month-End Cash"
                  value={formatMinor(proj.projectedEndBalanceMinor, "INR", { masked })}
                  tone={proj.lowBalanceWarning ? "expense" : "income"}
                  sub={proj.lowBalanceWarning ? "Low-balance warning" : "Positive closing buffer"}
                />
              </div>
            ) : null}

            <Card className="space-y-3">
              <h2 className="text-base font-semibold">Next Months Predicted Spend (with Confidence Range)</h2>
              <div className="h-72">
                {overallForecastSeries.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={overallForecastSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "var(--surface-solid)", borderColor: "var(--border-strong)", borderRadius: 12, color: "var(--text)" }}
                          itemStyle={{ color: "var(--text)" }}
                          labelStyle={{ color: "var(--text-muted)", fontWeight: 600 }}
                        formatter={(val: number) => `₹${val.toLocaleString("en-IN")}`}
                      />
                      <Legend />
                      <Line type="monotone" dataKey="predicted" name="Predicted Spend" stroke="#6366f1" strokeWidth={2.5} />
                      <Line type="monotone" dataKey="high" name="Upper Bound" stroke="#f59e0b" strokeDasharray="4 4" />
                      <Line type="monotone" dataKey="low" name="Lower Bound" stroke="#10b981" strokeDasharray="4 4" />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                    Click &ldquo;Generate 3-Month Forecast&rdquo; above to compute multi-horizon spend predictions.
                  </div>
                )}
              </div>
            </Card>
          </div>
        ) : null}

        {tab === "health" ? (
          <div className="space-y-6">
            {healthQ.isLoading ? (
              <Skeleton className="h-44" />
            ) : health ? (
              <Card className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
                      <Activity className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">Financial Health Score</div>
                      <div className="text-3xl font-bold tabular-nums">{health.totalScore} / 100</div>
                    </div>
                  </div>
                  <Badge variant={health.totalScore >= 70 ? "income" : health.totalScore >= 45 ? "warning" : "expense"}>
                    {health.grade.replace(/_/g, " ")}
                  </Badge>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {health.components.map((c) => {
                    const pct = c.maxScore > 0 ? (c.score / c.maxScore) * 100 : 0;
                    return (
                      <div key={c.key} className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5">
                        <div className="flex items-center justify-between text-sm font-medium">
                          <span>{c.label}</span>
                          <span className="tabular-nums">
                            {c.score} / {c.maxScore}
                          </span>
                        </div>
                        <ProgressBar percent={pct} tone={pct >= 70 ? "income" : pct >= 40 ? "warning" : "expense"} />
                      </div>
                    );
                  })}
                </div>
              </Card>
            ) : null}

            <Card className="space-y-3">
              <h2 className="text-base font-semibold">Actionable AI Takeaways</h2>
              {(insightsListQ.data?.data ?? []).length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">
                  Click &ldquo;Refresh AI Insights&rdquo; above to scan spending spikes, category surges, and savings opportunities.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {(insightsListQ.data?.data ?? []).map((ins) => (
                    <div key={ins.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Badge variant="info">{ins.kind.replace(/_/g, " ")}</Badge>
                        <span className="text-xs text-[var(--text-muted)]">{formatDateShort(ins.createdAt)}</span>
                      </div>
                      <h3 className="font-semibold text-sm">{ins.title}</h3>
                      <p className="text-xs text-[var(--text-muted)] leading-relaxed">{ins.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
