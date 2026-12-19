"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Card({
  children,
  className = "",
  interactive = false,
}: {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
}) {
  return (
    <div
      className={`fin-card ${interactive ? "fin-card-interactive" : ""} rounded-2xl p-5 ${className}`}
    >
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  tone = "neutral",
  icon,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "income" | "expense" | "warning" | "primary";
  icon?: ReactNode;
}) {
  const toneClass =
    tone === "income"
      ? "text-emerald-500 dark:text-emerald-400"
      : tone === "expense"
        ? "text-rose-500 dark:text-rose-400"
        : tone === "warning"
          ? "text-amber-500 dark:text-amber-400"
          : tone === "primary"
            ? "text-indigo-500 dark:text-indigo-400"
            : "text-[var(--text)]";

  const accentBar =
    tone === "income"
      ? "from-emerald-500/80 via-teal-400/50 to-transparent"
      : tone === "expense"
        ? "from-rose-500/80 via-pink-500/40 to-transparent"
        : tone === "warning"
          ? "from-amber-500/80 via-orange-400/40 to-transparent"
          : "from-indigo-500/80 via-violet-500/40 to-transparent";

  return (
    <Card interactive className="relative overflow-hidden flex flex-col justify-between gap-2.5">
      <div className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${accentBar}`} />
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--text-muted)]">
        <span className="truncate">{label}</span>
        {icon ? (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] border border-[var(--border)]">
            {icon}
          </span>
        ) : null}
      </div>
      <div className={`text-2xl font-bold tracking-tight tabular-nums ${toneClass}`}>
        {value}
      </div>
      {sub ? <div className="text-xs text-[var(--text-muted)] leading-snug">{sub}</div> : null}
    </Card>
  );
}

export function Badge({
  children,
  variant = "neutral",
}: {
  children: ReactNode;
  variant?: "neutral" | "income" | "expense" | "warning" | "info";
}) {
  const styles = {
    neutral: "bg-[var(--surface-2)] text-[var(--text-muted)] border-[var(--border)]",
    income: "bg-emerald-500/12 text-emerald-500 dark:text-emerald-400 border-emerald-500/25",
    expense: "bg-rose-500/12 text-rose-500 dark:text-rose-400 border-rose-500/25",
    warning: "bg-amber-500/12 text-amber-500 dark:text-amber-300 border-amber-500/25",
    info: "bg-indigo-500/12 text-indigo-500 dark:text-indigo-300 border-indigo-500/25",
  }[variant];

  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide ${styles}`}>
      {children}
    </span>
  );
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}) {
  const v = {
    primary:
      "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-500/25 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.99] disabled:opacity-50",
    secondary:
      "border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)] disabled:opacity-50",
    ghost:
      "text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] disabled:opacity-50",
    danger:
      "bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow-sm shadow-rose-500/20 hover:from-rose-500 hover:to-pink-500 disabled:opacity-50",
  }[variant];

  const s = {
    sm: "h-8 px-3 text-xs",
    md: "h-9 px-4 text-sm",
    lg: "h-11 px-5 text-sm",
  }[size];

  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all duration-150 cursor-pointer disabled:cursor-not-allowed ${v} ${s} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function ProgressBar({
  percent,
  tone = "primary",
  pacePercent,
}: {
  percent: number;
  tone?: "primary" | "income" | "warning" | "expense";
  pacePercent?: number;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const barColor =
    tone === "expense"
      ? "bg-gradient-to-r from-rose-500 to-pink-500"
      : tone === "warning"
        ? "bg-gradient-to-r from-amber-500 to-orange-400"
        : tone === "income"
          ? "bg-gradient-to-r from-emerald-500 to-teal-400"
          : "bg-gradient-to-r from-indigo-500 to-violet-500";

  return (
    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)] border border-[var(--border)]">
      <div className={`h-full rounded-full transition-all duration-300 ${barColor}`} style={{ width: `${clamped}%` }} />
      {pacePercent !== undefined ? (
        <div
          title={`Ideal pace today: ${pacePercent.toFixed(0)}%`}
          className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
          style={{ left: `${Math.max(0, Math.min(100, pacePercent))}%` }}
        />
      ) : null}
    </div>
  );
}

export function Skeleton({ className = "h-6 w-full" }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-[var(--surface-2)] ${className}`} />;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center justify-center py-12 text-center">
      <div className="mb-3 h-10 w-10 rounded-full bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 font-bold">
        ₹
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-[var(--text-muted)]">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </Card>
  );
}
