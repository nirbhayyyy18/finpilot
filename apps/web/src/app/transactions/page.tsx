"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AlertCircle, Check, Plus, RotateCcw, Sparkles, Trash2, Wand2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateShort, formatMinor } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

interface TransactionRow {
  id: string;
  accountId: string;
  occurredAt: string;
  amountMinor: string;
  direction: "debit" | "credit";
  currency: string;
  rawDescription: string;
  merchantName: string | null;
  categoryId: string | null;
  categoryConfidence: number | null;
  categorySource: string | null;
  needsReview: boolean;
  isTransfer: boolean;
}

export default function TransactionsPage() {
  const queryClient = useQueryClient();
  const { maskAmounts } = useUiStore();

  const [tab, setTab] = useState<"all" | "review" | "transfers" | "deleted">("all");
  const [search, setSearch] = useState("");
  const [quickAddText, setQuickAddText] = useState("");
  const [quickPreview, setQuickPreview] = useState<{
    occurredAt: string;
    amountMinor: string;
    direction: "debit" | "credit";
    rawDescription: string;
    merchantName: string;
    accountId: string | null;
    categoryId: string | null;
  } | null>(null);
  const [undoTxnId, setUndoTxnId] = useState<string | null>(null);
  const [rulePrompt, setRulePrompt] = useState<{ merchant: string; categoryId: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    const q = params.get("search");
    if (t === "all" || t === "review" || t === "transfers" || t === "deleted") setTab(t);
    if (q) setSearch(q);
  }, []);

  const queryParams = new URLSearchParams({ page: "1", pageSize: "50" });
  if (search.trim()) queryParams.set("search", search.trim());
  if (tab === "review") queryParams.set("needsReview", "true");
  if (tab === "transfers") queryParams.set("isTransfer", "true");
  if (tab === "deleted") queryParams.set("deletedOnly", "true");

  const txnsQuery = useQuery({
    queryKey: ["transactions", tab, search],
    queryFn: () => apiFetch<{ data: TransactionRow[] }>(`/api/transactions?${queryParams.toString()}`),
  });

  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ data: Array<{ id: string; name: string; kind: string }> }>("/api/categories"),
  });

  const accountsQuery = useQuery({
    queryKey: ["accounts"],
    queryFn: () => apiFetch<{ data: Array<{ id: string; name: string }> }>("/api/accounts"),
  });

  const catMap = new Map((categoriesQuery.data?.data ?? []).map((c) => [c.id, c.name]));

  const quickParseMutation = useMutation({
    mutationFn: (text: string) =>
      apiFetch<{ data: NonNullable<typeof quickPreview> }>("/api/transactions/quick-add", {
        method: "POST",
        body: JSON.stringify({ text }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setQuickPreview(res.data);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not parse quick-add entry."),
  });

  const saveQuickMutation = useMutation({
    mutationFn: async (payload: NonNullable<typeof quickPreview>) => {
      let targetAccountId = payload.accountId || accountsQuery.data?.data?.[0]?.id;
      if (!targetAccountId) {
        const created = await apiFetch<{ data: { id: string } }>("/api/accounts", {
          method: "POST",
          body: JSON.stringify({ name: "Primary Bank Account", type: "bank", currency: "INR", openingBalanceMinor: "0" }),
        });
        targetAccountId = created.data.id;
        void queryClient.invalidateQueries({ queryKey: ["accounts"] });
      }
      return apiFetch("/api/transactions", {
        method: "POST",
        body: JSON.stringify({
          accountId: targetAccountId,
          occurredAt: payload.occurredAt,
          amountMinor: payload.amountMinor,
          direction: payload.direction,
          rawDescription: payload.rawDescription,
          merchantName: payload.merchantName,
          categoryId: payload.categoryId,
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setQuickPreview(null);
      setQuickAddText("");
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not save transaction."),
  });

  const updateCatMutation = useMutation({
    mutationFn: ({ id, categoryId }: { id: string; categoryId: string }) =>
      apiFetch(`/api/transactions/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ categoryId }),
      }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      const txn = txnsQuery.data?.data?.find((t) => t.id === vars.id);
      if (txn?.merchantName || txn?.rawDescription) {
        setRulePrompt({ merchant: txn.merchantName || txn.rawDescription, categoryId: vars.categoryId });
      }
    },
  });

  const createRuleMutation = useMutation({
    mutationFn: ({ merchant, categoryId }: { merchant: string; categoryId: string }) =>
      apiFetch("/api/planning/merchant-rules", {
        method: "POST",
        body: JSON.stringify({ pattern: merchant, matchType: "contains", categoryId, merchantName: merchant, priority: 100 }),
      }),
    onSuccess: () => {
      setRulePrompt(null);
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/transactions/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => {
      setUndoTxnId(id);
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      setTimeout(() => setUndoTxnId((cur) => (cur === id ? null : cur)), 6000);
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/transactions/${id}/restore`, { method: "POST" }),
    onSuccess: () => {
      setUndoTxnId(null);
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
  });

  const detectTransfersMutation = useMutation({
    mutationFn: () => apiFetch<{ data: { pairedTransfers: number } }>("/api/transactions/detect-transfers", { method: "POST" }),
    onSuccess: (res) => {
      setNoticeMsg(`Paired ${res.data.pairedTransfers} own-account transfer(s).`);
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
  });

  const autoCategorizeMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ data: { scanned: number; categorized: number; clearedReview: number } }>(
        "/api/transactions/auto-categorize",
        { method: "POST" },
      ),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNoticeMsg(
        `Auto-categorized ${res.data.categorized} of ${res.data.scanned} transaction(s) (${res.data.clearedReview} cleared from review).`,
      );
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not auto-categorize transactions."),
  });

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">Transactions</h1>
            <p className="text-sm text-[var(--text-muted)]">Natural-language quick-add, inline categorization rules, and review queue</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => autoCategorizeMutation.mutate()}
              disabled={autoCategorizeMutation.isPending}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {autoCategorizeMutation.isPending ? "Categorizing..." : "Auto-Categorize All"}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => detectTransfersMutation.mutate()}>
              <Wand2 className="h-3.5 w-3.5" />
              Detect Own Transfers
            </Button>
          </div>
        </div>

        {noticeMsg ? (
          <div className="flex items-center justify-between rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-sm text-indigo-200">
            <span>{noticeMsg}</span>
            <button onClick={() => setNoticeMsg(null)} className="text-xs underline">
              Dismiss
            </button>
          </div>
        ) : null}

        {/* NL Quick-Add Bar */}
        <Card className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (quickAddText.trim()) quickParseMutation.mutate(quickAddText.trim());
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              value={quickAddText}
              onChange={(e) => setQuickAddText(e.target.value)}
              placeholder='Quick add: e.g. "200 chai cash" or "1.5k swiggy card"'
              className="fin-input flex-1 min-w-[220px] px-3 py-2 text-sm"
            />
            <Button type="submit" disabled={quickParseMutation.isPending}>
              <Plus className="h-4 w-4" />
              Preview Quick-Add
            </Button>
          </form>

          {errorMsg ? (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {quickPreview ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 text-sm">
              <div>
                <strong>{quickPreview.merchantName}</strong> ({quickPreview.direction}) &bull;{" "}
                <span className="tabular-nums font-semibold">{formatMinor(quickPreview.amountMinor)}</span>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setQuickPreview(null)}>Cancel</Button>
                <Button size="sm" onClick={() => saveQuickMutation.mutate(quickPreview)} disabled={saveQuickMutation.isPending}>
                  <Check className="h-3.5 w-3.5" />
                  Save Transaction
                </Button>
              </div>
            </div>
          ) : null}
        </Card>

        {/* Undo & Rule Creation Banners */}
        {undoTxnId ? (
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm">
            <span>Transaction deleted.</span>
            <Button size="sm" variant="secondary" onClick={() => restoreMutation.mutate(undoTxnId)}>
              <RotateCcw className="h-3.5 w-3.5" />
              Undo
            </Button>
          </div>
        ) : null}

        {rulePrompt ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2.5 text-sm">
            <span className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              Always categorize &ldquo;{rulePrompt.merchant}&rdquo; as {catMap.get(rulePrompt.categoryId) ?? "this category"}?
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setRulePrompt(null)}>No thanks</Button>
              <Button size="sm" onClick={() => createRuleMutation.mutate(rulePrompt)}>Create Rule</Button>
            </div>
          </div>
        ) : null}

        {/* Tabs & Search */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 text-xs">
            {(["all", "review", "transfers", "deleted"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-md px-3 py-1.5 font-medium capitalize transition ${
                  tab === t ? "bg-indigo-600 text-white" : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {t === "review" ? "Needs Review" : t}
              </button>
            ))}
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search merchant, description, or category (e.g. Grocery)..."
            className="fin-input w-full sm:w-72 px-3 py-1.5 text-sm"
          />
        </div>

        {/* Table */}
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border)] bg-[var(--surface-2)] text-xs text-[var(--text-muted)]">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Merchant / Narration</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {(txnsQuery.data?.data ?? []).map((txn) => (
                <tr key={txn.id} className="hover:bg-[var(--surface-2)]/40">
                  <td className="px-4 py-3 whitespace-nowrap text-xs text-[var(--text-muted)]">
                    {formatDateShort(txn.occurredAt)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{txn.merchantName || txn.rawDescription}</div>
                    <div className="text-xs text-[var(--text-muted)] truncate max-w-xs">{txn.rawDescription}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <select
                        value={txn.categoryId ?? ""}
                        onChange={(e) => {
                          if (e.target.value) updateCatMutation.mutate({ id: txn.id, categoryId: e.target.value });
                        }}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-xs"
                      >
                        <option value="">Uncategorized</option>
                        {(categoriesQuery.data?.data ?? []).map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                      {txn.needsReview ? <Badge variant="warning">Review</Badge> : null}
                      {txn.isTransfer ? <Badge variant="info">Transfer</Badge> : null}
                    </div>
                  </td>
                  <td
                    className={`px-4 py-3 text-right tabular-nums font-semibold ${
                      txn.direction === "credit" ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {formatMinor(txn.amountMinor, txn.currency, {
                      masked: maskAmounts,
                      showPlus: txn.direction === "credit",
                    })}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {tab === "deleted" ? (
                      <Button size="sm" variant="secondary" onClick={() => restoreMutation.mutate(txn.id)}>
                        Restore
                      </Button>
                    ) : (
                      <button
                        onClick={() => deleteMutation.mutate(txn.id)}
                        className="rounded p-1 text-[var(--text-muted)] hover:text-rose-400"
                        aria-label="Delete transaction"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {(txnsQuery.data?.data?.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    No transactions match this filter.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      </div>
    </AppShell>
  );
}
