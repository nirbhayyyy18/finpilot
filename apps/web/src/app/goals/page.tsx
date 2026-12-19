"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, MinusCircle, Plus, PlusCircle, ShieldCheck, Trash2 } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, ProgressBar, Skeleton } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatMinor, majorToMinorString } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

interface GoalItem {
  id: string;
  name: string;
  targetMinor: string;
  savedMinor: string;
  deadline: string | null;
  status: string;
  projection?: {
    remainingMinor: string;
    progressPercent: number;
    monthsLeft: number | null;
    requiredMonthlyMinor: string | null;
    avgMonthlyContributionMinor: string;
    projectedCompletionDate: string | null;
    paceStatus: string;
    behindByMonthlyMinor: string | null;
  };
}

interface EmergencyFundData {
  liquidBalanceMinor: string;
  avgMonthlyExpenseMinor: string;
  monthsCovered: number;
  recommendedTargetMinor: string;
  shortfallMinor: string;
}

interface SimulationData {
  monthsToTarget: number;
  projectedCompletionDate: string | null;
  willMeetDeadline: boolean | null;
  trajectory: Array<{ month: number; projectedSavedMinor: string }>;
}

export default function GoalsPage() {
  const queryClient = useQueryClient();
  const masked = useUiStore((s) => s.maskAmounts);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [targetRupees, setTargetRupees] = useState("100000");
  const [deadline, setDeadline] = useState("");
  const [activeGoalId, setActiveGoalId] = useState<string>("");
  const [contribRupees, setContribRupees] = useState<string>("5000");
  const [simMonthlyRupees, setSimMonthlyRupees] = useState<number>(10000);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const goalsQ = useQuery({
    queryKey: ["goals"],
    queryFn: () => apiFetch<{ data: GoalItem[] }>("/api/planning/goals"),
  });

  const emergencyQ = useQuery({
    queryKey: ["emergency-fund"],
    queryFn: () => apiFetch<{ data: EmergencyFundData }>("/api/planning/goals/emergency-fund"),
  });

  const goals = goalsQ.data?.data ?? [];
  const selectedGoal = goals.find((g) => g.id === activeGoalId) ?? goals[0] ?? null;

  const simQ = useQuery({
    queryKey: ["goal-sim", selectedGoal?.id, simMonthlyRupees],
    enabled: Boolean(selectedGoal?.id),
    queryFn: () =>
      apiFetch<{ data: SimulationData }>(`/api/planning/goals/${selectedGoal!.id}/simulate`, {
        method: "POST",
        body: JSON.stringify({ monthlySavingMinor: majorToMinorString(simMonthlyRupees) }),
      }),
  });

  const createGoal = useMutation({
    mutationFn: () =>
      apiFetch("/api/planning/goals", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          targetMinor: majorToMinorString(targetRupees),
          deadline: deadline || undefined,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setShowCreate(false);
      setName("");
      setNotice("Goal created.");
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Unable to create goal."),
  });

  const contributeGoal = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/planning/goals/${id}/contributions`, {
        method: "POST",
        body: JSON.stringify({
          amountMinor: majorToMinorString(contribRupees),
          occurredAt: new Date().toISOString().slice(0, 10),
        }),
      }),
    onSuccess: () => {
      setNotice("Contribution added toward your goal!");
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
      void queryClient.invalidateQueries({ queryKey: ["goal-sim"] });
    },
  });

  const withdrawGoal = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/planning/goals/${id}/withdraw`, {
        method: "POST",
        body: JSON.stringify({ amountMinor: majorToMinorString(contribRupees) }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice("Goal withdrawal recorded.");
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
      void queryClient.invalidateQueries({ queryKey: ["goal-sim"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Unable to withdraw from goal."),
  });

  const deleteGoal = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/planning/goals/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setNotice("Goal deleted.");
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
    },
  });

  const emergency = emergencyQ.data?.data;
  const chartData = (simQ.data?.data.trajectory ?? []).map((pt) => ({
    label: `M+${pt.month}`,
    saved: Math.round(Number(pt.projectedSavedMinor) / 100),
  }));

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Savings Goals &amp; Emergency Runway</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Track progress, run what-if monthly saving simulations, and monitor your 6-month safety cushion.
            </p>
          </div>
          <Button onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" /> New Goal
          </Button>
        </div>

        {notice ? (
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-300">
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} className="text-xs underline">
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

        {emergency ? (
          <Card className="border-emerald-500/20">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-semibold">Emergency Fund Runway</h2>
                    <Badge variant={emergency.monthsCovered >= 6 ? "income" : emergency.monthsCovered >= 3 ? "warning" : "expense"}>
                      {emergency.monthsCovered.toFixed(1)} months covered
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Liquid balance {formatMinor(emergency.liquidBalanceMinor, "INR", { masked })} vs recommended 6-month buffer{" "}
                    {formatMinor(emergency.recommendedTargetMinor, "INR", { masked })}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-[var(--text-muted)]">Shortfall</div>
                <div className="text-lg font-bold tabular-nums">
                  {BigInt(emergency.shortfallMinor) <= 0n
                    ? "Fully Funded"
                    : formatMinor(emergency.shortfallMinor, "INR", { masked })}
                </div>
              </div>
            </div>
          </Card>
        ) : null}

        {showCreate ? (
          <Card className="space-y-4">
            <h2 className="text-base font-semibold">Create Savings Goal</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Goal Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Goa Trip, House Downpayment"
                  className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Target Amount (₹)</label>
                <input
                  type="number"
                  min={1}
                  value={targetRupees}
                  onChange={(e) => setTargetRupees(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Target Deadline (optional)</label>
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button disabled={!name.trim() || createGoal.isPending} onClick={() => createGoal.mutate()}>
                {createGoal.isPending ? "Creating..." : "Create Goal"}
              </Button>
            </div>
          </Card>
        ) : null}

        {goalsQ.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
        ) : goals.length === 0 ? (
          <EmptyState
            title="No savings goals yet"
            description="Create a goal to track target milestones (25%, 50%, 75%, 100%) and forecast completion dates."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {goals.map((g) => {
              const pct = g.projection?.progressPercent ?? 0;
              const isSelected = selectedGoal?.id === g.id;
              const pace = g.projection?.paceStatus ?? "on_track";
              return (
                <Card
                  key={g.id}
                  className={`space-y-3 transition ${isSelected ? "ring-2 ring-indigo-500/60" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveGoalId(g.id)}
                      className="text-left"
                    >
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold">{g.name}</h3>
                        <Badge
                          variant={
                            g.status === "completed" || pace === "ahead" || pace === "on_track"
                              ? "income"
                              : pace === "behind"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {g.status === "completed" ? "Completed" : pace.replace("_", " ")}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        Saved {formatMinor(g.savedMinor, "INR", { masked })} / {formatMinor(g.targetMinor, "INR", { masked })}
                        {g.deadline ? ` · Target ${formatDateShort(g.deadline)}` : ""}
                      </p>
                    </button>
                    <Button variant="ghost" size="sm" onClick={() => deleteGoal.mutate(g.id)}>
                      <Trash2 className="h-4 w-4 text-rose-400" />
                    </Button>
                  </div>

                  <ProgressBar percent={pct} tone={g.status === "completed" ? "income" : "primary"} />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                    <span>{pct.toFixed(1)}% reached</span>
                    {g.projection?.requiredMonthlyMinor ? (
                      <span>
                        Required: {formatMinor(g.projection.requiredMonthlyMinor, "INR", { masked })}/mo
                      </span>
                    ) : null}
                    {g.projection?.projectedCompletionDate ? (
                      <span>ETA: {formatDateShort(g.projection.projectedCompletionDate)}</span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border)]">
                    <input
                      type="number"
                      min={1}
                      value={contribRupees}
                      onChange={(e) => setContribRupees(e.target.value)}
                      className="h-8 w-28 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 text-xs"
                    />
                    <Button size="sm" onClick={() => contributeGoal.mutate(g.id)} disabled={contributeGoal.isPending}>
                      <PlusCircle className="h-3.5 w-3.5" /> Add
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => withdrawGoal.mutate(g.id)}
                      disabled={withdrawGoal.isPending}
                    >
                      <MinusCircle className="h-3.5 w-3.5" /> Withdraw
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setActiveGoalId(g.id)}>
                      Simulate
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        {selectedGoal ? (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">What-If Simulator: {selectedGoal.name}</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Adjust monthly savings to see how quickly you reach {formatMinor(selectedGoal.targetMinor, "INR", { masked })}.
                </p>
              </div>
              {simQ.data?.data ? (
                <div className="flex items-center gap-2">
                  <Badge variant={simQ.data.data.willMeetDeadline === false ? "warning" : "income"}>
                    {simQ.data.data.monthsToTarget} months to goal
                  </Badge>
                  {simQ.data.data.projectedCompletionDate ? (
                    <Badge variant="neutral">ETA {formatDateShort(simQ.data.data.projectedCompletionDate)}</Badge>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="text-xs font-medium text-[var(--text-muted)]">
                Monthly Saving: <span className="text-[var(--text)] font-semibold">₹{simMonthlyRupees.toLocaleString("en-IN")}/mo</span>
              </label>
              <input
                type="range"
                min={1000}
                max={100000}
                step={500}
                value={simMonthlyRupees}
                onChange={(e) => setSimMonthlyRupees(Number(e.target.value))}
                className="flex-1 min-w-[200px]"
              />
            </div>

            <div className="h-64 w-full">
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val: number) => `₹${val.toLocaleString("en-IN")}`} />
                    <Area type="monotone" dataKey="saved" stroke="#6366f1" fill="#6366f1" fillOpacity={0.2} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                  Goal already funded or calculating trajectory...
                </div>
              )}
            </div>
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}
