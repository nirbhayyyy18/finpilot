import { createCompletion } from "../ai/ai.service.js";
import { maskPiiForLlm } from "../ai/pii-guard.js";

export interface CategorizationRule {
  pattern: string;
  matchType: "exact" | "contains" | "regex";
  categoryId: string;
  priority: number;
  merchantName?: string | null;
}

export interface MerchantDirectoryEntry {
  id: string;
  canonicalName: string;
  aliases: string[];
  defaultCategoryId: string | null;
}

export interface CategoryTaxonomyEntry {
  id: string;
  name: string;
  kind: string;
}

export interface CategorizationMatch {
  categoryId: string;
  source: "user_rule" | "rule" | "llm";
  confidence: number;
  matchedBy: "exact" | "contains" | "regex" | "merchant_directory" | "merchant_fuzzy" | "keyword_rule" | "llm_fallback";
}

export function normalizeMerchantText(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-IN")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Strip Indian banking prefixes, VPA handles, and volatile reference numbers (PRD 11.5). */
export function cleanIndianMerchantDescription(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/^(?:upi|pos|neft|imps|rtgs|ach\s*d|ecom)[-\s:/]+/i, "")
    .replace(/\b[a-z0-9._+]+@[a-z0-9.]+\b/g, " ")
    .replace(/\b\d{6,}\b/g, " ")
    .replace(/\b(?:order|txn|ref|utr|id)\b/gi, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Token-set overlap similarity (0..1), analogous to RapidFuzz token_set_ratio / 100. */
export function tokenSetSimilarity(a: string, b: string): number {
  const tokensA = new Set(normalizeMerchantText(a).split(" ").filter(Boolean));
  const tokensB = new Set(normalizeMerchantText(b).split(" ").filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  if (tokensA.size === tokensB.size && [...tokensA].every((t) => tokensB.has(t))) return 1;

  let intersection = 0;
  for (const t of tokensA) if (tokensB.has(t)) intersection += 1;
  if (intersection === 0) return 0;

  const minLen = Math.min(tokensA.size, tokensB.size);
  const containment = intersection / minLen;
  const dice = (2 * intersection) / (tokensA.size + tokensB.size);
  return Math.max(dice, containment * 0.92);
}

function ruleMatches(
  rule: CategorizationRule,
  merchantName: string | null | undefined,
  description: string,
): boolean {
  const merchant = normalizeMerchantText(merchantName || description);
  const combined = normalizeMerchantText(`${merchantName ?? ""} ${description}`);
  if (rule.merchantName && normalizeMerchantText(rule.merchantName) !== merchant) {
    return false;
  }

  if (rule.matchType === "exact") {
    return merchant === normalizeMerchantText(rule.pattern);
  }
  if (rule.matchType === "contains") {
    return combined.includes(normalizeMerchantText(rule.pattern));
  }

  if (rule.pattern.length > 200 || combined.length > 2_000) return false;
  try {
    return new RegExp(rule.pattern, "i").test(`${merchantName ?? ""} ${description}`.slice(0, 2_000));
  } catch {
    return false;
  }
}

const KEYWORD_BUCKETS: Array<{
  categoryNames: string[];
  directions?: Array<"debit" | "credit">;
  regex: RegExp;
  confidence: number;
}> = [
  {
    categoryNames: ["Salary"],
    directions: ["credit"],
    regex: /\b(?:salary|sal\b|payroll|stipend|wages|monthly pay|techcorp)\b/i,
    confidence: 0.92,
  },
  {
    categoryNames: ["Interest & Dividends"],
    directions: ["credit"],
    regex: /\b(?:interest|int\.?pd|int\s*cr|dividend|sbint|fd\s*int)\b/i,
    confidence: 0.92,
  },
  {
    categoryNames: ["Refunds & Cashback"],
    directions: ["credit"],
    regex: /\b(?:refund|cashback|reversal|rev\b|reward|claim\s*settled)\b/i,
    confidence: 0.9,
  },
  {
    categoryNames: ["Business & Freelance"],
    directions: ["credit"],
    regex: /\b(?:freelance|invoice|consultancy|retainer|payout|razorpay|stripe|settlement)\b/i,
    confidence: 0.85,
  },
  {
    categoryNames: ["Groceries", "Food & Dining"],
    directions: ["debit"],
    regex: /\b(?:blinkit|zepto|instamart|bigbasket|dmart|d-mart|jiomart|reliance\s*smart|supermarket|kirana|grocery|groceries|mother\s*dairy|milk|amul|vegetables|fruits|bakery|fresh\s*mart)\b/i,
    confidence: 0.9,
  },
  {
    categoryNames: ["Food & Dining"],
    directions: ["debit"],
    regex: /\b(?:swiggy|zomato|eatsure|dominos|pizza\s*hut|kfc|mcdonald|burger\s*king|starbucks|cafe|ccd|chai|tea|coffee|restaurant|hotel|biryani|haldiram|barbeque|baskin|sweet|dhaba|canteen|mess|food|dining)\b/i,
    confidence: 0.9,
  },
  {
    categoryNames: ["Transport"],
    directions: ["debit"],
    regex: /\b(?:uber|ola|rapido|namma\s*yatri|metro|dmrc|irctc|railway|indigo|air\s*india|spicejet|vistara|akasa|makemytrip|goibibo|redbus|fastag|hpcl|bpcl|iocl|indian\s*oil|bharat\s*petroleum|petrol|diesel|fuel|shell|parking|toll|cab|auto|flight|bus\s*ticket)\b/i,
    confidence: 0.9,
  },
  {
    categoryNames: ["Bills & Utilities"],
    directions: ["debit"],
    regex: /\b(?:jio|airtel|vodafone|vi\s*postpaid|bsnl|tata\s*power|adani\s*elec|bescom|msedcl|torrent\s*power|bwssb|mahanagar\s*gas|indane|hp\s*gas|bharat\s*gas|broadband|act\s*fibernet|jiofiber|dth|tata\s*play|electricity|power\s*bill|water\s*bill|gas\s*bill|recharge|postpaid|prepaid|bbps)\b/i,
    confidence: 0.9,
  },
  {
    categoryNames: ["Subscriptions", "Entertainment"],
    directions: ["debit"],
    regex: /\b(?:netflix|spotify|amazon\s*prime|hotstar|disney|sonyliv|zee5|youtube\s*premium|apple\s*music|icloud|google\s*one|chatgpt|openai|claude|audible|subscription|membership)\b/i,
    confidence: 0.92,
  },
  {
    categoryNames: ["Entertainment"],
    directions: ["debit"],
    regex: /\b(?:bookmyshow|pvr|inox|cinema|theatre|movie|gaming|steam|playstation|xbox)\b/i,
    confidence: 0.88,
  },
  {
    categoryNames: ["Healthcare"],
    directions: ["debit"],
    regex: /\b(?:apollo|pharmeasy|1mg|netmeds|medplus|practo|hospital|clinic|pharmacy|medical|chemist|diagnostic|lal\s*path|thyrocare|doctor|dental|health)\b/i,
    confidence: 0.9,
  },
  {
    categoryNames: ["Housing"],
    directions: ["debit"],
    regex: /\b(?:rent|nobroker|landlord|society|maintenance|mygate|flat\s*rent|pg\s*rent|hostel)\b/i,
    confidence: 0.9,
  },
  {
    categoryNames: ["Education"],
    directions: ["debit"],
    regex: /\b(?:school|college|university|tuition|udemy|coursera|byjus|unacademy|physicswallah|books|stationery|exam\s*fee)\b/i,
    confidence: 0.88,
  },
  {
    categoryNames: ["Investments"],
    directions: ["debit"],
    regex: /\b(?:zerodha|groww|upstox|angel\s*one|coin|kuvera|mutual\s*fund|mf\b|sip\b|ppf\b|nps\b|epf\b|lic\b|sbi\s*life|hdfc\s*life|icici\s*pru|elss)\b/i,
    confidence: 0.9,
  },
  {
    categoryNames: ["Bank Charges & Fees"],
    directions: ["debit"],
    regex: /\b(?:bank\s*charges|sms\s*alert|annual\s*fee|late\s*fee|penalty|markup\s*fee|gst\s*on|cheque\s*bounce|folio\s*charge|imb\s*charge)\b/i,
    confidence: 0.9,
  },
  {
    categoryNames: ["Shopping"],
    directions: ["debit"],
    regex: /\b(?:amazon|flipkart|myntra|ajio|nykaa|meesho|tata\s*cliq|croma|reliance\s*digital|decathlon|zara|h&m|westside|ikea|lenskart|titan|bata|nike|adidas|store|mart|emporium|retail)\b/i,
    confidence: 0.86,
  },
  {
    categoryNames: ["Transfers"],
    regex: /\b(?:self\s*transfer|own\s*account|atm\s*wdl|atm\s*cash|cash\s*withdrawal|credit\s*card\s*payment|cred\b|cc\s*bill|sweep|neftinw|impsinw)\b/i,
    confidence: 0.85,
  },
];

function classifyByIndianKeywords(input: {
  merchantName?: string | null;
  description: string;
  direction?: "debit" | "credit";
  categories?: CategoryTaxonomyEntry[];
}): CategorizationMatch | null {
  const cats = input.categories ?? [];
  if (cats.length === 0) return null;

  const text = `${input.merchantName ?? ""} ${input.description}`;
  const catByLower = new Map(cats.map((c) => [c.name.trim().toLowerCase(), c]));

  for (const bucket of KEYWORD_BUCKETS) {
    if (bucket.directions && input.direction && !bucket.directions.includes(input.direction)) {
      continue;
    }
    if (!bucket.regex.test(text)) continue;

    for (const candidateName of bucket.categoryNames) {
      const cat = catByLower.get(candidateName.toLowerCase());
      if (cat) {
        return {
          categoryId: cat.id,
          source: "rule",
          confidence: bucket.confidence,
          matchedBy: "keyword_rule",
        };
      }
    }
  }

  return null;
}

export function categorizeTransaction(input: {
  merchantName?: string | null;
  description: string;
  direction?: "debit" | "credit";
  rules?: CategorizationRule[];
  merchants?: MerchantDirectoryEntry[];
  categories?: CategoryTaxonomyEntry[];
}): CategorizationMatch | null {
  const rules = [...(input.rules ?? [])].sort((a, b) => b.priority - a.priority);
  const matchedRule = rules.find((rule) => ruleMatches(rule, input.merchantName, input.description));
  if (matchedRule) {
    return {
      categoryId: matchedRule.categoryId,
      source: "user_rule",
      confidence: 1,
      matchedBy: matchedRule.matchType,
    };
  }

  const merchantText = normalizeMerchantText(input.merchantName || input.description);
  const cleanedText = cleanIndianMerchantDescription(input.merchantName || input.description);
  if (!merchantText && !cleanedText) return null;

  const exactMatch = (input.merchants ?? []).find((merchant) => {
    if (!merchant.defaultCategoryId) return false;
    return [merchant.canonicalName, ...merchant.aliases].some((name) => {
      const n = normalizeMerchantText(name);
      return n === merchantText || (cleanedText.length > 0 && n === cleanedText);
    });
  });

  if (exactMatch?.defaultCategoryId) {
    return {
      categoryId: exactMatch.defaultCategoryId,
      source: "rule",
      confidence: 0.95,
      matchedBy: "merchant_directory",
    };
  }

  // Stage 2: Fuzzy token-set match >= 0.90 against merchant directory (PRD 11.5)
  let bestFuzzy: { categoryId: string; score: number } | null = null;
  const candidateText = cleanedText || merchantText;
  for (const merchant of input.merchants ?? []) {
    if (!merchant.defaultCategoryId) continue;
    for (const name of [merchant.canonicalName, ...merchant.aliases]) {
      const sim = tokenSetSimilarity(candidateText, name);
      if (sim >= 0.9 && (!bestFuzzy || sim > bestFuzzy.score)) {
        bestFuzzy = { categoryId: merchant.defaultCategoryId, score: sim };
      }
    }
  }
  if (bestFuzzy) {
    return {
      categoryId: bestFuzzy.categoryId,
      source: "rule",
      confidence: 0.95,
      matchedBy: "merchant_fuzzy",
    };
  }

  // Stage 3: India-first keyword rules mapped to user's category taxonomy
  return classifyByIndianKeywords({
    merchantName: input.merchantName,
    description: input.description,
    direction: input.direction,
    categories: input.categories,
  });
}

const llmCategorizationCache = new Map<string, CategorizationMatch | null>();

/**
 * Optional Stage 4 LLM fallback (PRD AI-1 & 11.6):
 * Masks PII, caches by normalized merchant string, validates against taxonomy, and caps confidence at 0.90.
 */
export async function categorizeWithLlmFallback(input: {
  description: string;
  direction: "debit" | "credit";
  categories: Array<{ id: string; name: string; kind: string }>;
}): Promise<CategorizationMatch | null> {
  const cleaned = cleanIndianMerchantDescription(input.description) || normalizeMerchantText(input.description);
  if (!cleaned) return null;
  const cacheKey = `${input.direction}:${cleaned}`;
  if (llmCategorizationCache.has(cacheKey)) {
    return llmCategorizationCache.get(cacheKey) ?? null;
  }

  const allowedKinds = input.direction === "credit"
    ? new Set(["income", "transfer"])
    : new Set(["expense", "transfer", "investment"]);
  const allowedCategories = input.categories.filter((c) => allowedKinds.has(c.kind));
  if (allowedCategories.length === 0) return null;

  const masked = maskPiiForLlm(input.description);
  const categoryList = allowedCategories.map((c) => c.name).join(", ");
  try {
    const completion = await createCompletion([
      {
        role: "system",
        content: `Classify the Indian bank/UPI transaction into exactly one category from this allowed list: [${categoryList}]. For person-to-person UPI/NEFT/IMPS transfers without a clear merchant, use "Transfers" (or "Other Income" for unknown credits, "Other Expense" for unknown debits). Respond with strict JSON only: {"categoryName":"<exact name>","confidence":0.82}.`,
      },
      { role: "user", content: `Direction: ${input.direction}\nDescription: ${masked}` },
    ]);
    const jsonMatch = completion.content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as { categoryName?: unknown; confidence?: unknown };
    const matchedCat = typeof parsed.categoryName === "string"
      ? allowedCategories.find((c) => c.name.toLowerCase() === parsed.categoryName!.toString().trim().toLowerCase())
      : undefined;
    if (!matchedCat) return null;

    const rawConf = typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence) ? parsed.confidence : 0.78;
    const confidence = Math.max(0.5, Math.min(0.9, rawConf));
    const result: CategorizationMatch = {
      categoryId: matchedCat.id,
      source: "llm",
      confidence,
      matchedBy: "llm_fallback",
    };
    if (llmCategorizationCache.size > 1000) llmCategorizationCache.clear();
    llmCategorizationCache.set(cacheKey, result);
    return result;
  } catch {
    return null;
  }
}

/**
 * Full 4-stage cascade: User rules -> Merchant directory/fuzzy -> Built-in Indian keywords -> Cached LLM fallback -> Transfers/Other fallback.
 */
export async function categorizeWithCascade(input: {
  merchantName?: string | null;
  description: string;
  direction: "debit" | "credit";
  rules?: CategorizationRule[];
  merchants?: MerchantDirectoryEntry[];
  categories: CategoryTaxonomyEntry[];
  allowLlm?: boolean;
}): Promise<CategorizationMatch | null> {
  const deterministic = categorizeTransaction({
    merchantName: input.merchantName,
    description: input.description,
    direction: input.direction,
    rules: input.rules,
    merchants: input.merchants,
    categories: input.categories,
  });
  if (deterministic) return deterministic;

  if (input.allowLlm !== false) {
    const llm = await categorizeWithLlmFallback({
      description: input.merchantName ? `${input.merchantName} ${input.description}` : input.description,
      direction: input.direction,
      categories: input.categories,
    });
    if (llm) return llm;
  }

  // Deterministic P2P / Bank channel fallback so common UPI/NEFT/IMPS transfers segregate cleanly
  const cats = input.categories;
  const byLower = new Map(cats.map((c) => [c.name.trim().toLowerCase(), c]));
  const raw = `${input.merchantName ?? ""} ${input.description}`.toLowerCase();
  if (/\b(?:neft|imps|rtgs|upi|transfer|tpt|ft)\b/.test(raw)) {
    const tr = byLower.get("transfers");
    if (tr) {
      return { categoryId: tr.id, source: "rule", confidence: 0.72, matchedBy: "keyword_rule" };
    }
  }
  if (input.direction === "credit") {
    const otherIn = byLower.get("other income") ?? cats.find((c) => c.kind === "income");
    if (otherIn) {
      return { categoryId: otherIn.id, source: "rule", confidence: 0.65, matchedBy: "keyword_rule" };
    }
  } else {
    const otherExp = byLower.get("other expense") ?? cats.find((c) => c.kind === "expense");
    if (otherExp) {
      return { categoryId: otherExp.id, source: "rule", confidence: 0.6, matchedBy: "keyword_rule" };
    }
  }
  return null;
}
