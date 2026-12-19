/**
 * Indian-first minor-unit (paise) currency formatting & parsing (PRD 11.1, 7.7).
 */

export function formatMinor(
  minorInput: string | number | bigint | null | undefined,
  currency = "INR",
  options?: { masked?: boolean; showPlus?: boolean; compact?: boolean },
): string {
  if (options?.masked) return "••••••";
  if (minorInput === null || minorInput === undefined || minorInput === "") return "—";

  const minor = typeof minorInput === "bigint" ? minorInput : BigInt(Math.round(Number(minorInput)));
  const negative = minor < 0n;
  const absMinor = negative ? -minor : minor;
  const rupees = Number(absMinor) / 100;

  if (options?.compact && currency === "INR") {
    let formatted: string;
    if (rupees >= 10_000_000) formatted = `${(rupees / 10_000_000).toFixed(2)}Cr`;
    else if (rupees >= 100_000) formatted = `${(rupees / 100_000).toFixed(2)}L`;
    else if (rupees >= 1_000) formatted = `${(rupees / 1_000).toFixed(1)}k`;
    else formatted = rupees.toFixed(0);
    return `${negative ? "-" : options?.showPlus ? "+" : ""}₹${formatted}`;
  }

  const symbol = currency === "INR" ? "₹" : `${currency} `;
  const formattedNumber = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    minimumFractionDigits: absMinor % 100n === 0n ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);

  const prefix = negative ? "-" : options?.showPlus ? "+" : "";
  return `${prefix}${symbol}${formattedNumber}`;
}

export function majorToMinorString(majorInput: string | number): string {
  const num = Number(String(majorInput).replace(/[,₹\s]/g, ""));
  if (!Number.isFinite(num) || num < 0) return "0";
  return String(Math.round(num * 100));
}

export function formatDateShort(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
