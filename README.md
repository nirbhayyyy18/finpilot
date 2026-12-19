# FinPilot

**Your India-First, AI-Native Personal Finance OS**

FinPilot is a full-stack personal finance management platform built for Indian bank statements (PDF/CSV/SMS/UPI), credit card cycles, Old vs New tax regime planning, shared expenses, and conversational AI insights.

## Stack

- **Backend (`backend/`)**: Node.js 22, TypeScript, Express 5, Drizzle ORM, PostgreSQL + `pgvector`, Row-Level Security, `argon2id` auth, HS256 JWT + SHA-256 rotated refresh tokens (`HttpOnly` cookies on web, `X-Client: mobile` token rotation on Capacitor).
- **Frontend (`apps/web/`)**: Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Recharts, TanStack Query, Zustand, installable PWA, and Capacitor Android export (`MOBILE_EXPORT=1`).
- **Cloud & Infra**: [render.yaml](render.yaml) Blueprint (Render Web Services for API + Next.js same-origin proxy + Supabase PostgreSQL), `docker-compose.yml` (`pgvector`, `backend`, `web`, `caddy`), `.github/workflows/ci.yml`, and [docs/runbook.md](docs/runbook.md).

## Core Modules

- **Auth, Demo & Data Hygiene**: Sign up/login, instant 1-click Demo Mode (`POST /api/auth/demo`), active session revocation, JSON export, and permanent account deletion.
- **Accounts, Cards & Net Worth**: Bank/cash/wallet accounts, credit card billing-cycle utilization, manual assets (Mutual Funds, EPF/PPF, FD, Gold, Real Estate), liabilities/loans, and Net Worth snapshots.
- **Ingestion & Auto-Categorization**: Layout-aware PDF (`pdfjs-dist`) and Kotak/HDFC/ICICI/IDFC/SBI CSV/SMS/UPI parsing, duplicate fingerprinting, transfer pairing, and 4-stage cascade categorization (`User Rules -> Merchant Directory -> Indian Keywords -> Cached Gemini LLM`).
- **Budgets & Goals**: Monthly budgets with rollover, daily pace projection, AI 50/30/20 suggestions, savings goals with milestone notifications (25/50/75/100%), What-If simulator, and 6-month Emergency Fund runway.
- **Analytics, Forecasting & Anomalies**: 1-month default Financial Health Score (0–100), 90-day spending heatmap, MoM/YoY trends, CSV export, multi-horizon forecasting, and MAD-based anomaly detection.
- **India Tax Optimizer**: DB-driven FY `2024-25` and `2025-26` Old vs New tax comparison with HRA exemption, standard deduction, 80C/80D/80CCD(1B), surcharge, and 4% cess.
- **Shared Wallets & AI Copilot**: Equal/Exact/Percent group expense splits with simplified settlement debt graph, plus SSE streaming AI Copilot with tool transparency and PII masking.

## Quickstart (Local)

### 1. Backend
```bash
cd backend
npm ci
npm run db:deploy
npm run dev
```

### 2. Frontend
```bash
cd apps/web
npm ci
npm run dev
```

## Cloud Deployment (Supabase + Render)

1. Create a **Supabase** PostgreSQL project and copy its **Session Pooler** URI (`aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require`).
2. Run `DATABASE_URL="<session-pooler-uri>" npm run db:deploy` inside `backend/` (enables `citext`, `pg_trgm`, `uuid-ossp`, `vector` and applies all 40 migrations).
3. In **Render Dashboard -> Blueprints**, connect this GitHub repo (`render.yaml`), provide `DATABASE_URL` and `AI_API_KEY`, and click **Apply**.

## Docker Compose (Self-Hosted)
```bash
cp .env.example .env
docker compose up -d --build
```
