"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CreditCard, Landmark, Plus, Trash2 } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, ProgressBar, Skeleton, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatMinor, majorToMinorString } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

interface AccountRow {
  id: string;
  name: string;
  type: string;
  balanceMinor: string;
  isLiability?: boolean;
  includeInNetWorth?: boolean;
}

interface AssetRow {
  id: string;
  name: string;
  type: string;
  currentValueMinor: string;
  institution?: string | null;
}

interface LedgerInvestmentItem {
  key: string;
  name: string;
  totalMinor: string;
  count: number;
  lastDate: string;
}

interface NetWorthResponse {
  netWorthMinor: string;
  totalAssetsMinor: string;
  totalLiabilitiesMinor: string;
  accountBreakdown: AccountRow[];
  assets: AssetRow[];
  ledgerInvestments?: {
    totalMinor: string;
    count: number;
    items: LedgerInvestmentItem[];
  };
  loans: Array<{ id: string; name: string; principalMinor: string; emiMinor: string }>;
  snapshots?: Array<{ month: string; netWorthMinor: string }>;
}

interface CardSummary {
  accountId: string;
  creditLimitMinor: string | null;
  currentOutstandingMinor: string;
  availableCreditMinor: string | null;
  utilizationPercent: number | null;
  nextBillingDate: string | null;
  nextDueDate: string | null;
  unbilledSpendMinor: string;
}

export default function NetWorthPage() {
  const queryClient = useQueryClient();
  const masked = useUiStore((s) => s.maskAmounts);
  const [assetName, setAssetName] = useState("");
  const [assetType, setAssetType] = useState("mutual_fund");
  const [assetValueRupees, setAssetValueRupees] = useState("250000");
  const [revalueRupees, setRevalueRupees] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const nwQ = useQuery({
    queryKey: ["net-worth"],
    queryFn: () => apiFetch<{ data: NetWorthResponse }>("/api/insights/net-worth"),
  });

  const accountsQ = useQuery({
    queryKey: ["accounts"],
    queryFn: () => apiFetch<{ data: Array<{ id: string; name: string; type: string }> }>("/api/accounts"),
  });

  const cardAccounts = (accountsQ.data?.data ?? []).filter((a) => a.type === "credit_card");

  const cardSummariesQ = useQuery({
    queryKey: ["card-summaries", cardAccounts.map((c) => c.id).join(",")],
    enabled: cardAccounts.length > 0,
    queryFn: async () => {
      return Promise.all(
        cardAccounts.map((c) =>
          apiFetch<{ data: CardSummary }>(`/api/accounts/${c.id}/card-summary`).then((r) => r.data),
        ),
      );
    },
  });

  const addAsset = useMutation({
    mutationFn: () =>
      apiFetch("/api/planning/assets", {
        method: "POST",
        body: JSON.stringify({
          name: assetName.trim(),
          type: assetType,
          currentValueMinor: majorToMinorString(assetValueRupees),
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setAssetName("");
      void queryClient.invalidateQueries({ queryKey: ["net-worth"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not add asset."),
  });

  const revalueAsset = useMutation({
    mutationFn: ({ id, valueMinor }: { id: string; valueMinor: string }) =>
      apiFetch(`/api/planning/assets/${id}/valuations`, {
        method: "POST",
        body: JSON.stringify({ valueMinor, asOf: new Date().toISOString().slice(0, 10) }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ["net-worth"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not update asset valuation."),
  });

  const trackLedgerInvestment = useMutation({
    mutationFn: (inv: LedgerInvestmentItem) =>
      apiFetch("/api/planning/assets", {
        method: "POST",
        body: JSON.stringify({
          name: inv.name.slice(0, 120),
          type: "mutual_fund",
          currentValueMinor: inv.totalMinor,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ["net-worth"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not track investment as asset."),
  });

  const deleteAsset = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/planning/assets/${id}`, { method: "DELETE" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["net-worth"] }),
  });

  const nw = nwQ.data?.data;
  const chartData = (nw?.snapshots ?? []).map((s) => ({
    date: (s.month || "").slice(0, 7),
    netWorth: Math.round(Number(s.netWorthMinor) / 100),
  }));

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Net Worth, Assets &amp; Credit Cards</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Track live account balances, mutual funds/EPF/PPF/FD/gold valuations, loans, and credit card utilization.
          </p>
        </div>

        {errorMsg ? (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {nwQ.isLoading ? (
          <Skeleton className="h-28" />
        ) : nw ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Total Net Worth"
              value={formatMinor(nw.netWorthMinor, "INR", { masked })}
              tone={BigInt(nw.netWorthMinor) >= 0n ? "income" : "expense"}
            />
            <StatCard
              label="Total Assets"
              value={formatMinor(nw.totalAssetsMinor, "INR", { masked })}
              tone="primary"
            />
            <StatCard
              label="Total Liabilities"
              value={formatMinor(nw.totalLiabilitiesMinor, "INR", { masked })}
              tone="warning"
            />
          </div>
        ) : null}

        {chartData.length > 0 ? (
          <Card className="space-y-3">
            <h2 className="text-base font-semibold">Net Worth Trajectory</h2>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ backgroundColor: "var(--surface-solid)", borderColor: "var(--border-strong)", borderRadius: 12, color: "var(--text)" }}
                    itemStyle={{ color: "var(--text)" }}
                    labelStyle={{ color: "var(--text-muted)", fontWeight: 600 }}
                    formatter={(val: number) => `₹${val.toLocaleString("en-IN")}`}
                  />
                  <Area type="monotone" dataKey="netWorth" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <Landmark className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-semibold">Assets Portfolio (MF, EPF, PPF, FD, Gold, Stocks)</h2>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-3">
              <input
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                placeholder="Nifty 50 Index / PPF"
                className="fin-input h-9 px-3 text-sm"
              />
              <select
                value={assetType}
                onChange={(e) => setAssetType(e.target.value)}
                className="fin-input h-9 px-3 text-sm"
              >
                <option value="mutual_fund">Mutual Fund</option>
                <option value="stock">Stocks</option>
                <option value="epf">EPF</option>
                <option value="ppf">PPF</option>
                <option value="fd">Fixed Deposit</option>
                <option value="gold">Gold</option>
                <option value="property">Property</option>
                <option value="other">Other</option>
              </select>
              <input
                type="number"
                value={assetValueRupees}
                onChange={(e) => setAssetValueRupees(e.target.value)}
                placeholder="Current Value ₹"
                className="fin-input h-9 px-3 text-sm"
              />
            </div>
            <Button size="sm" disabled={!assetName.trim() || addAsset.isPending} onClick={() => addAsset.mutate()}>
              <Plus className="h-4 w-4" /> Add Asset
            </Button>

            <div className="divide-y divide-[var(--border)]">
              {(nw?.assets ?? []).length === 0 && (nw?.ledgerInvestments?.items?.length ?? 0) === 0 ? (
                <p className="py-3 text-xs text-[var(--text-muted)]">
                  No assets added yet. Add manual assets above or categorize SIP/investment transactions to sync them here.
                </p>
              ) : null}
              {(nw?.assets ?? []).map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{a.name}</span>
                      <Badge variant="info">{(a.type || "other").replace(/_/g, " ")}</Badge>
                    </div>
                    <div className="text-xs text-[var(--text-muted)] tabular-nums mt-0.5">
                      Current: {formatMinor(a.currentValueMinor, "INR", { masked })}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      placeholder="New ₹"
                      value={revalueRupees[a.id] ?? ""}
                      onChange={(e) => setRevalueRupees((p) => ({ ...p, [a.id]: e.target.value }))}
                      className="fin-input h-8 w-24 px-2 text-xs"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!revalueRupees[a.id]}
                      onClick={() =>
                        revalueAsset.mutate({ id: a.id, valueMinor: majorToMinorString(revalueRupees[a.id]) })
                      }
                    >
                      Update
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => deleteAsset.mutate(a.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            {(nw?.ledgerInvestments?.items?.length ?? 0) > 0 ? (
              <div className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-emerald-500 dark:text-emerald-400">
                      Investments Detected from Transactions
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Total categorized outflow: {formatMinor(nw?.ledgerInvestments?.totalMinor ?? "0", "INR", { masked })}
                    </div>
                  </div>
                  <Badge variant="income">{nw?.ledgerInvestments?.count ?? 0} item(s)</Badge>
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {nw?.ledgerInvestments?.items.map((inv) => {
                    const alreadyTracked = (nw?.assets ?? []).some(
                      (a) => a.name.toLowerCase().trim() === inv.name.toLowerCase().trim(),
                    );
                    return (
                      <div key={inv.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium truncate">{inv.name}</div>
                          <div className="text-[var(--text-muted)]">
                            {inv.count} txn(s) • Last {formatDateShort(inv.lastDate)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold tabular-nums text-emerald-500 dark:text-emerald-400">
                            {formatMinor(inv.totalMinor, "INR", { masked })}
                          </span>
                          {alreadyTracked ? (
                            <Badge variant="neutral">In Assets</Badge>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={trackLedgerInvestment.isPending}
                              onClick={() => trackLedgerInvestment.mutate(inv)}
                            >
                              <Plus className="h-3 w-3" /> Add to Assets
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-indigo-400" />
              <h2 className="text-base font-semibold">Credit Cards &amp; Account Balances</h2>
            </div>

            {(cardSummariesQ.data ?? []).map((cs) => {
              const card = cardAccounts.find((c) => c.id === cs.accountId);
              const util = cs.utilizationPercent ?? 0;
              return (
                <div key={cs.accountId} className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm">{card?.name || "Credit Card"}</span>
                    <Badge variant={util >= 70 ? "expense" : util >= 30 ? "warning" : "income"}>
                      {util.toFixed(1)}% utilization
                    </Badge>
                  </div>
                  <ProgressBar percent={util} tone={util >= 70 ? "expense" : util >= 30 ? "warning" : "income"} />
                  <div className="flex flex-wrap justify-between text-xs text-[var(--text-muted)] tabular-nums">
                    <span>Outstanding: {formatMinor(cs.currentOutstandingMinor, "INR", { masked })}</span>
                    <span>Limit: {formatMinor(cs.creditLimitMinor, "INR", { masked })}</span>
                    <span>Due: {formatDateShort(cs.nextDueDate)}</span>
                  </div>
                </div>
              );
            })}

            <div className="divide-y divide-[var(--border)]">
              {(nw?.accountBreakdown ?? [])
                .filter((a) => a.type !== "credit_card")
                .map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <span className="font-medium">{a.name}</span>
                      <span className="ml-2 text-xs text-[var(--text-muted)] capitalize">{a.type}</span>
                    </div>
                    <span className="font-semibold tabular-nums">{formatMinor(a.balanceMinor, "INR", { masked })}</span>
                  </div>
                ))}
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
