import { randomUUID } from "node:crypto";
import { eq, isNull, or } from "drizzle-orm";
import type { db } from "../../db/index.js";
import {
  accounts,
  anomalies,
  assets,
  assetValuations,
  budgets,
  categories,
  goalContributions,
  goals,
  insights,
  loans,
  netWorthSnapshots,
  notifications,
  recurringSeries,
  scheduledTransactions,
  taxProfiles,
  transactions,
} from "../../db/schema/index.js";

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function daysAgo(days: number, hour = 12): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hour, 15, 0, 0);
  return d;
}

function monthStartStr(monthsBack = 0): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1))
    .toISOString()
    .slice(0, 10);
}

/**
 * Seeds a rich 6-month synthetic Indian personal finance dataset for demo / onboarding sample-data (PRD 15.3).
 */
export async function seedSampleDataForUser(tx: DbTx, userId: string): Promise<{
  accountsCreated: number;
  transactionsCreated: number;
  goalsCreated: number;
  budgetsCreated: number;
}> {
  // Ensure required categories exist for this user or system
  const accessibleCats = await tx
    .select()
    .from(categories)
    .where(or(isNull(categories.userId), eq(categories.userId, userId)));

  const ensureCategory = async (name: string, kind: "expense" | "income" | "transfer", icon: string, color: string) => {
    const found = accessibleCats.find((c) => c.name.toLowerCase() === name.toLowerCase() && c.kind === kind);
    if (found) return found.id;
    const [created] = await tx
      .insert(categories)
      .values({ userId, name, kind, icon, color })
      .returning({ id: categories.id });
    return created!.id;
  };

  const foodCatId = await ensureCategory("Food & Dining", "expense", "utensils", "#ef4444");
  const transportCatId = await ensureCategory("Transport", "expense", "car", "#3b82f6");
  const shoppingCatId = await ensureCategory("Shopping", "expense", "shopping-bag", "#8b5cf6");
  const billsCatId = await ensureCategory("Bills & Utilities", "expense", "zap", "#f59e0b");
  const subsCatId = await ensureCategory("Subscriptions", "expense", "repeat", "#ec4899");
  const housingCatId = await ensureCategory("Housing", "expense", "home", "#06b6d4");
  const salaryCatId = await ensureCategory("Salary", "income", "wallet", "#10b981");
  const transferCatId = await ensureCategory("Transfers", "transfer", "arrow-left-right", "#64748b");

  // 1. Accounts (Salary Bank, Credit Card, Cash Wallet)
  const [bankAcc] = await tx.insert(accounts).values({
    userId,
    name: "HDFC Salary Account",
    type: "bank",
    institution: "HDFC Bank",
    last4: "4821",
    openingBalanceMinor: 14500000n, // ₹1,45,000
    currency: "INR",
    isLiability: false,
  }).returning();

  const [cardAcc] = await tx.insert(accounts).values({
    userId,
    name: "ICICI Coral Credit Card",
    type: "credit_card",
    institution: "ICICI Bank",
    last4: "9014",
    openingBalanceMinor: 850000n, // ₹8,500
    currency: "INR",
    isLiability: true,
    billingCycleDay: 15,
    dueDay: 5,
    creditLimitMinor: 15000000n, // ₹1,50,000 limit
  }).returning();

  const [cashAcc] = await tx.insert(accounts).values({
    userId,
    name: "Cash Wallet",
    type: "cash",
    institution: "Physical",
    openingBalanceMinor: 650000n, // ₹6,500
    currency: "INR",
    isLiability: false,
  }).returning();

  const txnRows: Array<typeof transactions.$inferInsert> = [];

  // 2. 6 months of realistic Indian salary, rent, subscriptions, bills, and variable spends
  for (let m = 5; m >= 0; m -= 1) {
    const baseDay = m * 30;
    const salaryDate = daysAgo(baseDay + 26, 9);
    const rentDate = daysAgo(baseDay + 22, 10);

    txnRows.push({
      userId,
      accountId: bankAcc!.id,
      occurredAt: salaryDate,
      amountMinor: 12500000n, // ₹1,25,000
      direction: "credit",
      currency: "INR",
      rawDescription: "NEFT-TECHCORP INDIA PVT LTD-SALARY",
      merchantName: "TechCorp India",
      categoryId: salaryCatId,
      categoryConfidence: 1,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-sal-${m}-${randomUUID()}`,
    });

    txnRows.push({
      userId,
      accountId: bankAcc!.id,
      occurredAt: rentDate,
      amountMinor: 2800000n, // ₹28,000
      direction: "debit",
      currency: "INR",
      rawDescription: "UPI-MUMBAI HOUSING RENT-landlord@okhdfc",
      merchantName: "Mumbai Housing",
      categoryId: housingCatId,
      categoryConfidence: 0.98,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-rent-${m}-${randomUUID()}`,
    });

    // Subscriptions (Netflix price hike in current month m=0!)
    txnRows.push({
      userId,
      accountId: cardAcc!.id,
      occurredAt: daysAgo(baseDay + 18, 8),
      amountMinor: m === 0 ? 79900n : 64900n,
      direction: "debit",
      currency: "INR",
      rawDescription: "SI-NETFLIX.COM MUMBAI",
      merchantName: "Netflix",
      categoryId: subsCatId,
      categoryConfidence: 0.95,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-nflx-${m}-${randomUUID()}`,
    });

    txnRows.push({
      userId,
      accountId: bankAcc!.id,
      occurredAt: daysAgo(baseDay + 15, 11),
      amountMinor: 11900n,
      direction: "debit",
      currency: "INR",
      rawDescription: "UPI-SPOTIFY INDIA-spotify@icici",
      merchantName: "Spotify",
      categoryId: subsCatId,
      categoryConfidence: 0.95,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-spot-${m}-${randomUUID()}`,
    });

    // Bills
    txnRows.push({
      userId,
      accountId: bankAcc!.id,
      occurredAt: daysAgo(baseDay + 12, 14),
      amountMinor: 245000n,
      direction: "debit",
      currency: "INR",
      rawDescription: "BBPS-TATA POWER MUMBAI ELECTRICITY",
      merchantName: "Tata Power",
      categoryId: billsCatId,
      categoryConfidence: 0.95,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-bill-${m}-${randomUUID()}`,
    });

    txnRows.push({
      userId,
      accountId: bankAcc!.id,
      occurredAt: daysAgo(baseDay + 10, 16),
      amountMinor: 99900n,
      direction: "debit",
      currency: "INR",
      rawDescription: "UPI-JIOFIBER POSTPAID-jio@okaxis",
      merchantName: "JioFiber",
      categoryId: billsCatId,
      categoryConfidence: 0.95,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-jio-${m}-${randomUUID()}`,
    });

    // Food & Dining (current month m=0 exceeds ₹10,000 budget!)
    const swiggyCount = m === 0 ? 7 : 4;
    for (let s = 0; s < swiggyCount; s += 1) {
      txnRows.push({
        userId,
        accountId: m === 0 && s % 2 === 0 ? cardAcc!.id : bankAcc!.id,
        occurredAt: daysAgo(baseDay + s * 3 + 1, 20),
        amountMinor: m === 0 ? 185000n : 65000n,
        direction: "debit",
        currency: "INR",
        rawDescription: `UPI-SWIGGY-swiggy@icici-Order-${m}${s}`,
        merchantName: "Swiggy",
        categoryId: foodCatId,
        categoryConfidence: 0.97,
        categorySource: "rule",
        needsReview: false,
        isTransfer: false,
        dedupeHash: `demo-swg-${m}-${s}-${randomUUID()}`,
      });
    }

    // Transport
    txnRows.push({
      userId,
      accountId: bankAcc!.id,
      occurredAt: daysAgo(baseDay + 8, 9),
      amountMinor: 42500n,
      direction: "debit",
      currency: "INR",
      rawDescription: "UPI-UBER INDIA SYSTEMS-uber@ybl",
      merchantName: "Uber",
      categoryId: transportCatId,
      categoryConfidence: 0.95,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-uber-${m}-${randomUUID()}`,
    });

    // Shopping
    txnRows.push({
      userId,
      accountId: cardAcc!.id,
      occurredAt: daysAgo(baseDay + 6, 17),
      amountMinor: 349900n,
      direction: "debit",
      currency: "INR",
      rawDescription: "AMAZON PAY INDIA RETAIL",
      merchantName: "Amazon",
      categoryId: shoppingCatId,
      categoryConfidence: 0.95,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-amz-${m}-${randomUUID()}`,
    });

    // Credit card transfer pair
    const transferPairId = randomUUID();
    txnRows.push({
      userId,
      accountId: bankAcc!.id,
      occurredAt: daysAgo(baseDay + 4, 11),
      amountMinor: 1200000n,
      direction: "debit",
      currency: "INR",
      rawDescription: "NEFT-ICICI CREDIT CARD PAYMENT-SELF",
      merchantName: "Credit Card Payment",
      categoryId: transferCatId,
      categoryConfidence: 1,
      categorySource: "rule",
      needsReview: false,
      isTransfer: true,
      transferPairId,
      dedupeHash: `demo-xfer-d-${m}-${randomUUID()}`,
    });
    txnRows.push({
      userId,
      accountId: cardAcc!.id,
      occurredAt: daysAgo(baseDay + 4, 11),
      amountMinor: 1200000n,
      direction: "credit",
      currency: "INR",
      rawDescription: "PAYMENT RECEIVED-NEFT THANK YOU",
      merchantName: "Credit Card Payment",
      categoryId: transferCatId,
      categoryConfidence: 1,
      categorySource: "rule",
      needsReview: false,
      isTransfer: true,
      transferPairId,
      dedupeHash: `demo-xfer-c-${m}-${randomUUID()}`,
    });
  }

  // Planted scenario: 1 4x outlier (Croma electronics), 1 duplicate charge, 3 Needs Review unknowns, 1 cash chai
  const insertedTxns = await tx.insert(transactions).values([
    ...txnRows,
    {
      userId,
      accountId: cardAcc!.id,
      occurredAt: daysAgo(2, 18),
      amountMinor: 4250000n, // ₹42,500 outlier
      direction: "debit",
      currency: "INR",
      rawDescription: "POS CROMA RETAIL MUMBAI",
      merchantName: "Croma",
      categoryId: shoppingCatId,
      categoryConfidence: 0.95,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-outlier-${randomUUID()}`,
    },
    {
      userId,
      accountId: bankAcc!.id,
      occurredAt: daysAgo(1, 14),
      amountMinor: 45000n,
      direction: "debit",
      currency: "INR",
      rawDescription: "UPI-BLUE TOKAI COFFEE-bluetokai@okicici",
      merchantName: "Blue Tokai",
      categoryId: foodCatId,
      categoryConfidence: 0.9,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-dup1-${randomUUID()}`,
    },
    {
      userId,
      accountId: bankAcc!.id,
      occurredAt: daysAgo(1, 15),
      amountMinor: 45000n,
      direction: "debit",
      currency: "INR",
      rawDescription: "UPI-BLUE TOKAI COFFEE-bluetokai@okicici-2",
      merchantName: "Blue Tokai",
      categoryId: foodCatId,
      categoryConfidence: 0.9,
      categorySource: "rule",
      needsReview: false,
      isTransfer: false,
      dedupeHash: `demo-dup2-${randomUUID()}`,
    },
    {
      userId,
      accountId: cashAcc!.id,
      occurredAt: daysAgo(1, 17),
      amountMinor: 20000n,
      direction: "debit",
      currency: "INR",
      rawDescription: "CHAI & SNACKS BANDRA",
      merchantName: "Local Cafe",
      categoryId: null,
      categoryConfidence: 0.45,
      categorySource: "rule",
      needsReview: true,
      isTransfer: false,
      dedupeHash: `demo-rev1-${randomUUID()}`,
    },
    {
      userId,
      accountId: bankAcc!.id,
      occurredAt: daysAgo(3, 19),
      amountMinor: 129000n,
      direction: "debit",
      currency: "INR",
      rawDescription: "UPI-SHREE GANESH ENTERPRISES-998877@ybl",
      merchantName: "Shree Ganesh Enterprises",
      categoryId: null,
      categoryConfidence: 0.4,
      categorySource: "rule",
      needsReview: true,
      isTransfer: false,
      dedupeHash: `demo-rev2-${randomUUID()}`,
    },
    {
      userId,
      accountId: bankAcc!.id,
      occurredAt: daysAgo(5, 13),
      amountMinor: 85000n,
      direction: "debit",
      currency: "INR",
      rawDescription: "UPI-KIRANA MART VASHI-kirana@oksbi",
      merchantName: "Kirana Mart",
      categoryId: null,
      categoryConfidence: 0.5,
      categorySource: "rule",
      needsReview: true,
      isTransfer: false,
      dedupeHash: `demo-rev3-${randomUUID()}`,
    },
  ]).returning({ id: transactions.id, merchantName: transactions.merchantName, amountMinor: transactions.amountMinor });

  // 3. Budgets for current & previous month (Food & Dining intentionally >100%)
  const curMonth = monthStartStr(0);
  const prevMonth = monthStartStr(1);
  await tx.insert(budgets).values([
    { userId, categoryId: foodCatId, period: "monthly", month: curMonth, limitMinor: 800000n, rollover: true, alertThresholds: [50, 80, 100] }, // ₹8,000 limit vs ₹12,950+ spent
    { userId, categoryId: transportCatId, period: "monthly", month: curMonth, limitMinor: 300000n, rollover: true, alertThresholds: [50, 80, 100] },
    { userId, categoryId: shoppingCatId, period: "monthly", month: curMonth, limitMinor: 1000000n, rollover: false, alertThresholds: [50, 80, 100] },
    { userId, categoryId: billsCatId, period: "monthly", month: curMonth, limitMinor: 500000n, rollover: false, alertThresholds: [50, 80, 100] },
    { userId, categoryId: foodCatId, period: "monthly", month: prevMonth, limitMinor: 800000n, rollover: true, alertThresholds: [50, 80, 100] },
  ]);

  // 4. Goals (Goa Trip behind, Emergency Fund on track)
  const in60Days = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const in180Days = new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10);
  const [goaGoal] = await tx.insert(goals).values({
    userId,
    name: "Goa Trip",
    targetMinor: 6000000n, // ₹60,000
    savedMinor: 1500000n,  // ₹15,000
    deadline: in60Days,
    linkedAccountId: bankAcc!.id,
    status: "active",
  }).returning();

  const [efGoal] = await tx.insert(goals).values({
    userId,
    name: "Emergency Fund",
    targetMinor: 30000000n, // ₹3,00,000
    savedMinor: 24000000n,  // ₹2,40,000
    deadline: in180Days,
    linkedAccountId: bankAcc!.id,
    status: "active",
  }).returning();

  await tx.insert(goalContributions).values([
    { goalId: goaGoal!.id, amountMinor: 500000n, occurredAt: daysAgo(25) },
    { goalId: efGoal!.id, amountMinor: 4500000n, occurredAt: daysAgo(20) },
    { goalId: efGoal!.id, amountMinor: 4500000n, occurredAt: daysAgo(50) },
  ]);

  // 5. Recurring Series + Scheduled Transactions
  const nextMonthDay5 = new Date();
  nextMonthDay5.setUTCMonth(nextMonthDay5.getUTCMonth() + 1);
  nextMonthDay5.setUTCDate(5);
  const nextRunIso = nextMonthDay5.toISOString().slice(0, 10);

  await tx.insert(recurringSeries).values([
    { userId, merchantName: "Netflix", categoryId: subsCatId, avgAmountMinor: 64900n, intervalDays: 30, nextExpected: nextRunIso, confidence: 0.94, status: "confirmed", kind: "subscription" },
    { userId, merchantName: "Spotify", categoryId: subsCatId, avgAmountMinor: 11900n, intervalDays: 30, nextExpected: nextRunIso, confidence: 0.96, status: "confirmed", kind: "subscription" },
    { userId, merchantName: "TechCorp India", categoryId: salaryCatId, avgAmountMinor: 12500000n, intervalDays: 30, nextExpected: nextRunIso, confidence: 0.99, status: "confirmed", kind: "salary" },
  ]);

  await tx.insert(scheduledTransactions).values([
    { userId, accountId: bankAcc!.id, name: "Monthly SIP — Nifty 50", amountMinor: 1500000n, direction: "debit", categoryId: billsCatId, frequency: "monthly", dayOfMonth: 5, nextRun: nextRunIso, active: true },
    { userId, accountId: bankAcc!.id, name: "Monthly Rent", amountMinor: 2800000n, direction: "debit", categoryId: housingCatId, frequency: "monthly", dayOfMonth: 5, nextRun: nextRunIso, active: true },
  ]);

  // 6. Assets + Valuations + Net Worth Snapshots + Loan
  const todayIso = new Date().toISOString().slice(0, 10);
  const [mfAsset] = await tx.insert(assets).values({
    userId,
    name: "Nifty 50 Index Mutual Fund",
    type: "mutual_fund",
    institution: "Zerodha Coin",
    currentValueMinor: 42000000n, // ₹4,20,000
    currency: "INR",
    asOf: todayIso,
  }).returning();

  const [fdAsset] = await tx.insert(assets).values({
    userId,
    name: "HDFC Emergency Fixed Deposit",
    type: "fd",
    institution: "HDFC Bank",
    currentValueMinor: 25000000n, // ₹2,50,000
    currency: "INR",
    asOf: todayIso,
  }).returning();

  await tx.insert(assetValuations).values([
    { assetId: mfAsset!.id, valueMinor: 39000000n, asOf: monthStartStr(2) },
    { assetId: mfAsset!.id, valueMinor: 42000000n, asOf: todayIso },
    { assetId: fdAsset!.id, valueMinor: 25000000n, asOf: todayIso },
  ]);

  await tx.insert(netWorthSnapshots).values([
    { userId, month: monthStartStr(2), assetsMinor: 78000000n, liabilitiesMinor: 22000000n, breakdown: { note: "Seeded snapshot" } },
    { userId, month: monthStartStr(1), assetsMinor: 81000000n, liabilitiesMinor: 21000000n, breakdown: { note: "Seeded snapshot" } },
  ]);

  await tx.insert(loans).values({
    userId,
    name: "Education / Personal Loan",
    principalMinor: 20000000n, // ₹2,00,000
    rateBps: 1050,
    tenureMonths: 36,
    emiMinor: 650000n, // ₹6,500
    startDate: monthStartStr(5),
  });

  // 7. Tax Profile + Planted Anomaly + Insight + Notification
  await tx.insert(taxProfiles).values({
    userId,
    fy: "2025-26",
    grossMinor: 150000000n, // ₹15,00,000 annual
    deductions: {
      basicSalaryMinor: "75000000",
      actualHraMinor: "30000000",
      rentPaidMinor: "33600000",
      isMetro: true,
      sec80CMinor: "9000000",
      sec80DMinor: "2500000",
      sec80CCD1BMinor: "0",
    },
  });

  const cromaTxn = insertedTxns.find((t) => t.merchantName === "Croma");
  if (cromaTxn) {
    await tx.insert(anomalies).values({
      userId,
      transactionId: cromaTxn.id,
      type: "spike",
      severity: "high",
      score: 0.92,
      explanation: {
        reason: "Croma spend (INR 42,500) is 12.1x your Shopping median.",
        merchant: "Croma",
        observedAmountMinor: cromaTxn.amountMinor.toString(),
        multipleOfMedian: 12.1,
        currency: "INR",
      },
      status: "open",
    });
  }

  await tx.insert(insights).values({
    userId,
    kind: "budget_alert",
    title: "Food & Dining budget exceeded",
    body: "Food & Dining spending this month has crossed 100% of your INR 8,000 budget, driven by Swiggy orders.",
    data: { category: "Food & Dining", currency: "INR" },
    impactMinor: 495000n,
    rankScore: 0.95,
    periodStart: monthStartStr(0),
    periodEnd: todayIso,
  });

  await tx.insert(notifications).values([
    {
      userId,
      type: "budget_threshold",
      title: "Budget 100% reached: Food & Dining",
      body: "You exceeded your INR 8,000 Food & Dining budget this month.",
      data: { threshold: 100 },
    },
    {
      userId,
      type: "anomaly_detected",
      title: "Unusual transaction at Croma",
      body: "A transaction of INR 42,500 is 12.1x higher than your typical Shopping spend.",
      data: { severity: "high" },
    },
  ]);

  return {
    accountsCreated: 3,
    transactionsCreated: insertedTxns.length,
    goalsCreated: 2,
    budgetsCreated: 5,
  };
}
