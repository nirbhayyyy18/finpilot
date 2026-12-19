"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowRight,
  Bot,
  Calculator,
  Compass,
  Lock,
  PieChart,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { setAuthSession, type AuthUser } from "@/lib/auth";
import { Button, Card } from "@/components/ui/primitives";

export default function LandingPage() {
  const router = useRouter();
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleTryDemo = async () => {
    setDemoLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: { user: AuthUser; accessToken: string } }>(
        "/api/auth/demo",
        { method: "POST", skipAuth: true },
      );
      setAuthSession(res.data.accessToken, res.data.user);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start demo session.");
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen text-[var(--text)]">
      {/* Navbar */}
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--surface)] backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-emerald-500 text-white shadow-sm shadow-indigo-500/30">
              <Compass className="h-4 w-4" />
            </span>
            <span className="fin-gradient-text">FinPilot</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/download" className="hidden sm:inline text-sm text-[var(--text-muted)] hover:text-[var(--text)]">
              Android APK
            </Link>
            <Link href="/login" className="text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text)]">
              Sign in
            </Link>
            <Link href="/signup">
              <Button variant="secondary" size="sm">Sign up</Button>
            </Link>
            <Button size="sm" onClick={handleTryDemo} disabled={demoLoading}>
              {demoLoading ? "Starting..." : "Try Live Demo"}
            </Button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-6xl px-4 py-16 md:py-24">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-400">
            <Sparkles className="h-3.5 w-3.5" />
            India-first AI-Native Personal Finance OS
          </div>
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl md:text-6xl leading-[1.1]">
            Understand your money.{" "}
            <span className="fin-gradient-text">Plan smarter with AI.</span>
          </h1>
          <p className="mt-5 text-base text-[var(--text-muted)] sm:text-lg">
            Bring scattered bank statements (CSV/PDF), UPI histories, and SMS alerts into one
            privacy-first workspace. Smart categorization, adaptive budgets, Old vs New tax
            comparison, and a tool-calling Hinglish/English financial copilot.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button size="lg" onClick={handleTryDemo} disabled={demoLoading}>
              {demoLoading ? "Creating 6-month Demo Workspace..." : "Try Live Demo (No Signup)"}
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Link href="/signup">
              <Button variant="secondary" size="lg">
                Create Free Account
              </Button>
            </Link>
          </div>
          {error ? <p className="mt-3 text-sm text-rose-400">{error}</p> : null}
          <p className="mt-3 text-xs text-[var(--text-muted)]">
            Demo loads 6 months of synthetic INR data: HDFC salary account, ICICI credit card, budgets, anomalies & goals.
          </p>
        </div>

        {/* Feature Blocks */}
        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <Upload className="h-6 w-6 text-indigo-400" />
            <h3 className="mt-3 font-semibold">CSV, PDF, UPI & SMS</h3>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Auto-parse Indian bank statements & UPI text with deduplication, review staging, and transfer detection.
            </p>
          </Card>
          <Card>
            <Bot className="h-6 w-6 text-emerald-400" />
            <h3 className="mt-3 font-semibold">Tool-Calling AI Copilot</h3>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Ask in English or Hinglish. Streaming charts, RAG tax answers, and explicit confirmation before writes.
            </p>
          </Card>
          <Card>
            <PieChart className="h-6 w-6 text-amber-400" />
            <h3 className="mt-3 font-semibold">Forecasts & Health Score</h3>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Backtested spend forecasts, MAD z-score anomaly alerts, and a transparent 0–100 Financial Health Score.
            </p>
          </Card>
          <Card>
            <Calculator className="h-6 w-6 text-sky-400" />
            <h3 className="mt-3 font-semibold">India Tax Optimizer</h3>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Config-driven FY slabs comparing Old vs New regimes with HRA, 80C/80D, and NPS deductions.
            </p>
          </Card>
        </div>

        {/* How it works + Privacy */}
        <div className="mt-12 grid gap-4 md:grid-cols-2">
          <Card>
            <div className="flex items-center gap-2 text-sm font-semibold text-indigo-400">
              <ShieldCheck className="h-4 w-4" />
              Built with Defense-in-Depth Security
            </div>
            <ul className="mt-3 space-y-2 text-sm text-[var(--text-muted)]">
              <li className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                PostgreSQL Row-Level Security (RLS) + argon2id password hashing + refresh rotation
              </li>
              <li className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                PII masking (PAN, Aadhaar, phone, email, account numbers) before every LLM call
              </li>
              <li className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                Zero bank-credential scraping — full JSON/CSV export and permanent account deletion
              </li>
            </ul>
          </Card>
          <Card>
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
              <Smartphone className="h-4 w-4" />
              How It Works (Under 60 Seconds)
            </div>
            <ol className="mt-3 space-y-2 text-sm text-[var(--text-muted)] list-decimal list-inside">
              <li>Launch instant Demo or upload your CSV / PDF / UPI / SMS statement.</li>
              <li>Review auto-categorized transactions, spot duplicates & anomalies, set budgets.</li>
              <li>Chat with FinPilot AI, simulate savings goals, and optimize Old vs New tax.</li>
            </ol>
          </Card>
        </div>
      </section>

      <footer className="border-t border-[var(--border)] py-8 text-center text-xs text-[var(--text-muted)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4">
          <span>FinPilot — Informational only, not regulated financial, tax, or legal advice.</span>
          <div className="flex gap-4">
            <Link href="/privacy" className="hover:text-[var(--text)]">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-[var(--text)]">Terms</Link>
            <Link href="/download" className="hover:text-[var(--text)]">Android APK</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
