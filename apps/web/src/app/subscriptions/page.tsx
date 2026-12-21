"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CalendarClock, Check, Plus, RefreshCw, Sparkles, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, Skeleton, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatMinor, majorToMinorString } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

interface RecurringItem {
  id: string;
  merchantName: string;
  kind: "subscription" | "bill" | "emi" | "salary";
  intervalDays: number;
  avgAmountMinor: string;
  nextExpected: string | null;
  status: string;
  confidence: number | null;
}

interface LoanItem {
  id: string;
  name: string;
  principalMinor: string;
  rateBps: number;
  tenureMonths: number;
  emiMinor: string;
  startDate: string;
}

interface ScheduledItem {
  id: string;
  name: string;
  amountMinor: string;
  direction: "debit" | "credit";
  frequency: "weekly" | "monthly" | "yearly";
  nextRun: string;
  active: boolean;
}

interface AccountOption {
  id: string;
  name: string;
}

function cadenceLabel(days: number): string {
  if (days <= 9) return "Weekly";
  if (days >= 25 && days <= 35) return "Monthly";
  if (days >= 80 && days <= 100) return "Quarterly";
  if (days >= 350) return "Yearly";
  return `Every ${days}d`;
}

export default function SubscriptionsPage() {
  const queryClient = useQueryClient();
  const masked = useUiStore((s) => s.maskAmounts);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // EMI calculator & Loan state
  const [loanName, setLoanName] = useState("Personal / Car Loan");
  const [emiPrincipal, setEmiPrincipal] = useState("500000");
  const [emiRatePct, setEmiRatePct] = useState("9.5");
  const [emiMonths, setEmiMonths] = useState("36");
  const [emiResult, setEmiResult] = useState<{
    emiMinor: string;
    totalInterestMinor: string;
    totalPaymentMinor: string;
  } | null>(null);

  // Scheduled transaction state
  const [schedName, setSchedName] = useState("");
  const [schedRupees, setSchedRupees] = useState("15000");
  const [schedDirection, setSchedDirection] = useState<"debit" | "credit">("debit");
  const [schedFreq, setSchedFreq] = useState<"weekly" | "monthly" | "yearly">("monthly");
  const [schedAccountId, setSchedAccountId] = useState("");
  const [schedNextRun, setSchedNextRun] = useState(new Date().toISOString().slice(0, 10));

  const recurringQ = useQuery({
    queryKey: ["recurring"],
    queryFn: () => apiFetch<{ data: RecurringItem[] }>("/api/planning/recurring"),
  });

  const loansQ = useQuery({
    queryKey: ["loans"],
    queryFn: () => apiFetch<{ data: LoanItem[] }>("/api/planning/loans"),
  });

  const scheduledQ = useQuery({
    queryKey: ["scheduled-txns"],
    queryFn: () => apiFetch<{ data: ScheduledItem[] }>("/api/planning/scheduled-transactions"),
  });

  const accountsQ = useQuery({
    queryKey: ["accounts"],
    queryFn: () => apiFetch<{ data: AccountOption[] }>("/api/accounts"),
  });

  const detectRecurring = useMutation({
    mutationFn: () => apiFetch<{ data: { detectedCount: number } }>("/api/planning/recurring/detect", { method: "POST" }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(`Recurring scan complete (${res.data.detectedCount} pattern(s) detected).`);
      void queryClient.invalidateQueries({ queryKey: ["recurring"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Failed to detect subscriptions."),
  });

  const updateRecurringStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "confirmed" | "dismissed" | "ended" }) =>
      apiFetch(`/api/planning/recurring/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["recurring"] }),
  });

  const deleteRecurring = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/planning/recurring/${id}`, { method: "DELETE" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["recurring"] }),
  });

  const calcEmi = useMutation({
    mutationFn: () =>
      apiFetch<{ data: { emiMinor: string; totalInterestMinor: string; totalPaymentMinor: string } }>(
        "/api/planning/loans/calculate-emi",
        {
          method: "POST",
          body: JSON.stringify({
            principalMinor: majorToMinorString(emiPrincipal),
            rateBps: Math.round(Number(emiRatePct) * 100),
            tenureMonths: Number(emiMonths),
          }),
        },
      ),
    onSuccess: (res) => {
      setErrorMsg(null);
      setEmiResult(res.data);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Invalid loan inputs."),
  });

  const addLoan = useMutation({
    mutationFn: async () => {
      const rateBps = Math.round(Number(emiRatePct) * 100);
      const tenureMonths = Number(emiMonths);
      const principalMinor = majorToMinorString(emiPrincipal);
      const calc = await apiFetch<{ data: { emiMinor: string } }>("/api/planning/loans/calculate-emi", {
        method: "POST",
        body: JSON.stringify({ principalMinor, rateBps, tenureMonths }),
      });
      return apiFetch("/api/planning/loans", {
        method: "POST",
        body: JSON.stringify({
          name: loanName.trim() || `Loan ₹${emiPrincipal}`,
          principalMinor,
          rateBps,
          tenureMonths,
          emiMinor: calc.data.emiMinor,
          startDate: new Date().toISOString().slice(0, 10),
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setNotice("Loan saved to tracker.");
      void queryClient.invalidateQueries({ queryKey: ["loans"] });
      void queryClient.invalidateQueries({ queryKey: ["net-worth"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Unable to save loan."),
  });

  const deleteLoan = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/planning/loans/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["loans"] });
      void queryClient.invalidateQueries({ queryKey: ["net-worth"] });
    },
  });

  const createScheduled = useMutation({
    mutationFn: () =>
      apiFetch("/api/planning/scheduled-transactions", {
        method: "POST",
        body: JSON.stringify({
          accountId: schedAccountId || accountsQ.data?.data[0]?.id,
          name: schedName.trim(),
          amountMinor: majorToMinorString(schedRupees),
          direction: schedDirection,
          frequency: schedFreq,
          nextRun: schedNextRun,
          active: true,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setSchedName("");
      setNotice("Scheduled bill saved.");
      void queryClient.invalidateQueries({ queryKey: ["scheduled-txns"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Unable to schedule bill."),
  });

  const deleteScheduled = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/planning/scheduled-transactions/${id}`, { method: "DELETE" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["scheduled-txns"] }),
  });

  const recurring = recurringQ.data?.data ?? [];
  const confirmedMonthlyMinor = recurring
    .filter((r) => r.status === "confirmed" && r.kind !== "salary")
    .reduce((sum, r) => sum + BigInt(r.avgAmountMinor), 0n);

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Subscriptions, Bills &amp; Loans</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Auto-detect OTT/utility subscriptions, schedule recurring bills, and calculate loan EMIs.
            </p>
          </div>
          <Button onClick={() => detectRecurring.mutate()} disabled={detectRecurring.isPending}>
            <RefreshCw className={`h-4 w-4 ${detectRecurring.isPending ? "animate-spin" : ""}`} />
            Detect Subscriptions
          </Button>
        </div>

        {notice ? (
          <div className="flex items-center justify-between rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-sm text-indigo-300">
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

        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard label="Confirmed Subscriptions" value={String(recurring.filter((r) => r.status === "confirmed").length)} />
          <StatCard
            label="Confirmed Cycle Outflow"
            value={formatMinor(confirmedMonthlyMinor, "INR", { masked })}
            tone="warning"
          />
          <StatCard label="Active Loans" value={String((loansQ.data?.data ?? []).length)} />
        </div>

        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Detected Subscriptions &amp; Recurring</h2>
            <span className="text-xs text-[var(--text-muted)]">{recurring.length} series</span>
          </div>
          {recurringQ.isLoading ? (
            <Skeleton className="h-28" />
          ) : recurring.length === 0 ? (
            <EmptyState
              title="No recurring charges detected yet"
              description="Click Detect Subscriptions to scan your transaction history for monthly, quarterly, or annual cadence."
            />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {recurring.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.merchantName}</span>
                      <Badge
                        variant={
                          item.status === "confirmed" ? "income" : item.status === "dismissed" ? "neutral" : "warning"
                        }
                      >
                        {item.status}
                      </Badge>
                      <Badge variant="info">{cadenceLabel(item.intervalDays)}</Badge>
                      <Badge variant="neutral">{item.kind}</Badge>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      Next expected: {formatDateShort(item.nextExpected)}
                      {item.confidence != null ? ` · Confidence ${(item.confidence * 100).toFixed(0)}%` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">
                      {formatMinor(item.avgAmountMinor, "INR", { masked })}
                    </span>
                    {item.status !== "confirmed" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        title="Confirm"
                        onClick={() => updateRecurringStatus.mutate({ id: item.id, status: "confirmed" })}
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      </Button>
                    ) : null}
                    {item.status !== "dismissed" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Dismiss"
                        onClick={() => updateRecurringStatus.mutate({ id: item.id, status: "dismissed" })}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => deleteRecurring.mutate(item.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-indigo-400" />
                <h2 className="text-base font-semibold">Scheduled Bills &amp; Investment SIPs</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
                  setSchedName("Monthly Mutual Fund SIP");
                  setSchedRupees("5000");
                  setSchedDirection("debit");
                  setSchedFreq("monthly");
                  setSchedNextRun(tomorrow);
                }}
                className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
              >
                + Quick SIP Reminder
              </button>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              FinPilot sends you an automatic notification <strong>1 day before</strong> scheduled Investments, SIPs, and recurring bills.
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                value={schedName}
                onChange={(e) => setSchedName(e.target.value)}
                placeholder="Rent / SIP / Broadband"
                className="fin-input h-9 px-3 text-sm"
              />
              <input
                type="number"
                value={schedRupees}
                onChange={(e) => setSchedRupees(e.target.value)}
                placeholder="Amount (₹)"
                className="fin-input h-9 px-3 text-sm"
              />
              <select
                value={schedFreq}
                onChange={(e) => setSchedFreq(e.target.value as typeof schedFreq)}
                className="fin-input h-9 px-3 text-sm"
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
                <option value="yearly">Yearly</option>
              </select>
              <select
                value={schedDirection}
                onChange={(e) => setSchedDirection(e.target.value as typeof schedDirection)}
                className="fin-input h-9 px-3 text-sm"
              >
                <option value="debit">Debit (Expense)</option>
                <option value="credit">Credit (Income)</option>
              </select>
              <input
                type="date"
                value={schedNextRun}
                onChange={(e) => setSchedNextRun(e.target.value)}
                className="fin-input h-9 px-3 text-sm"
              />
              <select
                value={schedAccountId || accountsQ.data?.data[0]?.id || ""}
                onChange={(e) => setSchedAccountId(e.target.value)}
                className="fin-input h-9 px-3 text-sm"
              >
                {(accountsQ.data?.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <Button
              size="sm"
              disabled={!schedName.trim() || !(schedAccountId || accountsQ.data?.data[0]?.id) || createScheduled.isPending}
              onClick={() => createScheduled.mutate()}
            >
              <Plus className="h-4 w-4" /> Add Scheduled Bill
            </Button>

            <div className="divide-y divide-[var(--border)]">
              {(scheduledQ.data?.data ?? []).map((s) => (
                <div key={s.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <div className="font-medium">{s.name}</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {s.frequency} &bull; Next: {formatDateShort(s.nextRun)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{formatMinor(s.amountMinor, "INR", { masked })}</span>
                    <Button size="sm" variant="ghost" onClick={() => deleteScheduled.mutate(s.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-semibold">Loan &amp; EMI Calculator</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Loan Name</label>
                <input
                  value={loanName}
                  onChange={(e) => setLoanName(e.target.value)}
                  placeholder="Home Loan / Auto Loan"
                  className="fin-input h-9 w-full px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Principal (₹)</label>
                <input
                  type="number"
                  value={emiPrincipal}
                  onChange={(e) => setEmiPrincipal(e.target.value)}
                  className="fin-input h-9 w-full px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Interest Rate (% p.a.)</label>
                <input
                  type="number"
                  step="0.1"
                  value={emiRatePct}
                  onChange={(e) => setEmiRatePct(e.target.value)}
                  className="fin-input h-9 w-full px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Tenure (months)</label>
                <input
                  type="number"
                  value={emiMonths}
                  onChange={(e) => setEmiMonths(e.target.value)}
                  className="fin-input h-9 w-full px-3 text-sm"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => calcEmi.mutate()} disabled={calcEmi.isPending}>
                Calculate EMI
              </Button>
              <Button size="sm" variant="secondary" onClick={() => addLoan.mutate()} disabled={addLoan.isPending}>
                Save Loan
              </Button>
            </div>
            {emiResult ? (
              <div className="grid gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[var(--text-muted)]">Monthly EMI</div>
                  <div className="text-sm font-bold text-indigo-400">
                    {formatMinor(emiResult.emiMinor, "INR", { masked })}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Total Interest</div>
                  <div className="text-sm font-semibold">{formatMinor(emiResult.totalInterestMinor, "INR", { masked })}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Total Repayment</div>
                  <div className="text-sm font-semibold">{formatMinor(emiResult.totalPaymentMinor, "INR", { masked })}</div>
                </div>
              </div>
            ) : null}
            <div className="divide-y divide-[var(--border)]">
              {(loansQ.data?.data ?? []).map((loan) => (
                <div key={loan.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <div className="font-medium">{loan.name}</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {(loan.rateBps / 100).toFixed(2)}% p.a. &bull; {loan.tenureMonths}m &bull; Principal{" "}
                      {formatMinor(loan.principalMinor, "INR", { masked })}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{formatMinor(loan.emiMinor, "INR", { masked })}/mo</span>
                    <Button size="sm" variant="ghost" onClick={() => deleteLoan.mutate(loan.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
