# FinPilot — AI-Native Personal Finance OS

[![FinPilot CI](https://github.com/nirbhayyyy18/finpilot/actions/workflows/ci.yml/badge.svg)](https://github.com/nirbhayyyy18/finpilot/actions/workflows/ci.yml)
[![Build Android APK](https://github.com/nirbhayyyy18/finpilot/actions/workflows/android-apk.yml/badge.svg)](https://github.com/nirbhayyyy18/finpilot/actions/workflows/android-apk.yml)

**FinPilot** is a full-stack personal finance management platform tailored for Indian and multi-currency workflows — featuring multi-format bank statement ingestion (PDF, CSV, UPI, SMS), 4-stage auto-categorization, mid-month live budget tracking, 1-day-ahead SIP & bill reminders, Old vs New India tax regime optimization, shared group expense settlement, net worth tracking, an SSE-streaming AI Copilot, and a native **Android APK** built with Capacitor.

- **Live Web App**: [https://finpilot-web-o29o.onrender.com](https://finpilot-web-o29o.onrender.com)
- **Android APK Download**: [https://finpilot-web-o29o.onrender.com/download](https://finpilot-web-o29o.onrender.com/download) (published automatically on GitHub Releases `apk-latest`)
- **API Health Endpoint**: [https://finpilot-api-1v3k.onrender.com/health](https://finpilot-api-1v3k.onrender.com/health)

---

## Core Capabilities

### 1. Multi-Format Statement Ingestion & Auto-Categorization
- **PDF Bank Statements** (`pdfjs-dist`): Multi-column layout reconstruction, reverse-chronological statement handling (Kotak, HDFC, ICICI, IDFC, SBI), wrapped narrations, and running-balance debit/credit inference.
- **CSV / UPI / Bank SMS Parsers**: Header & delimiter auto-detection, Kotak-style two-column Dr/Cr + `D/C` polarity, `DD-MMM-YYYY` / Feb-2025 / timestamp parsing, and automatic skipping of Opening/Closing balance banner lines.
- **4-Stage Categorization Cascade**: `User Rules (contains/regex)` -> `Canonical Merchant Directory` -> `Indian Merchant Keywords` -> `Cached Gemini LLM Fallback`.
- **Smart Deduplication & Transfers**: SHA-256 transaction fingerprinting (`dedupe_hash`) prevents duplicate imports on overlapping date ranges, and own-account transfer pairing keeps net spending accurate.
- **Category-Wise Search**: Search transactions by merchant, narration, notes, **or category name** (e.g., searching `grocery` returns all matching Groceries and split transactions).

### 2. Mid-Month Budgets, Goals & 1-Day-Before Investment Alerts
- **Live Incremental Budgets**: Upload statements in parts (e.g., Dec 1–18, create a Groceries budget, then upload Dec 19–31) — budgets recalculate spend across the entire period and emit `50%`, `80%`, and `100%` alerts immediately on statement commit.
- **Rollover, Pace & AI 50/30/20 Suggestions**: Daily spend pace projection, optional previous-month unused rollover, and history-based budget suggestions.
- **1-Day-Ahead SIP, Investment & Bill Reminders**: Automatically scans scheduled transactions and detected recurring series (`Asia/Kolkata` timezone-aware) to create idempotent `investment_reminder` and `upcoming_bill_reminder` alerts **1 day before** due dates.
- **Savings Goals & Emergency Runway**: Target tracking with milestone alerts (`25% / 50% / 75% / 100%`), what-if monthly simulation, and 6-month emergency fund buffer calculation.

### 3. FinPilot AI Copilot (`⌘J` Quick Drawer & Full-Screen Assistant)
- **Tool-Grounded Answers**: Queries your live accounts, transactions, budgets, spending spikes, forecasts, and tax data using SSE streaming with automatic JSON `/api/ai/chat` fallback.
- **Hinglish & English Support**: Understands natural queries (e.g., *"Is mahine Swiggy pe kitna kharch hua?"*) and formats clean Markdown replies.
- **Human-in-the-Loop Actions**: Proposes budget/goal creations with explicit **Confirm / Cancel** approval cards before mutating ledger data.
- **PII Guardrails & Quotas**: Masks PAN, Aadhaar, UPI VPAs, emails, phone numbers, and account numbers prior to LLM calls, with DB-enforced daily token/call quotas.

### 4. Analytics, Net Worth, India Tax & Shared Wallets
- **Analytics & Financial Health Score (0–100)**: Monthly cash flow, category breakdowns, 90-day spending heatmap, MoM/YoY trends, MAD-based anomaly detection, multi-horizon cashflow forecasting, and CSV export.
- **Net Worth, Credit Cards & Investments**: Tracks bank/cash accounts, credit card billing cycles/utilization, manual assets (Mutual Funds, EPF/PPF, FD, Gold, Property), ledger-linked investments, loans/EMIs, and monthly Net Worth snapshots.
- **India Tax Optimizer**: Database-backed FY `2024-25` & `2025-26` Old vs New regime calculator with HRA exemption, Standard Deduction, `80C`, `80D`, `80CCD(1B)`, home loan interest, surcharge, and 4% cess.
- **Group Expenses & Splits**: Split bills equally, by exact amounts, or by percentages with greedy minimum-cashflow settlement plans.

### 5. Security, Password Reset & Mobile App (PWA + Capacitor Android)
- **Auth & Sessions**: `argon2id` password hashing, HS256 JWT access tokens + SHA-256 rotated refresh tokens (`HttpOnly` cookies on web; `@capacitor/preferences` on Android), instant Demo Mode, and visibility toggles on password inputs.
- **Zero-Config Password Reset**: Direct in-app password reset flow (`/forgot-password` -> `/reset-password`) backed by `SECURITY DEFINER` PostgreSQL functions and active refresh-token revocation.
- **Native Android App**: Exported via `MOBILE_EXPORT=1` + Capacitor 7 with native **Android `LocalNotifications`** tray delivery for budget alerts, anomalies, and 1-day-ahead SIP/bill reminders.
- **Row-Level Security & Integer Money**: All user tables enforce PostgreSQL RLS policies (`app.current_user_id`), and all currency amounts are stored strictly as 64-bit `BigInt` minor units (paise).

---

## Architecture Overview

```mermaid
flowchart LR
  Web["Next.js 15 Web App / PWA"] -->|Same-Origin Proxy /api/*| Proxy["Render Web Proxy (start-web.mjs)"]
  APK["Android APK (Capacitor 7)"] -->|HTTPS + X-Client: mobile| API["Express 5 TypeScript API"]
  Proxy --> API
  API -->|withUserContext + RLS| DB[("Supabase PostgreSQL + pgvector")]
  API -->|PII-Masked Tool Calls| LLM["Gemini OpenAI-Compatible API"]
```

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Node.js 22, TypeScript, Express 5, Drizzle ORM, Zod, Argon2id, Jose JWT, `pdfjs-dist` |
| **Database** | PostgreSQL + `pgvector` + `citext` + `pg_trgm` + Row-Level Security (42 SQL migrations) |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, TanStack Query, Zustand, Recharts |
| **Mobile** | Capacitor 7 (`@capacitor/core`, `@capacitor/local-notifications`, `@capacitor/preferences`), Service Worker PWA |
| **DevOps / Cloud** | Render Blueprint (`render.yaml`), Supabase Session Pooler, Docker Compose + Caddy, GitHub Actions CI & APK Release |

---

## Repository Structure

```text
finpilot/
├── apps/web/                     # Next.js 15 frontend + Capacitor Android wrapper
│   ├── src/app/                  # 22 App Router pages (dashboard, import, transactions, budgets, ai, tax, etc.)
│   ├── src/components/           # AppShell, Quick AI Drawer, AiMarkdown renderer, UI primitives
│   ├── src/lib/                  # apiFetch (cold-start auto-retry + SSE), auth state, money formatting
│   ├── src/mobile/               # Capacitor platform detection, secure refresh storage, Android notifications
│   ├── start-web.mjs             # Production Node server proxying /api/* -> finpilot-api
│   └── capacitor.config.ts       # Capacitor 7 Android configuration
├── backend/                      # Express 5 + Drizzle TypeScript API
│   ├── src/modules/              # 14 domain modules:
│   │   ├── auth/                 # Register, login, demo, refresh rotation, password reset
│   │   ├── accounts/             # Bank, cash, wallet & credit card accounts
│   │   ├── transactions/         # Ledger CRUD, splits, transfer detection, category search
│   │   ├── categories/           # Default + custom user categories (deduplicated)
│   │   ├── categorization/       # 4-stage cascade engine & merchant normalization
│   │   ├── merchants/            # Canonical merchant directory
│   │   ├── ingestion/            # PDF, CSV, UPI & SMS parsers + duplicate hashing + commit sync
│   │   ├── budgets/              # Monthly budgets, rollover, pace, suggestions, threshold alerts
│   │   ├── planning/             # Goals, loans/EMI, recurring detection, assets, net worth, tax, scheduled txns
│   │   ├── groups/               # Shared expense splitting & minimum-transfer settlement
│   │   ├── insights/             # Health score, heatmap, analytics, forecasts, anomalies, global search
│   │   ├── notifications/        # Alert inbox + 1-day-ahead investment/SIP & bill reminder generator
│   │   ├── ai/                   # SSE streaming Copilot, agent tools, PII masker, RAG helper
│   │   └── users/                # Profile, settings, JSON data export & account deletion
│   ├── drizzle/                  # 42 ordered SQL migrations & meta journal
│   └── tests/                    # 75 unit tests across 17 test suites
├── .github/workflows/
│   ├── ci.yml                    # Typecheck, lint, unit tests, Next.js + mobile export verification
│   ├── android-apk.yml           # Automated Capacitor Android APK build & GitHub Release upload
│   └── keep-warm.yml             # Active-hours keep-warm workflow for Render Free tier
├── docs/runbook.md               # Architecture decisions & operational runbook
├── docker-compose.yml            # Self-hosted pgvector + backend + web + Caddy stack
└── render.yaml                   # Render Infrastructure-as-Code Blueprint
```

---

## Local Development Setup

### Prerequisites
- **Node.js** `>= 22.0.0` (see `.node-version`)
- **PostgreSQL** `>= 16` with `pgvector`, `citext`, `pg_trgm`, and `uuid-ossp` extensions (or use `docker compose up -d postgres` / Supabase)

### 1. Backend Setup
```bash
cd backend
cp .env.example .env   # Configure DATABASE_URL, JWT_SECRET (>=32 chars), and optional AI_API_KEY
npm ci
npm run db:deploy      # Applies all 42 migrations cleanly
npm run dev            # Starts API on http://localhost:5000
```

### 2. Frontend Setup
```bash
cd apps/web
npm ci
npm run dev            # Starts Next.js on http://localhost:3000
```

### 3. Running Tests & Verification Checks
```bash
# Backend checks & all 75 unit tests
cd backend
npm run typecheck && npm run build && npm test

# Frontend checks + production + Capacitor mobile static export
cd apps/web
npm run typecheck && npm run lint && npm run build && npm run build:mobile
```

### 4. Docker Compose (All-in-One Self-Hosted)
```bash
cp .env.example .env
docker compose up -d --build
```
Caddy serves the web app on `/` and routes `/api/*` and `/health` to the backend automatically.

---

## Cloud Deployment (Supabase + Render + Android APK)

1. **Database (Supabase)**: Create a Supabase project, copy the **Session Pooler** URI (`aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require`), and run from `backend/`:
   ```bash
   DATABASE_URL="<your-supabase-session-pooler-uri>" npm run db:deploy
   ```
2. **Backend & Web (Render Blueprint)**: Connect this repo in **Render Dashboard -> Blueprints** (`render.yaml`), provide `DATABASE_URL` and `AI_API_KEY`, and deploy.
3. **Android APK**: `.github/workflows/android-apk.yml` automatically builds `finpilot-android.apk` on pushes to `main` (and via manual dispatch) and publishes it to the `apk-latest` GitHub Release served at `/download`.

---

## Handling Render Free Tier Cold Starts ("Service Waking Up...")

Render's **Free Web Service** tier spins services down after **15 minutes of inactivity** and allocates **750 free instance hours/month shared across your entire workspace**. FinPilot mitigates this in two ways:

1. **Built-In Protections (Already Active in This Repo)**:
   - **Active-Hours Keep-Warm ([`.github/workflows/keep-warm.yml`](.github/workflows/keep-warm.yml))**: Pings `/health` and `/` every 12 minutes during peak India daytime hours (**09:30 AM – 08:30 PM IST**), consuming ~682 hours/month across both services — staying safely inside Render's 750-hour shared workspace limit.
   - **Background API Pre-Warm & Cold-Start Retry ([`api.ts`](apps/web/src/lib/api.ts))**: Landing and Login screens immediately ping `/health` on load, and `apiFetch` automatically retries transient `502 / 503 / 504` responses while the API spins up.
   - *(Tip: For stricter 10-minute ping intervals during 9 AM – 8 PM IST without GitHub cron jitter, you can also add a free monitor on **cron-job.org** or **UptimeRobot** pointing to both URLs.)*

2. **Optional Zero-Sleep Upgrade (100% Free, Zero "Waking Up..." Screen 24/7)**:
   - Because Render charges `0` hours for Static Sites (and **Vercel Hobby** is free with no spin-down), hosting `apps/web/` on **Vercel** (setting an environment variable or Next.js rewrite for `/api/*` -> `https://finpilot-api-1v3k.onrender.com/api/*`) makes the website open instantaneously 24/7 and reserves all **750 Render hours/month** for `finpilot-api` alone (`24h × 31d = 744 hrs`), allowing the API to stay awake 24/7 as well.

---

## License

Private / Portfolio Project — built for personal finance tracking, analytics, and AI financial assistance.
