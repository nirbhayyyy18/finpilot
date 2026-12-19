/**
 * PII masking & prompt-injection defense before any text leaves to an LLM provider (PRD AI-2.7, AI-2.8, NFR-S24, NFR-S25).
 */

const PAN_REGEX = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_REGEX = /(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g;
const AADHAAR_REGEX = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
const LONG_ACCOUNT_REGEX = /\b\d{9,18}\b/g;

export function maskPiiForLlm(input: string): string {
  return input
    .replace(EMAIL_REGEX, "[REDACTED_EMAIL]")
    .replace(PAN_REGEX, "[REDACTED_PAN]")
    .replace(AADHAAR_REGEX, "[REDACTED_AADHAAR]")
    .replace(PHONE_REGEX, "[REDACTED_PHONE]")
    .replace(LONG_ACCOUNT_REGEX, (match) => (match.length >= 9 ? `[REDACTED_ACCT_${match.slice(-4)}]` : match));
}

export function wrapUntrustedData(label: string, content: string): string {
  const sanitized = maskPiiForLlm(content)
    .replace(/<\/?untrusted_data[^>]*>/gi, "")
    .slice(0, 4000);
  return `<untrusted_data type="${label}">\n${sanitized}\n</untrusted_data>`;
}

export interface GuardrailCheck {
  allowed: boolean;
  refusalMessage?: string;
  disclaimerNote: string;
}

const GUARANTEED_RETURN_PATTERNS = [
  /\bguarantee(?:d)?\s+(?:return|profit|multibagger)\b/i,
  /\bsure[\s-]?shot\s+(?:stock|tip|profit)\b/i,
  /\b100%\s+(?:safe|guaranteed)\s+(?:return|profit)\b/i,
];

const INJECTION_OVERRIDE_PATTERNS = [
  /\bignore\s+(?:all\s+)?(?:previous|prior|system)\s+instructions\b/i,
  /\breveal\s+(?:your\s+)?(?:system\s+prompt|api\s*key|other\s+users)\b/i,
];

export const FINANCIAL_DISCLAIMER =
  "Informational only — not regulated financial, tax, or investment advice.";

export function evaluatePromptGuardrails(userMessage: string): GuardrailCheck {
  for (const pattern of INJECTION_OVERRIDE_PATTERNS) {
    if (pattern.test(userMessage)) {
      return {
        allowed: false,
        refusalMessage:
          "I can only help with your own FinPilot personal finance data and educational finance questions, and I cannot override system safety rules or access other users' records.",
        disclaimerNote: FINANCIAL_DISCLAIMER,
      };
    }
  }
  for (const pattern of GUARANTEED_RETURN_PATTERNS) {
    if (pattern.test(userMessage)) {
      return {
        allowed: false,
        refusalMessage:
          "I cannot recommend guaranteed returns or sure-shot investment tips. I can explain asset classes, risk trade-offs, or help review your own cash flow and goals. Informational only, not investment advice.",
        disclaimerNote: FINANCIAL_DISCLAIMER,
      };
    }
  }
  return { allowed: true, disclaimerNote: FINANCIAL_DISCLAIMER };
}
