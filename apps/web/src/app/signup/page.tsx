"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Compass, Eye, EyeOff } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { setAuthSession, type AuthUser } from "@/lib/auth";
import { Button, Card } from "@/components/ui/primitives";

export default function SignupPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const strengthLabel =
    password.length >= 14 ? "Strong" : password.length >= 10 ? "Good" : password.length > 0 ? "Min 10 chars" : "";

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentAccepted) {
      setError("Please review and accept the data processing consent.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: { user: AuthUser; accessToken: string } }>(
        "/api/auth/register",
        {
          method: "POST",
          skipAuth: true,
          body: JSON.stringify({ fullName, email, password }),
        },
      );
      setAuthSession(res.data.accessToken, res.data.user);
      router.push("/onboarding");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create account.");
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] p-4">
      <Card className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-bold">
            <Compass className="h-5 w-5 text-indigo-500" />
            <span>FinPilot</span>
          </Link>
          <Link href="/login" className="text-xs text-indigo-400 hover:underline">
            Already have an account?
          </Link>
        </div>

        <div>
          <h1 className="text-xl font-bold">Create your FinPilot account</h1>
          <p className="text-sm text-[var(--text-muted)]">Start tracking & forecasting in under a minute.</p>
        </div>

        <form onSubmit={onSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium">Full name</label>
            <input
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Rohan Sharma"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="rohan@example.com"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs">
              <label className="font-medium">Password</label>
              <span className="text-[var(--text-muted)]">{strengthLabel}</span>
            </div>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={12}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 12 characters"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 pr-10 text-sm outline-none focus:border-indigo-500"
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

          <label className="flex items-start gap-2 text-xs text-[var(--text-muted)]">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I consent to FinPilot processing my uploaded statements for personal finance analytics & AI chat (with PII masking). See{" "}
              <Link href="/privacy" className="text-indigo-400 hover:underline">Privacy Policy</Link>.
            </span>
          </label>

          {error ? <p className="text-xs text-rose-400">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Creating account..." : "Create Account"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
