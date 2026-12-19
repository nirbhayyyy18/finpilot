# FinPilot Operations Runbook & Architecture Decisions

## Architecture Summary (Implemented Stack)
- **Backend (`backend/`)**: Node.js 22, TypeScript, Express 5, Drizzle ORM, PostgreSQL 18 with `pgvector`, Row-Level Security (`finpilot_app` role), `argon2id` passwords, HS256 JWT + SHA-256 rotated refresh tokens (`HttpOnly` cookies for web, `X-Client: mobile` token rotation for Capacitor).
- **Frontend (`apps/web/`)**: Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Recharts, TanStack Query, Zustand. All authenticated routes use query parameters (`?id=`, `?session=`) so static Capacitor export (`MOBILE_EXPORT=1`) works without dynamic path export issues.
- **Money Representation**: All monetary fields are stored as 64-bit integer minor units (`BigInt` / `bigint`, e.g., paise for INR) and serialized as decimal strings in JSON responses.

## Local Development
1. Start PostgreSQL (`pgvector` enabled) and run Drizzle migrations inside `backend/`:
   ```bash
   cd backend
   npm ci
   npx drizzle-kit migrate
   npm run dev
   ```
2. Start Next.js frontend inside `apps/web/`:
   ```bash
   cd apps/web
   npm ci
   npm run dev
   ```

## Docker Compose Deployment
```bash
cp .env.example .env
# Edit .env with strong POSTGRES_PASSWORD, JWT_SECRET (>=32 chars), and optional AI_API_KEY
docker compose up -d --build
```
Caddy serves `/` via `web:3000` and `/api/*` + `/health` via `backend:5000`.

## Capacitor Android APK Build
```bash
cd apps/web
npm run build:mobile
npx cap add android   # first time only
npx cap sync android
npx cap open android
```

## Incident & Security Checklists
- **AI Daily Quota**: Controlled via `LLM_DAILY_USER_CAP` (default `100`) and `LLM_DEMO_DAILY_CAP` (default `15`), enforced by `public.get_user_daily_llm_status(uuid)`.
- **PII Guardrails**: `maskPiiForLlm()` masks PAN, Aadhaar, UPI VPAs, phone numbers, emails, and long account numbers before outbound LLM calls.
- **Account Deletion & Export**: Self-service via `/settings` (`GET /api/users/me/export` and `DELETE /api/users/me`).
