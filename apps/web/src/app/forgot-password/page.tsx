"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { Button, Card } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

interface VerifyEmailResponse {
  success: boolean;
  message: string;
  data?: {
    resetToken?: string;
    email?: string;
    fullName?: string | null;
  };
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [verifiedEmail, setVerifiedEmail] = useState<string>("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const onVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiFetch<VerifyEmailResponse>("/api/auth/forgot-password", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ email: email.trim() }),
      });
      if (!res.data?.resetToken) {
        throw new Error("Could not initialize password reset session.");
      }
      setResetToken(res.data.resetToken);
      setVerifiedEmail(res.data.email || email.trim());
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not find an account with that email.",
      );
    } finally {
      setLoading(false);
    }
  };

  const onResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!resetToken) {
      setErrorMsg("Reset session missing. Please re-enter your email.");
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
          body: JSON.stringify({ token: resetToken, password }),
        },
      );
      setDoneMsg(
        res.message || "Your password has been updated. You can now sign in.",
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not update password.",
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
            {resetToken ? <KeyRound className="h-5 w-5" /> : <Mail className="h-5 w-5" />}
          </div>
          <h1 className="text-xl font-bold">
            {doneMsg
              ? "Password Updated"
              : resetToken
                ? "Set New Password"
                : "Reset Your Password"}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            {doneMsg
              ? "You can now sign in with your new password."
              : resetToken
                ? `Resetting password for ${verifiedEmail}`
                : "Enter your registered email address to reset your password right away."}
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
                <div className="font-semibold text-emerald-300">All set!</div>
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
        ) : resetToken ? (
          <form onSubmit={onResetPassword} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium">New Password</label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 12 characters"
                  className="fin-input w-full px-3 py-2 pr-10 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)]"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">Confirm New Password</label>
              <div className="relative">
                <input
                  type={showConfirm ? "text" : "password"}
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="fin-input w-full px-3 py-2 pr-10 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)]"
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Updating Password..." : "Update Password"}
            </Button>

            <button
              type="button"
              onClick={() => {
                setResetToken(null);
                setPassword("");
                setConfirmPassword("");
                setErrorMsg(null);
              }}
              className="w-full text-center text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Use a different email
            </button>
          </form>
        ) : (
          <form onSubmit={onVerifyEmail} className="space-y-4">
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
              {loading ? "Checking Account..." : "Continue"}
            </Button>
          </form>
        )}

        <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
          <Link href="/login" className="inline-flex items-center gap-1 text-indigo-400 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
          </Link>
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Instant Reset
          </span>
        </div>
      </Card>
    </div>
  );
}
