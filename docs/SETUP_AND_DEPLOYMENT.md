# VibeConnect Setup & Deployment Guide

## 1. Prerequisites
- Node.js `>= 20.0.0` (verified on `v22.23.5`)
- npm `>= 10`
- A Supabase project (PostgreSQL + Auth + MFA)
- A LiveKit Cloud project
- A Razorpay account (Test Mode first)

## 2. Installation & Local Development

```bash
# 1. Install workspace dependencies
npm install

# 2. Build shared contracts package
npm --workspace=@vibeconnect/shared run build

# 3. Configure environment files
cp .env.example .env
cp .env.example apps/web/.env.local
# Edit .env (backend secrets) and apps/web/.env.local (NEXT_PUBLIC_* only)

# 4. Run database migrations against your Supabase PostgreSQL instance
psql "$DATABASE_URL" -f supabase/migrations/0001_initial_schema.sql
psql "$DATABASE_URL" -f supabase/migrations/0002_rls_and_policies.sql
psql "$DATABASE_URL" -f supabase/migrations/0003_seed_plans.sql

# 5. Start API (port 4000) and Web (port 3000)
npm run dev
```

> **Important:** Never put `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `LIVEKIT_API_SECRET`, `RAZORPAY_KEY_SECRET`, or `RAZORPAY_WEBHOOK_SECRET` inside `apps/web/.env.local` or any `NEXT_PUBLIC_*` variable.

---

## 3. Supabase Configuration

1. Create a project in Supabase.
2. In **SQL Editor** (or via `psql`), execute migrations in order:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_and_policies.sql`
   - `supabase/migrations/0003_seed_plans.sql`
3. Copy **Project URL**, **anon public key**, **service_role key**, **JWT Secret**, and **Connection string (`DATABASE_URL`)** into `.env`.
4. **Authentication & MFA**:
   - Enable **Email** provider under Authentication -> Providers.
   - Enable **TOTP Multi-Factor Authentication (MFA)** under Authentication -> Multi-Factor.
   - Promote initial moderator/admin accounts in SQL and enroll TOTP MFA so their JWT carries `aal: "aal2"`:
     ```sql
     UPDATE public.profiles SET role = 'admin', verification_status = 'verified', is_dev_approved_tester = TRUE
     WHERE email = 'admin@yourdomain.com';
     ```
5. **Development Tester Gate**:
   - Keep `ALLOW_PUBLIC_MATCHING=false` during development/staging.
   - Set `DEV_APPROVED_TESTER_EMAILS=tester1@example.com,tester2@example.com` (and verify their adult status) so only approved testers can join rooms.

---

## 4. LiveKit Cloud Configuration

1. Create a LiveKit Cloud project.
2. Copy the WebSocket URL (`wss://<your-project>.livekit.cloud`), **API Key**, and **API Secret**.
3. Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` in `.env`, and `NEXT_PUBLIC_LIVEKIT_URL` in `apps/web/.env.local`.
4. Configure LiveKit Webhooks in the LiveKit Cloud dashboard pointing to:
   - `https://<your-api-domain>/api/webhooks/livekit`
   - LiveKit webhooks drive verified `participant_joined` / `participant_left` / `room_finished` media billing state.

---

## 5. Razorpay Test-Mode Configuration

1. Log in to the Razorpay Dashboard and switch to **Test Mode**.
2. Generate Test API Keys (`rzp_test_...` + secret) and set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `NEXT_PUBLIC_RAZORPAY_KEY_ID`.
3. Create a Webhook in Razorpay pointing to:
   - `https://<your-api-domain>/api/webhooks/razorpay`
   - Subscribe to `payment.captured`, `payment.failed`, and `refund.processed`.
   - Copy the webhook secret to `RAZORPAY_WEBHOOK_SECRET`.
4. Keep `RAZORPAY_LIVE_MODE_ENABLED=false` until merchant KYC, compliance review, and live keys (`rzp_live_...`) are explicitly confirmed.

---

## 6. Production Deployment

### Backend (`apps/api`) on Railway
1. Connect repository to Railway with root directory `/`.
2. Build command: `npm install && npm --workspace=@vibeconnect/shared run build && npm --workspace=@vibeconnect/api run build`
3. Start command: `npm --workspace=@vibeconnect/api run start`
4. Set all backend environment variables (`NODE_ENV=production`, `ALLOWED_ORIGINS=https://your-vercel-domain.vercel.app`, `DATABASE_URL`, `SUPABASE_*`, `LIVEKIT_*`, `RAZORPAY_*`, `AGE_VERIFICATION_*`).

### Frontend (`apps/web`) on Vercel
1. Import repository in Vercel with Root Directory set to `apps/web` (or monorepo install at root).
2. Set `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOCKET_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_LIVEKIT_URL`, and `NEXT_PUBLIC_RAZORPAY_KEY_ID`.
3. Deploy and verify `GET /api/health` shows `readiness` green for all configured services.

