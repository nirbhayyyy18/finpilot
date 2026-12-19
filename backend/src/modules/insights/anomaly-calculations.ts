export interface AnomalyScanTransaction {
  id: string;
  categoryId: string | null;
  amountMinor: bigint;
  occurredAt: Date;
  merchantName: string | null;
  rawDescription: string;
  currency: string;
}

export interface AnomalyScanRecurring {
  merchantName: string;
  avgAmountMinor: bigint;
  kind: string;
  status: string;
}

export interface AnomalyCandidate {
  transactionId: string;
  type: "spike" | "duplicate" | "new_merchant" | "price_hike";
  severity: "high" | "medium" | "low";
  score: number;
  explanation: Record<string, unknown>;
}

const NOISE_FLOOR_MINOR = 50_000n; // INR 500
const NEW_MERCHANT_FLOOR_MINOR = 200_000n; // INR 2,000
const DAY_MS = 86_400_000;

function medianNumber(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function normalizeMerchantKey(txn: Pick<AnomalyScanTransaction, "merchantName" | "rawDescription">): string {
  return (txn.merchantName || txn.rawDescription)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Multi-rule anomaly detector per PRD Section 11.12 & AI-4:
 * 1. Robust z-score (median + MAD) per category with noise floor & feedback relaxation
 * 2. Duplicate charge (same merchant + amount within 24h)
 * 3. New merchant + high amount (>3x user median & >INR 2,000)
 * 4. Subscription price hike (>=10% over recurring average)
 * Enforces maxWeeklyAlerts throttle (default 5/week).
 */
export function detectAnomalyCandidates(input: {
  transactions: AnomalyScanTransaction[];
  existingAnomalyTxnIds: Set<string>;
  dismissedCategories?: Set<string>;
  dismissedMerchants?: Set<string>;
  recurringSeries?: AnomalyScanRecurring[];
  recentAlertsCount7d?: number;
  maxWeeklyAlerts?: number;
  recentWindowStart?: Date;
}): AnomalyCandidate[] {
  const candidates: AnomalyCandidate[] = [];
  const seenCandidateTxns = new Set<string>(input.existingAnomalyTxnIds);
  const dismissedCats = input.dismissedCategories ?? new Set<string>();
  const dismissedMerchants = input.dismissedMerchants ?? new Set<string>();
  const recentWindowStart = input.recentWindowStart ?? new Date(Date.now() - 30 * DAY_MS);

  // 1. Per-category robust z-score (median + MAD)
  const byCategoryAndCurrency = new Map<string, AnomalyScanTransaction[]>();
  for (const row of input.transactions) {
    if (!row.categoryId) continue;
    const key = `${row.categoryId}:${row.currency.trim()}`;
    const list = byCategoryAndCurrency.get(key) ?? [];
    list.push(row);
    byCategoryAndCurrency.set(key, list);
  }

  for (const list of byCategoryAndCurrency.values()) {
    if (list.length < 5) continue;
    const amountsNum = list.map((x) => Number(x.amountMinor)).sort((a, b) => a - b);
    const med = medianNumber(amountsNum);
    if (med <= 0) continue;
    const absDevs = amountsNum.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
    const mad = medianNumber(absDevs);

    for (const row of list) {
      if (seenCandidateTxns.has(row.id) || row.amountMinor < NOISE_FLOOR_MINOR) continue;
      const obs = Number(row.amountMinor);
      const merchantKey = normalizeMerchantKey(row);
      const relaxed = dismissedCats.has(row.categoryId!) || dismissedMerchants.has(merchantKey);
      const zThreshold = relaxed ? 5.0 : 3.5;

      let flagged = false;
      let zScore = 0;
      const ratio = obs / med;

      if (mad > 0) {
        zScore = (0.6745 * (obs - med)) / mad;
        flagged = zScore >= zThreshold;
      } else {
        const ratioThreshold = relaxed ? 5 : 3;
        flagged = ratio >= ratioThreshold;
        zScore = ratio;
      }

      if (flagged) {
        seenCandidateTxns.add(row.id);
        candidates.push({
          transactionId: row.id,
          type: "spike",
          severity: zScore >= 6 || ratio >= 5 ? "high" : "medium",
          score: Math.min(1, Number((zScore / 10).toFixed(3))),
          explanation: {
            reason: `Amount is ${ratio.toFixed(1)}x your category median (${Math.round(med) / 100}).`,
            merchant: row.merchantName ?? row.rawDescription,
            observedAmountMinor: row.amountMinor.toString(),
            categoryMedianMinor: Math.round(med).toString(),
            madMinor: Math.round(mad).toString(),
            robustZScore: Number(zScore.toFixed(2)),
            multipleOfMedian: Number(ratio.toFixed(2)),
            currency: row.currency.trim(),
          },
        });
      }
    }
  }

  // 2. Duplicate charge (same normalized merchant + same amount within 24h)
  const byMerchantAmount = new Map<string, AnomalyScanTransaction[]>();
  for (const row of input.transactions) {
    const mKey = normalizeMerchantKey(row);
    if (!mKey) continue;
    const key = `${row.currency.trim()}:${mKey}:${row.amountMinor.toString()}`;
    const list = byMerchantAmount.get(key) ?? [];
    list.push(row);
    byMerchantAmount.set(key, list);
  }
  for (const list of byMerchantAmount.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1]!;
      const cur = sorted[i]!;
      const diffMs = cur.occurredAt.getTime() - prev.occurredAt.getTime();
      if (diffMs <= DAY_MS && !seenCandidateTxns.has(cur.id)) {
        seenCandidateTxns.add(cur.id);
        candidates.push({
          transactionId: cur.id,
          type: "duplicate",
          severity: "medium",
          score: 0.85,
          explanation: {
            reason: "Possible duplicate charge for the same merchant and amount within 24 hours.",
            merchant: cur.merchantName ?? cur.rawDescription,
            observedAmountMinor: cur.amountMinor.toString(),
            previousTransactionId: prev.id,
            hoursApart: Number((diffMs / 3_600_000).toFixed(2)),
            currency: cur.currency.trim(),
          },
        });
      }
    }
  }

  // 3. New merchant + high amount (>3x user overall median & >INR 2,000)
  if (input.transactions.length >= 4) {
    const allSorted = input.transactions.map((t) => Number(t.amountMinor)).sort((a, b) => a - b);
    const userMedian = medianNumber(allSorted);
    const merchantCounts = new Map<string, number>();
    for (const t of input.transactions) {
      const k = normalizeMerchantKey(t);
      if (k) merchantCounts.set(k, (merchantCounts.get(k) ?? 0) + 1);
    }

    for (const row of input.transactions) {
      if (seenCandidateTxns.has(row.id) || row.occurredAt < recentWindowStart) continue;
      if (row.amountMinor <= NEW_MERCHANT_FLOOR_MINOR) continue;
      const mKey = normalizeMerchantKey(row);
      if (!mKey || dismissedMerchants.has(mKey)) continue;
      const count = merchantCounts.get(mKey) ?? 0;
      if (count === 1 && userMedian > 0 && Number(row.amountMinor) > 3 * userMedian) {
        seenCandidateTxns.add(row.id);
        const ratio = Number(row.amountMinor) / userMedian;
        candidates.push({
          transactionId: row.id,
          type: "new_merchant",
          severity: ratio >= 6 ? "high" : "medium",
          score: Math.min(1, Number((0.6 + ratio / 20).toFixed(3))),
          explanation: {
            reason: `First-time charge at ${row.merchantName ?? row.rawDescription} is ${ratio.toFixed(1)}x your median spend.`,
            merchant: row.merchantName ?? row.rawDescription,
            observedAmountMinor: row.amountMinor.toString(),
            userMedianMinor: Math.round(userMedian).toString(),
            multipleOfMedian: Number(ratio.toFixed(2)),
            currency: row.currency.trim(),
          },
        });
      }
    }
  }

  // 4. Subscription price hike (>= 10% over recurring average)
  const activeSeries = (input.recurringSeries ?? []).filter(
    (s) => s.status !== "dismissed" && s.status !== "ended" && s.kind === "subscription",
  );
  if (activeSeries.length > 0) {
    const seriesByKey = new Map(
      activeSeries.map((s) => [s.merchantName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), s]),
    );
    for (const row of input.transactions) {
      if (seenCandidateTxns.has(row.id) || row.occurredAt < recentWindowStart) continue;
      const mKey = normalizeMerchantKey(row);
      const matchedSeries = seriesByKey.get(mKey);
      if (!matchedSeries || matchedSeries.avgAmountMinor <= 0n) continue;
      if (row.amountMinor >= (matchedSeries.avgAmountMinor * 110n) / 100n) {
        seenCandidateTxns.add(row.id);
        const hikePct = Number(((row.amountMinor - matchedSeries.avgAmountMinor) * 10000n) / matchedSeries.avgAmountMinor) / 100;
        candidates.push({
          transactionId: row.id,
          type: "price_hike",
          severity: hikePct >= 25 ? "high" : "low",
          score: Math.min(1, Number((0.5 + hikePct / 100).toFixed(3))),
          explanation: {
            reason: `Subscription price increased by ${hikePct.toFixed(1)}% compared with prior average.`,
            merchant: row.merchantName ?? row.rawDescription,
            observedAmountMinor: row.amountMinor.toString(),
            previousAvgMinor: matchedSeries.avgAmountMinor.toString(),
            hikePercent: hikePct,
            currency: row.currency.trim(),
          },
        });
      }
    }
  }

  // Rank highest severity/score first and apply weekly alert fatigue throttle (PRD 11.12)
  const severityWeight = { high: 3, medium: 2, low: 1 } as const;
  candidates.sort((a, b) => (severityWeight[b.severity] - severityWeight[a.severity]) || (b.score - a.score));

  const maxWeekly = input.maxWeeklyAlerts ?? 5;
  const remainingQuota = Math.max(0, maxWeekly - (input.recentAlertsCount7d ?? 0));
  return candidates.slice(0, remainingQuota);
}
