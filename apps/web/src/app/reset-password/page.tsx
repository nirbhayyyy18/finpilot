"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, KeyRound } from "lucide-react";
import { Button, Card } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

export default function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const t = new URLSearchParams(window.location.search).get("token") ?? "";
      if (t) setToken(t);
    }
  }, []);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!token.trim()) {
      setErrorMsg("Reset token is missing. Please open the link from your email again.");
      return;
    }
    if (password.length < 12) {
      setErrorMsg("Password must be at least 12 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(
        "/api/auth/reset-password",
        {
          method: "POST",
          skipAuth: true,
          body: JSON.stringify({ token: token.trim(), password }),
        },
      );
      setDoneMsg(
        res.message || "Your password has been updated. You can now sign in.",
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not reset password.",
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
            <KeyRound className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold">Choose a New Password</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Create a strong password (minimum 12 characters) for your FinPilot account.
          </p>
        </div>

        {errorMsg ? (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            {errorMsg}
          </div>
        ) : null}

        {doneMsg ? (
          <div className="space-y-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div className="space-y-1">
                <div className="font-semibold text-emerald-300">Password Updated</div>
                <p className="leading-relaxed">{doneMsg}</p>
              </div>
            </div>
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500"
            >
              Sign In with New Password
            </Link>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            {!token ? (
              <div>
                <label className="mb-1 block text-xs font-medium">Reset Token</label>
                <input
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste reset token from your email"
                  className="fin-input w-full px-3 py-2 text-sm"
                />
              </div>
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-medium">New Password</label>
              <input
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 12 characters"
                className="fin-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                className="fin-input w-full px-3 py-2 text-sm"
              />
            </div>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Updating Password..." : "Update Password"}
            </Button>
          </form>
        )}

        <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
          <Link href="/login" className="inline-flex items-center gap-1 text-indigo-400 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
          </Link>
          <Link href="/forgot-password" className="text-indigo-400 hover:underline">
            Request new link
          </Link>
        </div>
      </Card>
    </div>
  );
}
