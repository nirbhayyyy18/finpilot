"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, Calculator, Sparkles } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, ProgressBar, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatMinor, majorToMinorString } from "@/lib/money";
import { useUiStore } from "@/stores/ui-store";

interface RegimeBreakdown {
  taxableIncomeMinor: string;
  slabTaxMinor: string;
  rebateMinor: string;
  surchargeMinor: string;
  cessMinor: string;
  totalTaxMinor: string;
  deductionsMinor: string;
}

interface CompareTaxResponse {
  recommendedRegime: "old" | "new";
  savingsMinor: string;
  oldRegime: RegimeBreakdown;
  newRegime: RegimeBreakdown;
  remaining80CMinor: string;
  hraExemptMinor: string;
  suggestions: string[];
  disclaimer: string;
}

interface AutoEligibleResponse {
  fy: string;
  totals: {
    sec80CMinor: string;
    sec80DMinor: string;
    sec80CCD1BMinor: string;
  };
  matchedCount: number;
}

export default function TaxPage() {
  const masked = useUiStore((s) => s.maskAmounts);
  const [fy, setFy] = useState("2025-26");
  const [grossSalary, setGrossSalary] = useState("1500000");
  const [basicSalary, setBasicSalary] = useState("750000");
  const [actualHra, setActualHra] = useState("300000");
  const [rentPaid, setRentPaid] = useState("240000");
  const [isMetro, setIsMetro] = useState(true);
  const [sec80C, setSec80C] = useState("150000");
  const [sec80D, setSec80D] = useState("25000");
  const [sec80CCD1B, setSec80CCD1B] = useState("50000");
  const [homeLoanInterest, setHomeLoanInterest] = useState("0");
  const [result, setResult] = useState<CompareTaxResponse | null>(null);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const configsQ = useQuery({
    queryKey: ["tax-configs", fy],
    queryFn: () => apiFetch<{ data: unknown[] }>(`/api/planning/tax-configs?fy=${encodeURIComponent(fy)}`),
  });

  const autoScan = useMutation({
    mutationFn: () => apiFetch<{ data: AutoEligibleResponse }>(`/api/planning/tax/auto-eligible?fy=${encodeURIComponent(fy)}`),
    onSuccess: (res) => {
      setErrorMsg(null);
      setSec80C(String(Math.round(Number(res.data.totals.sec80CMinor) / 100)));
      setSec80D(String(Math.round(Number(res.data.totals.sec80DMinor) / 100)));
      setSec80CCD1B(String(Math.round(Number(res.data.totals.sec80CCD1BMinor) / 100)));
      setScanNote(`Detected ${res.data.matchedCount} eligible tax-saving ledger entries for FY ${res.data.fy}.`);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not scan transactions."),
  });

  const compareTax = useMutation({
    mutationFn: () =>
      apiFetch<{ data: CompareTaxResponse }>("/api/planning/tax/compare", {
        method: "POST",
        body: JSON.stringify({
          fy,
          grossSalaryMinor: majorToMinorString(grossSalary),
          basicSalaryMinor: majorToMinorString(basicSalary),
          actualHraMinor: majorToMinorString(actualHra),
          rentPaidMinor: majorToMinorString(rentPaid),
          isMetro,
          sec80CMinor: majorToMinorString(sec80C),
          sec80DMinor: majorToMinorString(sec80D),
          sec80CCD1BMinor: majorToMinorString(sec80CCD1B),
          homeLoanInterestMinor: majorToMinorString(homeLoanInterest),
          saveProfile: true,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setResult(res.data);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : "Could not compare tax regimes."),
  });

  const sec80CUsed = Math.min(150000, Math.max(0, Number(sec80C) || 0));
  const sec80CPct = (sec80CUsed / 150000) * 100;

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">India Tax Optimizer (FY {fy})</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Compare Old vs New Tax Regime with HRA exemption, standard deduction, 80C/80D/80CCD(1B), and Sec 87A rebate.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={fy}
              onChange={(e) => setFy(e.target.value)}
              className="fin-input h-9 px-3 text-sm"
            >
              <option value="2025-26">FY 2025-26 (AY 2026-27)</option>
              <option value="2024-25">FY 2024-25 (AY 2025-26)</option>
            </select>
            <Button variant="secondary" onClick={() => autoScan.mutate()} disabled={autoScan.isPending}>
              <Sparkles className="h-4 w-4 text-indigo-400" />
              Auto-Scan Ledger Deductions
            </Button>
          </div>
        </div>

        {scanNote ? (
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-xs text-indigo-300">
            {scanNote}
          </div>
        ) : null}

        {errorMsg ? (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Income &amp; Deduction Inputs (Annual ₹)</h2>
              {configsQ.data ? <Badge variant="info">Config loaded</Badge> : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { label: "Gross Annual Salary", val: grossSalary, set: setGrossSalary },
                { label: "Basic Salary", val: basicSalary, set: setBasicSalary },
                { label: "Actual HRA Received", val: actualHra, set: setActualHra },
                { label: "Annual Rent Paid", val: rentPaid, set: setRentPaid },
                { label: "Section 80C (PPF/ELSS/LIC)", val: sec80C, set: setSec80C },
                { label: "Section 80D (Health Insurance)", val: sec80D, set: setSec80D },
                { label: "NPS Tier-1 80CCD(1B)", val: sec80CCD1B, set: setSec80CCD1B },
                { label: "Home Loan Interest (Sec 24b)", val: homeLoanInterest, set: setHomeLoanInterest },
              ].map((field) => (
                <div key={field.label}>
                  <label className="mb-1 block text-xs text-[var(--text-muted)]">{field.label}</label>
                  <input
                    type="number"
                    min={0}
                    value={field.val}
                    onChange={(e) => field.set(e.target.value)}
                    className="fin-input h-9 w-full px-3 text-sm"
                  />
                </div>
              ))}
            </div>

            <div className="space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <div className="flex justify-between text-xs">
                <span>Section 80C Utilization (₹1.5L Cap)</span>
                <span className="font-semibold">₹{sec80CUsed.toLocaleString("en-IN")} / ₹1,50,000</span>
              </div>
              <ProgressBar percent={sec80CPct} tone={sec80CPct >= 100 ? "income" : "primary"} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={isMetro} onChange={(e) => setIsMetro(e.target.checked)} />
                Metro City Residence (50% Basic HRA Rule)
              </label>
              <Button onClick={() => compareTax.mutate()} disabled={compareTax.isPending}>
                <Calculator className="h-4 w-4" />
                {compareTax.isPending ? "Calculating..." : "Compare Old vs New"}
              </Button>
            </div>
          </Card>

          <div className="space-y-4">
            {result ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <StatCard
                    label="Recommended Regime"
                    value={result.recommendedRegime === "new" ? "New Regime" : "Old Regime"}
                    tone="income"
                    sub={`Saves ${formatMinor(result.savingsMinor, "INR", { masked })}`}
                  />
                  <StatCard
                    label="HRA Exemption (Old)"
                    value={formatMinor(result.hraExemptMinor, "INR", { masked })}
                    sub={`Remaining 80C: ${formatMinor(result.remaining80CMinor, "INR", { masked })}`}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  {[
                    { title: "Old Regime", data: result.oldRegime, winner: result.recommendedRegime === "old" },
                    { title: "New Regime", data: result.newRegime, winner: result.recommendedRegime === "new" },
                  ].map((r) => (
                    <Card key={r.title} className={`space-y-2 ${r.winner ? "border-emerald-500/50" : ""}`}>
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold">{r.title}</h3>
                        {r.winner ? <Badge variant="income">Winner</Badge> : null}
                      </div>
                      <div className="space-y-1 text-xs tabular-nums">
                        <div className="flex justify-between text-[var(--text-muted)]">
                          <span>Deductions</span>
                          <span>{formatMinor(r.data.deductionsMinor, "INR", { masked })}</span>
                        </div>
                        <div className="flex justify-between text-[var(--text-muted)]">
                          <span>Taxable Income</span>
                          <span>{formatMinor(r.data.taxableIncomeMinor, "INR", { masked })}</span>
                        </div>
                        <div className="flex justify-between text-[var(--text-muted)]">
                          <span>Slab Tax - Rebate</span>
                          <span>
                            {formatMinor(r.data.slabTaxMinor, "INR", { masked })} -{" "}
                            {formatMinor(r.data.rebateMinor, "INR", { masked })}
                          </span>
                        </div>
                        <div className="flex justify-between text-[var(--text-muted)]">
                          <span>4% Cess (+ Surcharge)</span>
                          <span>
                            {formatMinor(
                              BigInt(r.data.cessMinor) + BigInt(r.data.surchargeMinor),
                              "INR",
                              { masked },
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-[var(--border)] pt-1.5 text-sm font-bold">
                          <span>Total Tax</span>
                          <span>{formatMinor(r.data.totalTaxMinor, "INR", { masked })}</span>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>

                {result.suggestions.length > 0 ? (
                  <Card className="space-y-2">
                    <h3 className="text-sm font-semibold">Optimization Tips</h3>
                    <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--text-muted)]">
                      {result.suggestions.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                    <p className="pt-1 text-[11px] text-[var(--text-muted)]">{result.disclaimer}</p>
                  </Card>
                ) : null}
              </>
            ) : (
              <Card className="flex h-full flex-col items-center justify-center p-8 text-center">
                <Calculator className="mb-3 h-8 w-8 text-indigo-400" />
                <h3 className="font-semibold">Run Side-by-Side Comparison</h3>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Enter your annual salary and deductions (or auto-scan your ledger) and click Compare Old vs New.
                </p>
              </Card>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
