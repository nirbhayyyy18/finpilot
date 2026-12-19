"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Database, Download, Eye, EyeOff, LogOut, Plus, Shield, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { clearAuthSession, getAuthUser } from "@/lib/auth";
import { formatDateShort, majorToMinorString } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

interface UserProfile {
  userId: string;
  monthlyIncomeMinor: string | null;
  currency: string;
  locale: string | null;
  timezone: string | null;
  riskProfile: string | null;
  taxRegime: string | null;
  maskAmounts: boolean;
}

interface SessionRecord {
  id: string;
  userAgent: string | null;
  ip: string | null;
  expiresAt: string;
}

interface MerchantRuleRow {
  id: string;
  pattern: string;
  matchType: string;
  categoryId: string;
}

interface CategoryItem {
  id: string;
  name: string;
  kind: "income" | "expense";
}

export default function SettingsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const authUser = getAuthUser();
  const { maskAmounts, toggleMaskAmounts, theme, toggleTheme, language, toggleLanguage } = useUiStore();
  const [incomeRupees, setIncomeRupees] = useState("");
  const [taxRegime, setTaxRegime] = useState("");
  const [riskProfile, setRiskProfile] = useState("");
  const [acctName, setAcctName] = useState("");
  const [acctType, setAcctType] = useState("bank");
  const [acctOpeningRupees, setAcctOpeningRupees] = useState("25000");
  const [cardLimitRupees, setCardLimitRupees] = useState("");
  const [rulePattern, setRulePattern] = useState("");
  const [ruleMatchType, setRuleMatchType] = useState<"contains" | "exact" | "regex">("contains");
  const [ruleCategoryId, setRuleCategoryId] = useState("");
  const [catName, setCatName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const meQ = useQuery({
    queryKey: ["me"],
    queryFn: () => apiFetch<{ data: UserProfile }>("/api/users/me"),
  });

  const sessionsQ = useQuery({
    queryKey: ["user-sessions"],
    queryFn: () => apiFetch<{ data: SessionRecord[] }>("/api/users/me/sessions"),
  });

  const categoriesQ = useQuery({
    queryKey: ["categories"],
    queryFn: () => apiFetch<{ data: CategoryItem[] }>("/api/categories"),
  });

  const rulesQ = useQuery({
    queryKey: ["merchant-rules"],
    queryFn: () => apiFetch<{ data: MerchantRuleRow[] }>("/api/planning/merchant-rules"),
  });

  const updateProfile = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {};
      const effectiveIncome =
        incomeRupees.trim() !== ""
          ? majorToMinorString(incomeRupees)
          : meQ.data?.data?.monthlyIncomeMinor ?? undefined;
      if (effectiveIncome !== undefined) payload.monthlyIncomeMinor = effectiveIncome;
      if (taxRegime || meQ.data?.data?.taxRegime) payload.taxRegime = taxRegime || meQ.data?.data?.taxRegime;
      if (riskProfile || meQ.data?.data?.riskProfile) payload.riskProfile = riskProfile || meQ.data?.data?.riskProfile;
      return apiFetch("/api/users/me", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setNotice("Financial profile saved.");
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not save profile."),
  });

  const loadSampleData = useMutation({
    mutationFn: () => apiFetch<{ data: { alreadySeeded?: boolean } }>("/api/users/me/sample-data", { method: "POST" }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(
        res.data.alreadySeeded
          ? "Your account already has seeded financial data."
          : "Loaded 6 months of realistic sample transactions, budgets, and goals!",
      );
      void queryClient.invalidateQueries();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not load sample data."),
  });

  const createAccount = useMutation({
    mutationFn: () =>
      apiFetch("/api/accounts", {
        method: "POST",
        body: JSON.stringify({
          name: acctName.trim(),
          type: acctType,
          currency: "INR",
          openingBalanceMinor: majorToMinorString(acctOpeningRupees),
          ...(acctType === "credit_card" && cardLimitRupees
            ? { creditLimitMinor: majorToMinorString(cardLimitRupees), billingCycleDay: 15, dueDay: 5 }
            : {}),
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setAcctName("");
      setCardLimitRupees("");
      setNotice("Account added.");
      void queryClient.invalidateQueries({ queryKey: ["accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["net-worth"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not create account."),
  });

  const createCategory = useMutation({
    mutationFn: () =>
      apiFetch("/api/categories", {
        method: "POST",
        body: JSON.stringify({ name: catName.trim(), kind: "expense" }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setCatName("");
      setNotice("Category added.");
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not create category."),
  });

  const createRule = useMutation({
    mutationFn: () =>
      apiFetch("/api/planning/merchant-rules", {
        method: "POST",
        body: JSON.stringify({
          pattern: rulePattern.trim(),
          matchType: ruleMatchType,
          categoryId: ruleCategoryId || categoriesQ.data?.data[0]?.id,
          priority: 100,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setRulePattern("");
      setNotice("Auto-categorization rule saved.");
      void queryClient.invalidateQueries({ queryKey: ["merchant-rules"] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not save rule."),
  });

  const deleteRule = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/planning/merchant-rules/${id}`, { method: "DELETE" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["merchant-rules"] }),
  });

  const revokeSession = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/users/me/sessions/${id}`, { method: "DELETE" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["user-sessions"] }),
  });

  const exportJson = async () => {
    try {
      const payload = await apiFetch<unknown>("/api/users/me/export");
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `finpilot-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not export user data.");
    }
  };

  const deleteAccount = async () => {
    if (!window.confirm("Permanently delete your FinPilot account and all financial data? This cannot be undone.")) {
      return;
    }
    await apiFetch("/api/users/me", { method: "DELETE" });
    clearAuthSession();
    router.push("/");
  };

  const me = meQ.data?.data;
  const currentIncomeDisplay =
    incomeRupees !== ""
      ? incomeRupees
      : me?.monthlyIncomeMinor
        ? String(Math.round(Number(me.monthlyIncomeMinor) / 100))
        : "";

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Settings, Rules &amp; Privacy</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Manage financial profile, bank/card accounts, merchant rules, active sessions, and DPDP export/deletion.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => loadSampleData.mutate()} disabled={loadSampleData.isPending}>
            <Database className="h-4 w-4 text-indigo-400" />
            Load Sample Data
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

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <h2 className="text-base font-semibold">Profile &amp; Preferences</h2>
            <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-2">
              <span>
                Signed in as <strong className="text-[var(--text)]">{authUser?.email || "FinPilot User"}</strong>
              </span>
              {authUser?.isDemo ? <Badge variant="warning">Demo Account</Badge> : null}
              <Badge variant="info">{me?.currency || "INR"}</Badge>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Monthly Income (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={currentIncomeDisplay}
                  onChange={(e) => setIncomeRupees(e.target.value)}
                  placeholder="85000"
                  className="fin-input h-9 w-full px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Tax Regime</label>
                <select
                  value={taxRegime || me?.taxRegime || "new"}
                  onChange={(e) => setTaxRegime(e.target.value)}
                  className="fin-input h-9 w-full px-3 text-sm"
                >
                  <option value="new">New Regime</option>
                  <option value="old">Old Regime</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Risk Profile</label>
                <select
                  value={riskProfile || me?.riskProfile || "moderate"}
                  onChange={(e) => setRiskProfile(e.target.value)}
                  className="fin-input h-9 w-full px-3 text-sm"
                >
                  <option value="conservative">Conservative</option>
                  <option value="moderate">Moderate</option>
                  <option value="aggressive">Aggressive</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => updateProfile.mutate()} disabled={updateProfile.isPending}>
                Save Profile
              </Button>
              <Button size="sm" variant="secondary" onClick={toggleMaskAmounts}>
                {maskAmounts ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                {maskAmounts ? "Unmask Amounts" : "Mask ₹ Balances"}
              </Button>
              <Button size="sm" variant="secondary" onClick={toggleTheme}>
                Theme: {theme}
              </Button>
              <Button size="sm" variant="secondary" onClick={toggleLanguage}>
                Language: {language === "hinglish" ? "Hinglish" : "English"}
              </Button>
            </div>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-base font-semibold">Add Bank Account or Credit Card</h2>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                value={acctName}
                onChange={(e) => setAcctName(e.target.value)}
                placeholder="HDFC Savings / ICICI Coral"
                className="fin-input h-9 px-3 text-sm"
              />
              <select
                value={acctType}
                onChange={(e) => setAcctType(e.target.value)}
                className="fin-input h-9 px-3 text-sm"
              >
                <option value="bank">Bank Account</option>
                <option value="wallet">UPI / Wallet</option>
                <option value="cash">Cash</option>
                <option value="credit_card">Credit Card</option>
              </select>
              <input
                type="number"
                value={acctOpeningRupees}
                onChange={(e) => setAcctOpeningRupees(e.target.value)}
                placeholder="Opening Balance ₹"
                className="fin-input h-9 px-3 text-sm"
              />
              {acctType === "credit_card" ? (
                <input
                  type="number"
                  value={cardLimitRupees}
                  onChange={(e) => setCardLimitRupees(e.target.value)}
                  placeholder="Credit Limit ₹"
                  className="fin-input h-9 px-3 text-sm"
                />
              ) : null}
            </div>
            <Button size="sm" disabled={!acctName.trim() || createAccount.isPending} onClick={() => createAccount.mutate()}>
              <Plus className="h-4 w-4" /> Add Account
            </Button>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-base font-semibold">Categories &amp; Merchant Auto-Rules</h2>
            <div className="flex gap-2">
              <input
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="New custom category"
                className="fin-input h-9 flex-1 px-3 text-sm"
              />
              <Button size="sm" variant="secondary" disabled={!catName.trim()} onClick={() => createCategory.mutate()}>
                Add Category
              </Button>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <input
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
                placeholder="Keyword (e.g., ZEPTO)"
                className="fin-input h-9 px-3 text-sm"
              />
              <select
                value={ruleMatchType}
                onChange={(e) => setRuleMatchType(e.target.value as typeof ruleMatchType)}
                className="fin-input h-9 px-3 text-sm"
              >
                <option value="contains">Contains</option>
                <option value="exact">Exact Match</option>
                <option value="regex">Regex</option>
              </select>
              <select
                value={ruleCategoryId || categoriesQ.data?.data[0]?.id || ""}
                onChange={(e) => setRuleCategoryId(e.target.value)}
                className="fin-input h-9 px-3 text-sm"
              >
                {(categoriesQ.data?.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <Button size="sm" disabled={!rulePattern.trim() || createRule.isPending} onClick={() => createRule.mutate()}>
              <Plus className="h-4 w-4" /> Add Merchant Rule
            </Button>

            <div className="divide-y divide-[var(--border)]">
              {(rulesQ.data?.data ?? []).map((r) => {
                const cat = categoriesQ.data?.data.find((c) => c.id === r.categoryId)?.name || "Category";
                return (
                  <div key={r.id} className="flex items-center justify-between py-2 text-xs">
                    <span>
                      <Badge variant="neutral">{r.matchType}</Badge> <code className="ml-1">{r.pattern}</code> &rarr;{" "}
                      <strong>{cat}</strong>
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => deleteRule.mutate(r.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                    </Button>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-semibold">Security, Active Sessions &amp; DPDP Data Rights</h2>
            </div>

            <div className="divide-y divide-[var(--border)]">
              {(sessionsQ.data?.data ?? []).map((s) => (
                <div key={s.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div className="truncate pr-2">
                    <div className="font-medium truncate max-w-[260px]">{s.userAgent || s.ip || "Browser / API Session"}</div>
                    <div className="text-[var(--text-muted)]">Expires {formatDateShort(s.expiresAt)}</div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => revokeSession.mutate(s.id)}>
                    <LogOut className="h-3.5 w-3.5 text-rose-400" /> Revoke
                  </Button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
              <Button size="sm" variant="secondary" onClick={() => void exportJson()}>
                <Download className="h-4 w-4" /> Export All Data (JSON)
              </Button>
              <Button size="sm" variant="danger" onClick={() => void deleteAccount()}>
                <Trash2 className="h-4 w-4" /> Delete Account Permanently
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
