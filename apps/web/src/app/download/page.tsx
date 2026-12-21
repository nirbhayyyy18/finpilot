"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BellRing, CheckCircle2, Download, ShieldCheck, Smartphone, Sparkles } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui/primitives";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const GITHUB_RELEASE_API =
  "https://api.github.com/repos/nirbhayyyy18/finpilot/releases/tags/apk-latest";
const DIRECT_APK_URL =
  "https://github.com/nirbhayyyy18/finpilot/releases/download/apk-latest/finpilot-android.apk";

export default function DownloadPage() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaInstalled, setPwaInstalled] = useState(false);
  const [localApkAvailable, setLocalApkAvailable] = useState(false);
  const [releaseApkUrl, setReleaseApkUrl] = useState<string | null>(null);
  const [apkSizeMb, setApkSizeMb] = useState<string | null>(null);
  const [apkUpdatedLabel, setApkUpdatedLabel] = useState<string | null>(null);
  const [installMsg, setInstallMsg] = useState<string | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    fetch("/downloads/finpilot.apk", { method: "HEAD" })
      .then((res) => {
        if (res.ok) setLocalApkAvailable(true);
      })
      .catch(() => {
        // Use release asset URL
      });

    fetch(GITHUB_RELEASE_API)
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as {
          updated_at?: string;
          assets?: Array<{ name: string; size: number; updated_at?: string; browser_download_url: string }>;
        };
        const apk = json.assets?.find((a) => a.name.endsWith(".apk"));
        if (apk?.browser_download_url) {
          const stamp = apk.updated_at || json.updated_at || "";
          setReleaseApkUrl(stamp ? `${apk.browser_download_url}?v=${encodeURIComponent(stamp)}` : apk.browser_download_url);
          setApkSizeMb((apk.size / (1024 * 1024)).toFixed(1));
          if (stamp) {
            setApkUpdatedLabel(new Date(stamp).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }));
          }
        }
      })
      .catch(() => {
        // Fallback to direct release URL
      });

    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) {
      setInstallMsg(
        "Tap your browser menu (⋮) in Chrome and select Install App / Add to Home Screen to launch FinPilot full-screen.",
      );
      return;
    }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setPwaInstalled(true);
      setInstallPrompt(null);
      setInstallMsg("FinPilot has been installed to your home screen!");
    }
  };

  const apkHref = localApkAvailable ? "/downloads/finpilot.apk" : releaseApkUrl || DIRECT_APK_URL;

  return (
    <div className="min-h-screen fin-grid-bg flex flex-col justify-center px-4 py-10">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="text-sm font-medium text-indigo-500 dark:text-indigo-400 hover:underline">
            &larr; Back to FinPilot
          </Link>
          <Badge variant="info">Android &amp; Mobile App</Badge>
        </div>

        <Card className="space-y-6 p-6 sm:p-8 border-[var(--border-strong)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-emerald-500 text-white shadow-lg shadow-indigo-500/25">
                <Smartphone className="h-7 w-7" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight">FinPilot for Mobile</h1>
                <p className="text-sm text-[var(--text-muted)]">
                  Download the Android APK directly or install the instant web app on your phone.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href={apkHref}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 text-sm font-semibold text-white shadow-md shadow-emerald-600/20 hover:from-emerald-500 hover:to-teal-500 transition"
            >
              <Download className="h-4 w-4" />
              Download Android APK {apkSizeMb ? `(${apkSizeMb} MB)` : ""}
            </a>
            <Button size="lg" variant="secondary" onClick={() => void handleInstallPwa()}>
              <Smartphone className="h-4 w-4" />
              {pwaInstalled ? "Installed" : "Install Web App (PWA)"}
            </Button>
          </div>
          {apkUpdatedLabel ? (
            <p className="text-xs text-[var(--text-muted)]">
              Latest Android build: {apkUpdatedLabel}. Uninstall any previous FinPilot app/shortcut before installing if updating.
            </p>
          ) : null}

          {installMsg ? (
            <div className="flex items-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-600 dark:text-indigo-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400" />
              <span>{installMsg}</span>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3 pt-2">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-indigo-500 dark:text-indigo-400">
                <Sparkles className="h-3.5 w-3.5" /> Full Sync
              </div>
              <p className="text-[var(--text-muted)]">Same account, statements, budgets, and AI Copilot across web and phone.</p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-500 dark:text-emerald-400">
                <BellRing className="h-3.5 w-3.5" /> Phone Alerts
              </div>
              <p className="text-[var(--text-muted)]">Receive budget limits, bills, and anomaly alerts in your phone notification tray.</p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-sky-500 dark:text-sky-400">
                <ShieldCheck className="h-3.5 w-3.5" /> HTTPS Encrypted
              </div>
              <p className="text-[var(--text-muted)]">One-tap ₹ balance masking and rotated session security built in.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[var(--border)]">
            <Link href="/dashboard">
              <Button>Open Web Dashboard</Button>
            </Link>
            <Link href="/notifications">
              <Button variant="ghost">Notification Settings</Button>
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
