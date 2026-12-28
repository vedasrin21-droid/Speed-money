# SpeedMoney — Verification Portal

A fresh full-stack starter for a consent-led identity and credit-verification journey.

## Stack
- Frontend: React + Vite + TypeScript + Tailwind CSS
- Backend: Node.js + Express + TypeScript
- Database: PostgreSQL + Prisma
- Auth: JWT + bcrypt
- Provider layer: simulated adapters by default; configurable HTTP adapters for approved sandbox providers

## Quick start
1. Install Node.js 20+ and PostgreSQL.
2. Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL`, `JWT_SECRET`, and `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
3. Copy `frontend/.env.example` to `frontend/.env`.
4. From `backend`: `npm install`, `npx prisma generate`, `npx prisma migrate dev --name init`, `npm run dev`.
5. From `frontend`: `npm install`, `npm run dev`.
6. Open the Vite URL. Admin login uses the credentials configured in the backend environment.

## Demo vs real provider mode
Set `VERIFICATION_MODE=mock` for simulated responses.
Set `VERIFICATION_MODE=live` only after you have an approved provider sandbox account and have configured the provider-specific base URL, API key, and endpoint paths in `.env`.

The generic live adapter is deliberately fail-closed: missing credentials or endpoint paths return a configuration error. It does not pretend a real verification occurred.

## Important integration boundary
There is no universal Aadhaar, PAN, CIBIL, or bank-verification API. Each regulated data provider has its own onboarding, consent, request signing, sandbox credentials, and response schema. Replace/extend the adapters in `src/providers/` to match the exact provider's official documentation. Do not send Aadhaar OTPs or raw identity data to an unapproved endpoint.

## Data safety
- This starter accepts only Aadhaar last-four digits in the demo workflow; never collect/store full Aadhaar numbers or OTPs here.
- PAN input is masked before persistence. For a real provider, transmit only through an approved encrypted provider integration after explicit consent.
- Credit score and bank verification outputs are access-controlled and are not exposed on the public landing page.
- Admin dashboard requires authentication.
- Use HTTPS, production secrets, rate limiting, audit logging, retention/deletion policy, and legal/provider approvals before production.
- Demo results are clearly marked `SIMULATED`.

## API
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/applications`
- `GET /api/applications/me`
- `POST /api/verifications/:type` (`aadhaar`, `pan`, `cibil`, `bank`)
- `GET /api/admin/overview` (admin only)
- `GET /api/admin/applications` (admin only)

## First admin
On startup, the backend creates an admin using `ADMIN_EMAIL` and `ADMIN_PASSWORD` if no user with that email exists. Change the default password immediately.

## Deploy on Railway
You can deploy this repository as a **single Railway service** (recommended) or as **two separate services** (`backend` and `frontend`).

### Option 1: Single service (root directory)
1. Create a new Railway project from this GitHub repository and add a **PostgreSQL** database service.
2. On the app service, set the environment variables:
   - `NODE_ENV=production`
   - `DATABASE_URL=${{Postgres.DATABASE_URL}}`
   - `JWT_SECRET=<at-least-32-random-characters>`
   - `ADMIN_EMAIL=<your-admin-email>`
   - `ADMIN_PASSWORD=<strong-password-at-least-12-chars>`
   - `VERIFICATION_MODE=mock` (or `live` with `PROVIDER_BASE_URL`, `PROVIDER_API_KEY`, `PROVIDER_API_SECRET` for Sandbox.co.in PAN & bank penniless verification)
3. Railway uses the root `railway.json` and `package.json` to build both `backend` and `frontend`, run `prisma migrate deploy`, and serve both the React app and `/api/*` from Express.

### Option 2: Separate backend & frontend services
- **Backend service**: Set Root Directory to `backend`, add `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `VERIFICATION_MODE=mock`, and `FRONTEND_ORIGIN=https://<your-frontend-domain>.up.railway.app`.
- **Frontend service**: Set Root Directory to `frontend` and add `VITE_API_URL=https://<your-backend-domain>.up.railway.app/api`.
