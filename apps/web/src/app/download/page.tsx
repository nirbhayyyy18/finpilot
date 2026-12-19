"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BellRing, CheckCircle2, Download, ExternalLink, ShieldCheck, Smartphone } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui/primitives";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const GITHUB_APK_RELEASE_URL =
  "https://github.com/nirbhayyyy18/finpilot/releases/latest/download/finpilot-android.apk";
const GITHUB_ACTIONS_URL =
  "https://github.com/nirbhayyyy18/finpilot/actions/workflows/android-apk.yml";

export default function DownloadPage() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaInstalled, setPwaInstalled] = useState(false);
  const [localApkAvailable, setLocalApkAvailable] = useState(false);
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
        // Not bundled locally; use GitHub Release APK link
      });

    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) {
      setInstallMsg(
        "On Android Chrome, tap the browser menu (⋮) -> Install app / Add to Home screen for an instant standalone app with notifications.",
      );
      return;
    }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setPwaInstalled(true);
      setInstallPrompt(null);
      setInstallMsg("FinPilot installed as an app on your device!");
    }
  };

  const apkHref = localApkAvailable ? "/downloads/finpilot.apk" : GITHUB_APK_RELEASE_URL;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <Link href="/" className="text-sm font-medium text-indigo-500 dark:text-indigo-400 hover:underline">
          &larr; Back to FinPilot
        </Link>
        <Badge variant="info">Android APK &amp; Mobile PWA</Badge>
      </div>

      <Card className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500/20 to-emerald-500/20 border border-indigo-500/30 text-indigo-500 dark:text-indigo-400">
              <Smartphone className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Get FinPilot on Your Phone</h1>
              <p className="text-sm text-[var(--text-muted)]">
                Download the Android APK or install FinPilot directly from Chrome for instant home-screen access.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={apkHref}
              download="finpilot-android.apk"
              target={localApkAvailable ? undefined : "_blank"}
              rel={localApkAvailable ? undefined : "noopener noreferrer"}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 text-sm font-medium text-white shadow-sm hover:from-emerald-500 hover:to-teal-500"
            >
              <Download className="h-4 w-4" /> Download Android APK
            </a>
            <Button variant="secondary" onClick={() => void handleInstallPwa()}>
              <Smartphone className="h-4 w-4" />
              {pwaInstalled ? "Installed" : "Install Web App (PWA)"}
            </Button>
          </div>
        </div>

        {installMsg ? (
          <div className="flex items-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-600 dark:text-indigo-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400" />
            <span>{installMsg}</span>
          </div>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold">
                <Download className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                <span>Android APK (Capacitor)</span>
              </div>
              <Badge variant="income">Auto-built via GitHub CI</Badge>
            </div>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              The <strong>Download Android APK</strong> button fetches the latest <code className="text-indigo-500 dark:text-indigo-300">finpilot-android.apk</code> published by GitHub Actions, pre-wired to your live Render API.
            </p>
            <a
              href={GITHUB_ACTIONS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-500 dark:text-indigo-400 hover:underline"
            >
              Check APK build status on GitHub Actions <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3">
            <div className="flex items-center gap-2 font-semibold">
              <BellRing className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
              <span>Phone Notifications &amp; Privacy</span>
            </div>
            <ul className="space-y-2 text-xs text-[var(--text-muted)] list-disc pl-4 leading-relaxed">
              <li>Enable phone alerts inside <strong>Notifications</strong> to receive budget, anomaly, and bill alerts on your device.</li>
              <li>Privacy masking hides <span className="font-semibold text-[var(--text)]">₹</span> balances across all screens in one tap.</li>
              <li>Install as a PWA anytime via Chrome menu (&vellip; &rarr; Install app) if you don&apos;t want to sideload an APK.</li>
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-3">
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center justify-center rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-sm font-medium text-white shadow-sm hover:from-indigo-500 hover:to-violet-500"
            >
              Open Web Dashboard
            </Link>
            <Link
              href="/notifications"
              className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 text-sm font-medium hover:bg-[var(--surface-hover)]"
            >
              Notification Settings
            </Link>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" /> HTTPS/TLS encrypted
          </span>
        </div>
      </Card>
    </div>
  );
}
