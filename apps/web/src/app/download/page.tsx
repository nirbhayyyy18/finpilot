"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, Download, ShieldCheck, Smartphone, Terminal } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui/primitives";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function DownloadPage() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaInstalled, setPwaInstalled] = useState(false);
  const [apkAvailable, setApkAvailable] = useState(false);
  const [installMsg, setInstallMsg] = useState<string | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    // Check if an APK artifact was compiled & placed in public/downloads/finpilot.apk
    fetch("/downloads/finpilot.apk", { method: "HEAD" })
      .then((res) => {
        if (res.ok) setApkAvailable(true);
      })
      .catch(() => {
        // APK not compiled into public/downloads yet
      });

    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) {
      setInstallMsg(
        "Open FinPilot in Chrome/Edge on Android or Desktop and choose Menu -> Install App / Add to Home Screen.",
      );
      return;
    }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setPwaInstalled(true);
      setInstallPrompt(null);
      setInstallMsg("FinPilot installed as an app!");
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <Link href="/" className="text-sm text-indigo-400 hover:underline">
          &larr; Back to FinPilot
        </Link>
        <Badge variant="info">Android APK &amp; Installable Web App</Badge>
      </div>

      <Card className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500/20 to-emerald-500/20 border border-indigo-500/30 text-indigo-400">
              <Smartphone className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Get FinPilot on Mobile</h1>
              <p className="text-sm text-[var(--text-muted)]">
                Install immediately as a standalone mobile/desktop app or build the Capacitor Android APK.
              </p>
            </div>
          </div>

          {apkAvailable ? (
            <a
              href="/downloads/finpilot.apk"
              download="FinPilot.apk"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 text-sm font-medium text-white shadow-sm hover:from-emerald-500 hover:to-teal-500"
            >
              <Download className="h-4 w-4" /> Download FinPilot.apk
            </a>
          ) : (
            <Button onClick={() => void handleInstallPwa()}>
              <Download className="h-4 w-4" />
              {pwaInstalled ? "Installed" : "Install App (PWA)"}
            </Button>
          )}
        </div>

        {installMsg ? (
          <div className="flex items-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{installMsg}</span>
          </div>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold">
                <Download className="h-4 w-4 text-emerald-400" />
                <span>Capacitor Android APK</span>
              </div>
              <Badge variant={apkAvailable ? "income" : "warning"}>
                {apkAvailable ? "APK Ready" : "Requires Android SDK"}
              </Badge>
            </div>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Preconfigured with static export (<code className="text-indigo-300">MOBILE_EXPORT=1</code>), mobile token
              rotation (<code className="text-indigo-300">X-Client: mobile</code>), biometric unlock helper, and push hooks.
              {apkAvailable
                ? " Compiled APK is ready for direct sideload installation."
                : " This machine does not have Android SDK installed yet; build the APK via Android Studio or the included GitHub Actions workflow."}
            </p>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 font-mono text-[11px] text-[var(--text-muted)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text)] font-sans font-medium mb-1">
                <Terminal className="h-3.5 w-3.5 text-indigo-400" /> Build from apps/web
              </div>
              <div>npm run build:mobile</div>
              <div>npx cap add android &amp;&amp; npx cap sync android</div>
              <div>cd android &amp;&amp; ./gradlew assembleDebug</div>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="h-4 w-4 text-indigo-400" />
              <span>Security &amp; Mobile Features</span>
            </div>
            <ul className="space-y-2 text-xs text-[var(--text-muted)] list-disc pl-4 leading-relaxed">
              <li>All API traffic uses HTTPS/TLS in production with HttpOnly cookies on web and mobile header refresh rotation.</li>
              <li>Privacy masking hides <span className="font-semibold text-[var(--text)]">₹</span> balances across all screens in one tap.</li>
              <li>Full JSON data export &amp; permanent account deletion available anytime in Settings.</li>
              <li>Android CI workflow included at <code className="text-indigo-300">.github/workflows/android-apk.yml</code> to build downloadable APKs automatically.</li>
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-1">
          <Link
            href="/dashboard"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-sm font-medium text-white shadow-sm hover:from-indigo-500 hover:to-violet-500"
          >
            Open Web Dashboard
          </Link>
          <Link
            href="/signup"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 text-sm font-medium hover:bg-[var(--surface-hover)]"
          >
            Create Account
          </Link>
        </div>
      </Card>
    </div>
  );
}
