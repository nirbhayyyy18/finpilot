import Link from "next/link";
import { Card } from "@/components/ui/primitives";

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <Link href="/" className="text-sm text-indigo-400 hover:underline">&larr; Back to FinPilot</Link>
      <Card className="space-y-4">
        <h1 className="text-2xl font-bold">Privacy Policy (India DPDP Act Aware)</h1>
        <p className="text-sm text-[var(--text-muted)]">
          FinPilot collects only the account, transaction, budget, goal, and tax profile data you explicitly enter or upload.
          We never ask for or store your banking login credentials, netbanking passwords, or OTPs.
        </p>
        <h2 className="font-semibold">AI & Third-Party Disclosure</h2>
        <p className="text-sm text-[var(--text-muted)]">
          When you use the AI Assistant or optional LLM fallback categorization, FinPilot runs PII masking (removing PAN, Aadhaar,
          phone numbers, emails, and long account numbers) before calling Google Gemini API. Demo Mode uses 100% synthetic data.
        </p>
        <h2 className="font-semibold">Your Rights</h2>
        <p className="text-sm text-[var(--text-muted)]">
          You can export all your financial data in JSON/CSV format or permanently delete your account and all associated records
          anytime from Settings &rarr; Privacy & Data.
        </p>
      </Card>
    </div>
  );
}
