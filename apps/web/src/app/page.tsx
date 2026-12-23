"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Calculator,
  CheckCircle2,
  Compass,
  CreditCard,
  Lock,
  Moon,
  Repeat,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  TrendingUp,
  Upload,
} from "lucide-react";
import { apiFetch, refreshAccessToken, warmBackend } from "@/lib/api";
import { getAccessToken, setAuthSession, type AuthUser } from "@/lib/auth";
import { Button, Card } from "@/components/ui/primitives";
import { useUiStore } from "@/stores/ui-store";
import { IS_MOBILE_BUILD, isNativeCapacitor, isStandalonePwa } from "@/mobile/platform";

type PreviewTab = "overview" | "activity" | "ai";

const AI_PROMPTS = [
  {
    q: "How much did I save this month?",
    a: "Income ₹82,500 vs expenses ₹58,200 — you saved ₹24,300 (29.5% savings rate), beating your 20% target.",
  },
  {
    q: "Which subscriptions are active?",
    a: "3 recurring subscriptions detected totaling ₹1,167/mo: Spotify India (₹119), JioFiber (₹699), and iCloud+ (₹349).",
  },
  {
    q: "Old vs New tax regime on ₹15L?",
    a: "New Regime saves ₹31,200 more unless your combined 80C + 80D + HRA deductions exceed ₹3,75,000.",
  },
];

export default function LandingPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useUiStore();
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("overview");
  const [promptIdx, setPromptIdx] = useState(0);
  const [isNativeApp, setIsNativeApp] = useState(IS_MOBILE_BUILD);
  const [checkingNativeSession, setCheckingNativeSession] = useState(true);

  useEffect(() => {
    warmBackend();
    const appMode = IS_MOBILE_BUILD || isNativeCapacitor() || isStandalonePwa();
    setIsNativeApp(appMode);
    if (!appMode) {
      setCheckingNativeSession(false);
      return;
    }
    let active = true;
    (async () => {
      if (getAccessToken() || (await refreshAccessToken())) {
        if (active) router.replace("/dashboard");
        return;
      }
      if (active) setCheckingNativeSession(false);
    })();
    return () => {
      active = false;
    };
  }, [router]);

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

  const activeAi = AI_PROMPTS[promptIdx] ?? AI_PROMPTS[0]!;

  if (isNativeApp) {
    return (
      <div className="min-h-screen safe-pt safe-pb flex flex-col justify-between bg-[var(--bg)] fin-grid-bg px-6 py-10 text-[var(--text)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 font-bold tracking-tight">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-emerald-500 text-white shadow-md shadow-indigo-500/30">
              <Compass className="h-4.5 w-4.5" />
            </span>
            <span className="fin-gradient-text text-xl">FinPilot</span>
          </div>
          <Button variant="ghost" size="sm" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>

        <div className="mx-auto w-full max-w-sm space-y-6 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-500 via-violet-500 to-emerald-500 text-white shadow-xl shadow-indigo-500/30">
            <Compass className="h-8 w-8" />
          </div>
          <div className="space-y-2">
            <h1 className="text-3xl font-extrabold tracking-tight">
              Welcome to <span className="fin-gradient-text">FinPilot</span>
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              Track statements, subscriptions, investments, budgets, and AI insights right from your phone.
            </p>
          </div>

          {checkingNativeSession ? (
            <div className="py-6 text-sm text-[var(--text-muted)]">Checking saved session...</div>
          ) : (
            <div className="space-y-3 pt-2">
              <Link href="/login" className="block">
                <Button size="lg" className="w-full shadow-lg shadow-indigo-500/25">
                  Sign in to Account <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href="/signup" className="block">
                <Button variant="secondary" size="lg" className="w-full">
                  Create Free Account
                </Button>
              </Link>
              <Button variant="ghost" size="lg" className="w-full border border-[var(--border)]" onClick={handleTryDemo} disabled={demoLoading}>
                <Sparkles className="h-4 w-4 text-indigo-400" />
                {demoLoading ? "Starting Demo..." : "Try Instant Demo"}
              </Button>
              {error ? <p className="text-xs text-rose-500 pt-1">{error}</p> : null}
            </div>
          )}
        </div>

        <div className="text-center text-[11px] text-[var(--text-muted)]">
          Encrypted Sync • Privacy Mode Ready
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen flex flex-col overflow-x-hidden text-[var(--text)] fin-grid-bg">
      {/* Ambient Hero Glows */}
      <div className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[540px] overflow-hidden">
        <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-indigo-600/20 blur-[110px]" />
        <div className="absolute right-0 top-10 h-80 w-80 rounded-full bg-emerald-500/15 blur-[110px]" />
      </div>

      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface-solid)]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-emerald-500 text-white shadow-md shadow-indigo-500/30">
              <Compass className="h-4.5 w-4.5" />
            </span>
            <span className="fin-gradient-text text-xl">FinPilot</span>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/download"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:border-emerald-500/40 transition"
            >
              <Smartphone className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
              Get Mobile App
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

      {/* Split Interactive Hero */}
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-12 md:py-20 space-y-20">
        <section className="grid items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-300 shadow-sm">
              <Sparkles className="h-3.5 w-3.5" />
              AI-Native Personal Finance OS
            </div>

            <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-[3.4rem] leading-[1.06]">
              Your money,{" "}
              <span className="fin-gradient-text">organized &amp; intelligent.</span>
            </h1>

            <p className="text-base sm:text-lg text-[var(--text-muted)] leading-relaxed max-w-xl">
              Import bank PDF or CSV statements in seconds, track UPI spends, subscriptions, and investments automatically, and get instant answers from your AI financial copilot.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button size="lg" onClick={handleTryDemo} disabled={demoLoading} className="shadow-lg shadow-indigo-500/25">
                {demoLoading ? "Launching Demo..." : "Try Live Demo"}
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Link href="/signup">
                <Button variant="secondary" size="lg">
                  Create Free Account
                </Button>
              </Link>
              <Link href="/download">
                <Button variant="ghost" size="lg" className="border border-[var(--border)]">
                  <Smartphone className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                  Android App
                </Button>
              </Link>
            </div>

            {error ? <p className="text-sm text-rose-500">{error}</p> : null}

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
                Zero bank credentials needed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                PDF &amp; CSV instant parsing
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                Privacy-masked AI chat
              </span>
            </div>
          </div>

          {/* Interactive Live Preview Mockup */}
          <div className="lg:col-span-6">
            <div className="relative rounded-3xl border border-[var(--border-strong)] bg-[var(--surface-solid)] p-5 shadow-2xl shadow-indigo-950/30 fin-float">
              {/* Mock Window Header + Interactive Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3.5 mb-4">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
                  <span className="ml-2 text-xs font-semibold text-[var(--text-muted)]">Live Workspace Preview</span>
                </div>
                <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-0.5 text-[11px] font-medium">
                  {(
                    [
                      { id: "overview", label: "Overview" },
                      { id: "activity", label: "Auto-Sync" },
                      { id: "ai", label: "Ask AI" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setPreviewTab(t.id)}
                      className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                        previewTab === t.id
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {previewTab === "overview" ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                      <div className="text-[11px] text-[var(--text-muted)]">Net Worth</div>
                      <div className="mt-1 text-base sm:text-lg font-bold tabular-nums text-indigo-500 dark:text-indigo-400">
                        ₹14,82,400
                      </div>
                      <div className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] text-emerald-500 dark:text-emerald-400">
                        <ArrowUpRight className="h-3 w-3" /> +6.4% MoM
                      </div>
                    </div>
                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                      <div className="text-[11px] text-[var(--text-muted)]">Monthly Savings</div>
                      <div className="mt-1 text-base sm:text-lg font-bold tabular-nums text-emerald-500 dark:text-emerald-400">
                        +₹24,300
                      </div>
                      <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">29.5% rate</div>
                    </div>
                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                      <div className="text-[11px] text-[var(--text-muted)]">Health Score</div>
                      <div className="mt-1 text-base sm:text-lg font-bold tabular-nums">
                        86 <span className="text-xs font-normal text-[var(--text-muted)]">/100</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-emerald-500 dark:text-emerald-400">Excellent</div>
                    </div>
                  </div>

                  {/* Stylized Cashflow Bar Chart Preview */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">Income vs Spend Trend</span>
                      <span className="text-[var(--text-muted)]">Last 6 months</span>
                    </div>
                    <div className="grid grid-cols-6 items-end gap-2 h-28 pt-2">
                      {[
                        { m: "Jul", inc: 78, exp: 52 },
                        { m: "Aug", inc: 82, exp: 60 },
                        { m: "Sep", inc: 80, exp: 48 },
                        { m: "Oct", inc: 88, exp: 56 },
                        { m: "Nov", inc: 85, exp: 50 },
                        { m: "Dec", inc: 94, exp: 46 },
                      ].map((bar) => (
                        <div key={bar.m} className="flex flex-col items-center gap-1 h-full justify-end">
                          <div className="flex items-end gap-1 w-full justify-center h-20">
                            <div
                              className="w-2.5 rounded-t-md bg-gradient-to-t from-emerald-600 to-emerald-400"
                              style={{ height: `${bar.inc}%` }}
                            />
                            <div
                              className="w-2.5 rounded-t-md bg-gradient-to-t from-indigo-600 to-violet-400"
                              style={{ height: `${bar.exp}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-[var(--text-muted)]">{bar.m}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {previewTab === "activity" ? (
                <div className="space-y-2.5">
                  {[
                    { name: "Spotify India", tag: "Subscriptions", amount: "-₹119", color: "text-indigo-400 bg-indigo-500/12 border-indigo-500/25" },
                    { name: "Zerodha SIP (Nifty 50)", tag: "Investments -> Assets", amount: "-₹5,000", color: "text-emerald-400 bg-emerald-500/12 border-emerald-500/25" },
                    { name: "Swiggy Instamart", tag: "Food & Dining", amount: "-₹486", color: "text-amber-400 bg-amber-500/12 border-amber-500/25" },
                    { name: "Salary Credit NEFT", tag: "Income", amount: "+₹82,500", color: "text-emerald-400 bg-emerald-500/12 border-emerald-500/25" },
                  ].map((item) => (
                    <div
                      key={item.name}
                      className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-2.5"
                    >
                      <div className="space-y-1">
                        <div className="text-xs font-semibold">{item.name}</div>
                        <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${item.color}`}>
                          {item.tag}
                        </span>
                      </div>
                      <span
                        className={`text-xs font-bold tabular-nums ${
                          item.amount.startsWith("+") ? "text-emerald-500 dark:text-emerald-400" : "text-[var(--text)]"
                        }`}
                      >
                        {item.amount}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              {previewTab === "ai" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {AI_PROMPTS.map((item, i) => (
                      <button
                        key={item.q}
                        type="button"
                        onClick={() => setPromptIdx(i)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] transition cursor-pointer ${
                          promptIdx === i
                            ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-500 dark:text-indigo-300 font-medium"
                            : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        {item.q}
                      </button>
                    ))}
                  </div>
                  <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.08] p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-indigo-500 dark:text-indigo-300">
                      <Bot className="h-4 w-4" /> FinPilot AI Copilot
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--text)]">{activeAi.a}</p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* Bento Feature Showcase */}
        <section className="space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Everything your finances need in one OS</h2>
            <p className="text-sm text-[var(--text-muted)]">
              Built for real bank PDFs, instant categorization, recurring tracking, and actionable forecasts.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Upload,
                color: "text-indigo-500 dark:text-indigo-400 bg-indigo-500/12",
                title: "PDF, CSV & UPI Statement Sync",
                desc: "Layout-aware statement extraction parses multi-column tables, skips opening summaries, and removes duplicates automatically.",
              },
              {
                icon: Bot,
                color: "text-emerald-500 dark:text-emerald-400 bg-emerald-500/12",
                title: "Conversational AI Copilot",
                desc: "Ask spending, savings, and tax questions in English or Hinglish with tool transparency and PII masking.",
              },
              {
                icon: Repeat,
                color: "text-violet-500 dark:text-violet-400 bg-violet-500/12",
                title: "Auto Subscriptions & Bills",
                desc: "Detects recurring OTT, SaaS, utility bills, and EMIs from your categorized ledger with upcoming due alerts.",
              },
              {
                icon: CreditCard,
                color: "text-sky-500 dark:text-sky-400 bg-sky-500/12",
                title: "Net Worth, Investments & Cards",
                desc: "Tracks liquid balances, SIP/mutual fund investments, liabilities, and credit card cycle utilization together.",
              },
              {
                icon: TrendingUp,
                color: "text-amber-500 dark:text-amber-400 bg-amber-500/12",
                title: "Forecasts & Anomaly Alerts",
                desc: "Spot unusual spending spikes early, monitor month-end budget pace, and score financial health from 0 to 100.",
              },
              {
                icon: Calculator,
                color: "text-rose-500 dark:text-rose-400 bg-rose-500/12",
                title: "Old vs New Tax Optimizer",
                desc: "Compare progressive tax slabs with automatic deduction detection across 80C, 80D, NPS, and HRA.",
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <Card key={feat.title} interactive className="space-y-3">
                  <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${feat.color}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-semibold text-base">{feat.title}</h3>
                  <p className="text-sm text-[var(--text-muted)] leading-relaxed">{feat.desc}</p>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Security & Quick CTA */}
        <section className="rounded-3xl border border-[var(--border-strong)] bg-gradient-to-br from-indigo-500/10 via-[var(--surface)] to-emerald-500/10 p-6 sm:p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-500 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4" /> Privacy-First Architecture
            </div>
            <h3 className="text-xl sm:text-2xl font-bold tracking-tight">
              Your data stays yours — export or wipe anytime.
            </h3>
            <p className="text-sm text-[var(--text-muted)]">
              Protected by Row-Level Security, PII masking before AI prompts, one-tap ₹ masking, and zero bank password scraping.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <Button size="lg" onClick={handleTryDemo} disabled={demoLoading}>
              {demoLoading ? "Starting..." : "Launch Demo"}
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Link href="/download">
              <Button variant="secondary" size="lg">
                <Smartphone className="h-4 w-4" /> Download App
              </Button>
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--border)] bg-[var(--surface-solid)]/60 py-6 text-xs text-[var(--text-muted)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
            <span>FinPilot — Personal Finance OS (Informational analytics only).</span>
          </div>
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
