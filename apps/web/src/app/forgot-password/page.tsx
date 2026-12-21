"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, Mail, ShieldCheck } from "lucide-react";
import { Button, Card } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

interface ForgotPasswordResponse {
  success: boolean;
  message: string;
  data?: {
    previewResetUrl?: string;
  };
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [previewResetUrl, setPreviewResetUrl] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSentMessage(null);
    setPreviewResetUrl(null);
    setLoading(true);

    try {
      const res = await apiFetch<ForgotPasswordResponse>("/api/auth/forgot-password", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ email: email.trim() }),
      });
      setSentMessage(
        res.message ||
          "If an account exists for that email address, a password reset link has been sent.",
      );
      if (res.data?.previewResetUrl) {
        setPreviewResetUrl(res.data.previewResetUrl);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not send password reset email.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md space-y-6 p-7">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-emerald-500 text-white font-bold shadow-lg shadow-indigo-500/20">
            <Mail className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold">Reset Your Password</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Enter your account email and we will send you a secure reset link.
          </p>
        </div>

        {errorMsg ? (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            {errorMsg}
          </div>
        ) : null}

        {sentMessage ? (
          <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div className="space-y-1">
                <div className="font-semibold text-emerald-300">Check your inbox</div>
                <p className="leading-relaxed">{sentMessage}</p>
              </div>
            </div>
            {previewResetUrl ? (
              <div className="pt-1">
                <a
                  href={previewResetUrl}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500"
                >
                  Open Reset Link (Local Dev Preview)
                </a>
              </div>
            ) : null}
          </div>
        ) : null}

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Registered Email</label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="fin-input w-full px-3 py-2 text-sm"
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading || !email.trim()}>
            {loading ? "Sending Reset Link..." : "Send Reset Link"}
          </Button>
        </form>

        <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
          <Link href="/login" className="inline-flex items-center gap-1 text-indigo-400 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
          </Link>
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Link expires in 30m
          </span>
        </div>
      </Card>
    </div>
  );
}
