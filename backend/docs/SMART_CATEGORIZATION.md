# Smart categorization

FinPilot now applies deterministic categorization in three places:

- Statement import commit: an explicitly selected category wins, followed by the user's merchant rules, then the shared merchant directory's exact canonical-name/alias mapping.
- Manual transaction creation: an explicitly selected category wins, followed by the same user-rule and merchant-directory matching.
- `POST /api/planning/merchant-rules/apply`: applies matching user rules to existing uncategorized transactions.

## Rule behavior

- `exact`: normalized merchant name equals the rule pattern.
- `contains`: normalized merchant name plus description contains the rule pattern.
- `regex`: evaluates the rule as a case-insensitive regular expression against the merchant name and description.
- Higher `priority` values are evaluated first.
- User rules take precedence over the shared merchant directory.
- Merchant directory mappings require an exact normalized canonical-name or alias match.

Automatic matches are stored with `categorySource` (`user_rule` or `rule`), a confidence value, and `needsReview=false`. Transactions without a match remain uncategorized and are marked `needsReview=true` (split transactions continue to use their split allocations).

This is deterministic rules-based categorization, not an ML/LLM prediction system. AI-based suggestions and feedback-driven learning remain a later enhancement.
