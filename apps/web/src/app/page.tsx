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
  Moon,
  PieChart,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { setAuthSession, type AuthUser } from "@/lib/auth";
import { Button, Card } from "@/components/ui/primitives";
import { useUiStore } from "@/stores/ui-store";

export default function LandingPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useUiStore();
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
    <div className="min-h-screen flex flex-col text-[var(--text)]">
      {/* Clean Top Navigation */}
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--surface-solid)]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-emerald-500 text-white shadow-sm shadow-indigo-500/30">
              <Compass className="h-4 w-4" />
            </span>
            <span className="fin-gradient-text">FinPilot</span>
          </Link>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <Link
              href="/download"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            >
              <Smartphone className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
              Mobile App
            </Link>
            <Button variant="ghost" size="sm" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Link
              href="/login"
              className="text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text)] px-2"
            >
              Sign in
            </Link>
            <Link href="/signup">
              <Button size="sm">Get Started</Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Focused Hero */}
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-14 md:py-20">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-medium text-indigo-600 dark:text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            India-First AI Personal Finance OS
          </div>
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl md:text-6xl leading-[1.08]">
            Clarity over your money.{" "}
            <span className="fin-gradient-text">Built for India.</span>
          </h1>
          <p className="mt-5 text-base text-[var(--text-muted)] sm:text-lg max-w-2xl mx-auto">
            Upload Indian bank PDF or CSV statements, track UPI spends &amp; subscriptions automatically,
            compare Old vs New tax regimes, and ask FinPilot AI in English or Hinglish.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button size="lg" onClick={handleTryDemo} disabled={demoLoading}>
              {demoLoading ? "Launching Demo..." : "Try Live Demo"}
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Link href="/signup">
              <Button variant="secondary" size="lg">
                Create Free Account
              </Button>
            </Link>
            <Link href="/download" className="sm:hidden">
              <Button variant="ghost" size="lg">
                <Smartphone className="h-4 w-4 text-emerald-400" /> Get Mobile App
              </Button>
            </Link>
          </div>
          {error ? <p className="mt-3 text-sm text-rose-500">{error}</p> : null}
        </div>

        {/* Core Feature Grid */}
        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card interactive>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-500 dark:text-indigo-400">
              <Upload className="h-5 w-5" />
            </div>
            <h3 className="mt-4 font-semibold">Bank PDF &amp; CSV Sync</h3>
            <p className="mt-1.5 text-sm text-[var(--text-muted)]">
              Auto-parse Indian statements, catch duplicates, and categorize merchants accurately.
            </p>
          </Card>

          <Card interactive>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-500 dark:text-emerald-400">
              <Bot className="h-5 w-5" />
            </div>
            <h3 className="mt-4 font-semibold">AI Financial Copilot</h3>
            <p className="mt-1.5 text-sm text-[var(--text-muted)]">
              Ask spending, budget, or tax questions in English or Hinglish with PII protection.
            </p>
          </Card>

          <Card interactive>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/12 text-amber-500 dark:text-amber-400">
              <PieChart className="h-5 w-5" />
            </div>
            <h3 className="mt-4 font-semibold">Budgets &amp; Subscriptions</h3>
            <p className="mt-1.5 text-sm text-[var(--text-muted)]">
              Track monthly cash flow, recurring bills, spending anomalies, and savings goals.
            </p>
          </Card>

          <Card interactive>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/12 text-sky-500 dark:text-sky-400">
              <Calculator className="h-5 w-5" />
            </div>
            <h3 className="mt-4 font-semibold">Net Worth &amp; India Tax</h3>
            <p className="mt-1.5 text-sm text-[var(--text-muted)]">
              Monitor bank balances, SIPs &amp; assets alongside Old vs New tax slab optimization.
            </p>
          </Card>
        </div>

        {/* Minimal Trust Bar */}
        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-6 py-4 text-xs text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
            No bank login credentials required
          </span>
          <span className="inline-flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
            PII masked before AI processing
          </span>
          <span className="inline-flex items-center gap-2">
            <Smartphone className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
            Works on Web, Android APK &amp; PWA
          </span>
        </div>
      </main>

      <footer className="border-t border-[var(--border)] py-6 text-xs text-[var(--text-muted)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4">
          <span>FinPilot — Personal Finance OS (Informational analytics only).</span>
          <div className="flex gap-5">
            <Link href="/privacy" className="hover:text-[var(--text)]">Privacy</Link>
            <Link href="/terms" className="hover:text-[var(--text)]">Terms</Link>
            <Link href="/download" className="hover:text-[var(--text)]">Mobile App</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
