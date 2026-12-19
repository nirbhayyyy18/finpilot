export interface SettlementShareInput { userId: string; shareMinor: string; settledAt: Date | null }
export interface SettlementExpenseInput { paidBy: string; shares: SettlementShareInput[] }

/**
 * Split an expense amount deterministically across participants (PRD 11.15).
 * Remainder paise go to the payer first (if included), then remaining participants in userId order.
 */
export function computeExpenseShares(input: {
  amountMinor: bigint;
  paidBy: string;
  mode: "equal" | "percent" | "exact";
  participants: Array<{ userId: string; percentBps?: number; shareMinor?: string }>;
}): Array<{ userId: string; shareMinor: bigint }> {
  if (input.amountMinor <= 0n || input.participants.length === 0) {
    throw new Error("INVALID_SPLIT_INPUT");
  }
  const uniqueIds = new Set(input.participants.map((p) => p.userId));
  if (uniqueIds.size !== input.participants.length) {
    throw new Error("DUPLICATE_SPLIT_PARTICIPANT");
  }

  if (input.mode === "exact") {
    const shares = input.participants.map((p) => {
      if (!p.shareMinor || !/^\d+$/.test(p.shareMinor) || BigInt(p.shareMinor) <= 0n) {
        throw new Error("INVALID_EXACT_SHARE");
      }
      return { userId: p.userId, shareMinor: BigInt(p.shareMinor) };
    });
    const sum = shares.reduce((s, x) => s + x.shareMinor, 0n);
    if (sum !== input.amountMinor) throw new Error("SPLIT_SUM_MISMATCH");
    return shares;
  }

  const ordered = [...input.participants].sort((a, b) => {
    if (a.userId === input.paidBy && b.userId !== input.paidBy) return -1;
    if (b.userId === input.paidBy && a.userId !== input.paidBy) return 1;
    return a.userId.localeCompare(b.userId);
  });

  if (input.mode === "equal") {
    const count = BigInt(ordered.length);
    const base = input.amountMinor / count;
    const remainder = Number(input.amountMinor % count);
    return ordered.map((p, idx) => ({
      userId: p.userId,
      shareMinor: base + (idx < remainder ? 1n : 0n),
    }));
  }

  // percent mode (percentBps summing to 10,000)
  const totalBps = ordered.reduce((s, p) => s + (p.percentBps ?? 0), 0);
  if (totalBps !== 10000 || ordered.some((p) => !Number.isInteger(p.percentBps) || (p.percentBps ?? 0) <= 0)) {
    throw new Error("INVALID_PERCENT_SPLIT");
  }
  const shares = ordered.map((p) => ({
    userId: p.userId,
    shareMinor: (input.amountMinor * BigInt(p.percentBps!)) / 10000n,
  }));
  const allocated = shares.reduce((s, x) => s + x.shareMinor, 0n);
  let remainder = input.amountMinor - allocated;
  let idx = 0;
  while (remainder > 0n) {
    shares[idx % shares.length]!.shareMinor += 1n;
    remainder -= 1n;
    idx += 1;
  }
  return shares;
}

/** Builds a minimal greedy transfer plan from unsettled expense shares only (PRD 11.15). */
export function calculateGroupSettlement(expenses: SettlementExpenseInput[]) {
  const balances = new Map<string, bigint>();
  for (const expense of expenses) {
    for (const share of expense.shares) {
      if (share.settledAt || share.userId === expense.paidBy) continue;
      const amount = BigInt(share.shareMinor);
      balances.set(expense.paidBy, (balances.get(expense.paidBy) ?? 0n) + amount);
      balances.set(share.userId, (balances.get(share.userId) ?? 0n) - amount);
    }
  }
  const creditors = [...balances.entries()]
    .filter(([, value]) => value > 0n)
    .map(([userId, value]) => ({ userId, remaining: value }))
    .sort((a, b) => (b.remaining > a.remaining ? 1 : b.remaining < a.remaining ? -1 : a.userId.localeCompare(b.userId)));
  const debtors = [...balances.entries()]
    .filter(([, value]) => value < 0n)
    .map(([userId, value]) => ({ userId, remaining: -value }))
    .sort((a, b) => (b.remaining > a.remaining ? 1 : b.remaining < a.remaining ? -1 : a.userId.localeCompare(b.userId)));

  const transfers: Array<{ fromUserId: string; toUserId: string; amountMinor: string }> = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex]!;
    const creditor = creditors[creditorIndex]!;
    const amount = debtor.remaining < creditor.remaining ? debtor.remaining : creditor.remaining;
    if (amount > 0n) transfers.push({ fromUserId: debtor.userId, toUserId: creditor.userId, amountMinor: amount.toString() });
    debtor.remaining -= amount;
    creditor.remaining -= amount;
    if (debtor.remaining === 0n) debtorIndex += 1;
    if (creditor.remaining === 0n) creditorIndex += 1;
  }
  return {
    balances: [...balances.entries()].map(([userId, balanceMinor]) => ({ userId, balanceMinor: balanceMinor.toString() })),
    transfers,
  };
}
