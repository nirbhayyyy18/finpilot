import Link from "next/link";
import { Card } from "@/components/ui/primitives";

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <Link href="/" className="text-sm text-indigo-400 hover:underline">
        &larr; Back to FinPilot
      </Link>
      <Card className="space-y-4">
        <h1 className="text-2xl font-bold">Terms of Use &amp; Disclaimer</h1>
        <p className="text-sm text-[var(--text-muted)]">
          FinPilot is an informational personal finance tool. Forecasts, health scores, AI assistant replies, and Old vs New
          tax regime comparisons are educational estimates only and do not constitute regulated financial, investment, tax,
          or legal advice.
        </p>
        <p className="text-sm text-[var(--text-muted)]">
          Please verify statutory tax calculations against the official Income Tax Department portal before filing returns.
        </p>
      </Card>
    </div>
  );
}
