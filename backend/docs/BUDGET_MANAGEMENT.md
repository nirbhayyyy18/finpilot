# Budget Management API

All routes require authentication and are mounted under `/api/budgets`.

- `POST /` — create a weekly, monthly, or yearly expense budget. `categoryId: null` represents an overall budget.
- `GET /` — list budgets; supports `period`, `month`, and `categoryId` filters.
- `GET /history` — return budgets whose configured period has ended; supports the same filters.
- `GET /:id` — fetch one budget.
- `PATCH /:id` — update a budget.
- `DELETE /:id` — delete a budget.
- `GET /:id/progress` — calculate spending, remaining amount, exceeded amount, percentage, and alert thresholds.

## Rollover behavior

When the current budget has `rollover: true`, its effective limit includes the unused amount from the immediately preceding period's matching budget (same user, period, and category/overall scope). Unused amount is `max(previous limit - previous period spending, 0)`. Overspending is not carried as a negative amount. The progress response includes `limitMinor`, `rolloverMinor`, and `effectiveLimitMinor` separately. If no matching previous-period budget exists, rollover is zero.

Spending uses the user's configured primary currency and counts split allocations instead of their parent transactions to avoid double counting. Internal transfers and deleted transactions are excluded.

Threshold notification checks are serialized per budget with a transaction-scoped PostgreSQL advisory lock to avoid concurrent duplicate inserts.
