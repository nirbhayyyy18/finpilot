"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Plus, Trash2, UserPlus, Users } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatMinor, majorToMinorString } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

interface GroupItem {
  id: string;
  name: string;
}

interface MemberItem {
  userId: string;
  role: string;
}

interface GroupExpenseItem {
  id: string;
  description: string;
  amountMinor: string;
  paidBy: string;
  occurredAt: string;
}

interface SimplifiedDebt {
  fromUserId: string;
  toUserId: string;
  amountMinor: string;
}

interface BalancesResponse {
  transfers: SimplifiedDebt[];
  balances?: Array<{ userId: string; netMinor: string }>;
}

export default function GroupsPage() {
  const queryClient = useQueryClient();
  const masked = useUiStore((s) => s.maskAmounts);
  const [groupName, setGroupName] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [memberEmail, setMemberEmail] = useState("");
  const [expDesc, setExpDesc] = useState("");
  const [expRupees, setExpRupees] = useState("1200");
  const [splitMode, setSplitMode] = useState<"equal" | "percent" | "exact">("equal");
  const [customSplitInput, setCustomSplitInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const groupsQ = useQuery({
    queryKey: ["groups"],
    queryFn: () => apiFetch<{ data: GroupItem[] }>("/api/groups"),
  });

  const groups = groupsQ.data?.data ?? [];
  const activeGroup = groups.find((g) => g.id === selectedGroupId) ?? groups[0] ?? null;

  const membersQ = useQuery({
    queryKey: ["group-members", activeGroup?.id],
    enabled: Boolean(activeGroup?.id),
    queryFn: () => apiFetch<{ data: MemberItem[] }>(`/api/groups/${activeGroup!.id}/members`),
  });

  const expensesQ = useQuery({
    queryKey: ["group-expenses", activeGroup?.id],
    enabled: Boolean(activeGroup?.id),
    queryFn: () => apiFetch<{ data: GroupExpenseItem[] }>(`/api/groups/${activeGroup!.id}/expenses`),
  });

  const balancesQ = useQuery({
    queryKey: ["group-balances", activeGroup?.id],
    enabled: Boolean(activeGroup?.id),
    queryFn: () => apiFetch<{ data: BalancesResponse }>(`/api/groups/${activeGroup!.id}/balances`),
  });

  const createGroup = useMutation({
    mutationFn: () =>
      apiFetch<{ data: GroupItem }>("/api/groups", {
        method: "POST",
        body: JSON.stringify({ name: groupName.trim() }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setGroupName("");
      setSelectedGroupId(res.data.id);
      void queryClient.invalidateQueries({ queryKey: ["groups"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Unable to create group."),
  });

  const deleteGroup = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/groups/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setSelectedGroupId("");
      void queryClient.invalidateQueries({ queryKey: ["groups"] });
    },
  });

  const addMember = useMutation({
    mutationFn: () =>
      apiFetch(`/api/groups/${activeGroup!.id}/members`, {
        method: "POST",
        body: JSON.stringify({ email: memberEmail.trim() }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setMemberEmail("");
      setNotice("Member added to group.");
      void queryClient.invalidateQueries({ queryKey: ["group-members", activeGroup?.id] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Unable to add member."),
  });

  const addExpense = useMutation({
    mutationFn: async () => {
      const members = membersQ.data?.data ?? [];
      const memberIds = members.map((m) => m.userId);
      const totalMinor = majorToMinorString(expRupees);
      const body: Record<string, unknown> = {
        description: expDesc.trim(),
        amountMinor: totalMinor,
        occurredAt: new Date().toISOString().slice(0, 10),
        splitMode,
      };
      if (splitMode === "equal") {
        body.memberIds = memberIds;
      } else if (splitMode === "percent") {
        const vals = customSplitInput.split(",").map((x) => Number(x.trim()));
        body.percentages = memberIds.map((userId, i) => ({ userId, percent: vals[i] ?? 0 }));
      } else if (splitMode === "exact") {
        const vals = customSplitInput.split(",").map((x) => majorToMinorString(x.trim()));
        body.shares = memberIds.map((userId, i) => ({ userId, shareMinor: vals[i] ?? "0" }));
      }
      return apiFetch(`/api/groups/${activeGroup!.id}/expenses`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setExpDesc("");
      setCustomSplitInput("");
      setNotice("Expense added and balances simplified.");
      void queryClient.invalidateQueries({ queryKey: ["group-expenses", activeGroup?.id] });
      void queryClient.invalidateQueries({ queryKey: ["group-balances", activeGroup?.id] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Unable to add expense."),
  });

  const settleDebt = useMutation({
    mutationFn: (debt: SimplifiedDebt) =>
      apiFetch(`/api/groups/${activeGroup!.id}/settle`, {
        method: "POST",
        body: JSON.stringify({ fromUserId: debt.fromUserId, toUserId: debt.toUserId }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice("Settlement recorded!");
      void queryClient.invalidateQueries({ queryKey: ["group-expenses", activeGroup?.id] });
      void queryClient.invalidateQueries({ queryKey: ["group-balances", activeGroup?.id] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Unable to settle balance."),
  });

  const members = membersQ.data?.data ?? [];
  const labelForUser = (id: string) => `User ${id.slice(0, 8)}`;

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Shared Wallets &amp; Expense Splits</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Split trips, flat rent, and dinners using equal, exact, or percentage modes with debt simplification.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="New group name (e.g., Flat 4B)"
              className="fin-input h-9 px-3 text-sm"
            />
            <Button disabled={!groupName.trim() || createGroup.isPending} onClick={() => createGroup.mutate()}>
              <Plus className="h-4 w-4" /> Create Group
            </Button>
          </div>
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

        {groupsQ.isLoading ? (
          <Skeleton className="h-48" />
        ) : groups.length === 0 ? (
          <EmptyState
            title="No shared groups yet"
            description="Create a shared group for roommates, family expenses, or group trips."
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
            <Card className="space-y-2 h-fit">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Your Groups
              </div>
              {groups.map((g) => (
                <div
                  key={g.id}
                  className={`flex items-center justify-between rounded-xl px-3 py-2 text-sm transition ${
                    activeGroup?.id === g.id ? "bg-indigo-600/20 text-indigo-300 border border-indigo-500/30" : "hover:bg-[var(--surface-2)]"
                  }`}
                >
                  <button type="button" onClick={() => setSelectedGroupId(g.id)} className="flex-1 text-left font-medium">
                    {g.name}
                  </button>
                  <button type="button" onClick={() => deleteGroup.mutate(g.id)} title="Delete group">
                    <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                  </button>
                </div>
              ))}
            </Card>

            {activeGroup ? (
              <div className="space-y-6">
                <div className="grid gap-6 md:grid-cols-2">
                  <Card className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-indigo-400" />
                      <h2 className="text-base font-semibold">Members ({members.length})</h2>
                    </div>
                    <div className="flex gap-2">
                      <input
                        value={memberEmail}
                        onChange={(e) => setMemberEmail(e.target.value)}
                        placeholder="Invite FinPilot user by email"
                        className="fin-input h-9 flex-1 px-3 text-sm"
                      />
                      <Button size="sm" disabled={!memberEmail.trim()} onClick={() => addMember.mutate()}>
                        <UserPlus className="h-4 w-4" /> Add
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {members.map((m) => (
                        <Badge key={m.userId} variant="neutral">
                          {labelForUser(m.userId)} ({m.role})
                        </Badge>
                      ))}
                    </div>
                  </Card>

                  <Card className="space-y-3">
                    <h2 className="text-base font-semibold">Simplified Settlements</h2>
                    {(balancesQ.data?.data?.transfers ?? []).length === 0 ? (
                      <p className="text-sm text-[var(--text-muted)]">Everyone is settled up!</p>
                    ) : (
                      <div className="space-y-2">
                        {(balancesQ.data?.data?.transfers ?? []).map((d, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs"
                          >
                            <span>
                              <strong>{labelForUser(d.fromUserId)}</strong> owes <strong>{labelForUser(d.toUserId)}</strong>{" "}
                              <span className="font-semibold text-amber-400">
                                {formatMinor(d.amountMinor, "INR", { masked })}
                              </span>
                            </span>
                            <Button size="sm" variant="secondary" onClick={() => settleDebt.mutate(d)}>
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Settle
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>

                <Card className="space-y-4">
                  <h2 className="text-base font-semibold">Add Shared Expense</h2>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <input
                      value={expDesc}
                      onChange={(e) => setExpDesc(e.target.value)}
                      placeholder="Dinner / Electricity / Cab"
                      className="fin-input h-9 px-3 text-sm sm:col-span-2"
                    />
                    <input
                      type="number"
                      min={1}
                      value={expRupees}
                      onChange={(e) => setExpRupees(e.target.value)}
                      placeholder="Total ₹"
                      className="fin-input h-9 px-3 text-sm"
                    />
                    <select
                      value={splitMode}
                      onChange={(e) => setSplitMode(e.target.value as typeof splitMode)}
                      className="fin-input h-9 px-3 text-sm"
                    >
                      <option value="equal">Equal Split</option>
                      <option value="percent">Percent Split (%)</option>
                      <option value="exact">Exact Split (₹)</option>
                    </select>
                  </div>
                  {splitMode !== "equal" ? (
                    <input
                      value={customSplitInput}
                      onChange={(e) => setCustomSplitInput(e.target.value)}
                      placeholder={
                        splitMode === "percent"
                          ? `Comma-separated % for ${members.length} members (e.g., 60,40)`
                          : `Comma-separated ₹ for ${members.length} members (e.g., 800,400)`
                      }
                      className="fin-input h-9 w-full px-3 text-sm"
                    />
                  ) : null}
                  <Button disabled={!expDesc.trim() || addExpense.isPending} onClick={() => addExpense.mutate()}>
                    <Plus className="h-4 w-4" /> Record Group Expense
                  </Button>
                </Card>

                <Card className="space-y-3">
                  <h2 className="text-base font-semibold">Expense History</h2>
                  <div className="divide-y divide-[var(--border)]">
                    {(expensesQ.data?.data ?? []).map((e) => (
                      <div key={e.id} className="flex items-center justify-between py-2.5 text-sm">
                        <div>
                          <div className="font-medium">{e.description}</div>
                          <div className="text-xs text-[var(--text-muted)]">
                            Paid by {labelForUser(e.paidBy)} &bull; {formatDateShort(e.occurredAt)}
                          </div>
                        </div>
                        <div className="font-semibold tabular-nums">{formatMinor(e.amountMinor, "INR", { masked })}</div>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </AppShell>
  );
}
