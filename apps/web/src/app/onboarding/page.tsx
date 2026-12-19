"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Sparkles } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { apiFetch } from "@/lib/api";
import { majorToMinorString } from "@/lib/money";
import { Button, Card } from "@/components/ui/primitives";

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [monthlyIncome, setMonthlyIncome] = useState("100000");
  const [taxRegime, setTaxRegime] = useState<"new" | "old">("new");
  const [accountName, setAccountName] = useState("HDFC Bank");
  const [openingBalance, setOpeningBalance] = useState("50000");
  const [loading, setLoading] = useState(false);

  const saveProfile = async () => {
    setLoading(true);
    try {
      await apiFetch("/api/users/me/onboarding", {
        method: "POST",
        body: JSON.stringify({
          monthlyIncomeMinor: majorToMinorString(monthlyIncome),
          taxRegime,
          currency: "INR",
          locale: "en-IN",
          timezone: "Asia/Kolkata",
        }),
      });
      setStep(2);
    } finally {
      setLoading(false);
    }
  };

  const createFirstAccount = async () => {
    setLoading(true);
    try {
      await apiFetch("/api/accounts", {
        method: "POST",
        body: JSON.stringify({
          name: accountName,
          type: "bank",
          openingBalanceMinor: majorToMinorString(openingBalance),
          currency: "INR",
        }),
      });
      setStep(3);
    } finally {
      setLoading(false);
    }
  };

  const loadSampleData = async () => {
    setLoading(true);
    try {
      await apiFetch("/api/users/me/sample-data", { method: "POST" });
      router.push("/dashboard");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-xl space-y-6 py-6">
        <div>
          <h1 className="text-2xl font-bold">Welcome to FinPilot</h1>
          <p className="text-sm text-[var(--text-muted)]">Step {step} of 3 — quick setup (skippable anytime)</p>
        </div>

        {step === 1 ? (
          <Card className="space-y-4">
            <h2 className="font-semibold">1. Income & Tax Preference</h2>
            <div>
              <label className="mb-1 block text-xs">Monthly Income (INR)</label>
              <input
                type="number"
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs">Preferred Tax Regime</label>
              <select
                value={taxRegime}
                onChange={(e) => setTaxRegime(e.target.value as "new" | "old")}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm"
              >
                <option value="new">New Regime (FY 2025-26)</option>
                <option value="old">Old Regime (80C/HRA)</option>
              </select>
            </div>
            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => router.push("/dashboard")}>Skip</Button>
              <Button onClick={saveProfile} disabled={loading}>Continue</Button>
            </div>
          </Card>
        ) : null}

        {step === 2 ? (
          <Card className="space-y-4">
            <h2 className="font-semibold">2. Add First Account or Use Sample Data</h2>
            <div>
              <label className="mb-1 block text-xs">Account Name</label>
              <input
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs">Opening Balance (INR)</label>
              <input
                type="number"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="secondary" onClick={loadSampleData} disabled={loading}>
                <Sparkles className="h-4 w-4 text-indigo-400" />
                Load 6-Month Sample Data
              </Button>
              <Button onClick={createFirstAccount} disabled={loading}>Create Account</Button>
            </div>
          </Card>
        ) : null}

        {step === 3 ? (
          <Card className="space-y-4 text-center py-8">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
            <h2 className="text-lg font-semibold">You&apos;re all set!</h2>
            <p className="text-sm text-[var(--text-muted)]">
              Import a bank CSV/PDF/UPI statement or explore your dashboard right away.
            </p>
            <div className="flex justify-center gap-3">
              <Button variant="secondary" onClick={() => router.push("/import")}>Import Statement</Button>
              <Button onClick={() => router.push("/dashboard")}>Go to Dashboard</Button>
            </div>
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}
