"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Compass, Eye, EyeOff, Sparkles } from "lucide-react";
import { apiFetch, warmBackend } from "@/lib/api";
import { setAuthSession, type AuthUser } from "@/lib/auth";
import { Button, Card } from "@/components/ui/primitives";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    warmBackend();
  }, []);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: { user: AuthUser; accessToken: string } }>(
        "/api/auth/login",
        {
          method: "POST",
          skipAuth: true,
          body: JSON.stringify({ email, password }),
        },
      );
      setAuthSession(res.data.accessToken, res.data.user);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid email or password.");
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: { user: AuthUser; accessToken: string } }>(
        "/api/auth/demo",
        { method: "POST", skipAuth: true },
      );
      setAuthSession(res.data.accessToken, res.data.user);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start demo.");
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
          <Link href="/signup" className="text-xs text-indigo-400 hover:underline">
            Create account
          </Link>
        </div>

        <div>
          <h1 className="text-xl font-bold">Welcome back</h1>
          <p className="text-sm text-[var(--text-muted)]">Sign in to your personal finance workspace.</p>
        </div>

        <form onSubmit={onSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-medium">Password</label>
              <Link href="/forgot-password" className="text-xs text-indigo-400 hover:underline">
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={10}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••"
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
          {error ? <p className="text-xs text-rose-400">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Signing in..." : "Sign in"}
          </Button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-[var(--border)]" />
          <span className="mx-3 text-xs text-[var(--text-muted)]">or</span>
          <div className="flex-grow border-t border-[var(--border)]" />
        </div>

        <Button variant="secondary" className="w-full" onClick={handleDemo} disabled={loading}>
          <Sparkles className="h-4 w-4 text-indigo-400" />
          Try Live Demo (No Signup)
        </Button>
      </Card>
    </div>
  );
}
