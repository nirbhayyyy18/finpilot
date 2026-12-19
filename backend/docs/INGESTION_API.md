# FinPilot statement ingestion (Batch 1)

All endpoints require `Authorization: Bearer <access-token>`.

Every preview endpoint creates an ingestion in `review` state. The response includes the batch, parsed rows, `validRows`, and `rejectedRows`. Review rows with `PATCH /api/ingestions/:id/rows`, then import accepted rows with `POST /api/ingestions/:id/commit`. A bank account must be selected before commit.

## CSV

`POST /api/ingestions/preview-csv` (`application/json`)

```json
{
  "accountId": "optional-account-uuid",
  "bankDetected": "Optional bank name",
  "csv": "Date,Narration,Debit,Credit\n14/12/2026,UPI payment,150.00,"
}
```

## UPI statement text

`POST /api/ingestions/preview-upi` (`application/json`)

```json
{
  "accountId": "optional-account-uuid",
  "bankDetected": "Optional bank or UPI provider",
  "text": "Paid ₹150.00 to Shop on 14/12/2026\nReceived INR 500 from Rahul on 15/12/2026"
}
```

Supports copied UPI history / text exports with a recognizable date, INR amount, and debit/credit wording (or UPI/DR and UPI/CR markers).

## Bank SMS messages

`POST /api/ingestions/preview-sms` (`application/json`)

```json
{
  "accountId": "optional-account-uuid",
  "bankDetected": "Optional bank name",
  "text": "Your A/c debited for Rs. 499.00 on 14/12/2026 at STORE.\nINR 2,000 credited to your account on 15/12/2026 from EMPLOYER."
}
```

Provide one message per line. The parser requires a date, an INR/Rs./₹ amount, and clear debit/credit wording.

## PDF statement

`POST /api/ingestions/preview-pdf` with the PDF bytes as the raw request body and `Content-Type: application/pdf`. Optional query parameters: `accountId` and `bankDetected`.

The first implementation supports text-based PDFs with readable text streams and common date / description / amount / DR-CR row layouts. Scanned/image-only PDFs and bank layouts that cannot be confidently read are rejected; OCR and bank-specific PDF layouts are not included in this batch. Files are processed in memory and are not persisted by this endpoint. Maximum PDF size: 8 MB.

## Review and commit

- `GET /api/ingestions` — list recent imports.
- `GET /api/ingestions/:id` — inspect parsed rows.
- `PATCH /api/ingestions/:id/rows` — accept/reject rows and optionally set a category.
- `POST /api/ingestions/:id/commit` — import accepted rows; account selection is required.

The existing transaction deduplication hash is reused across all ingestion types.
