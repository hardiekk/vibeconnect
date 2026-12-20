-- ============================================================================
-- VibeConnect Migration 0001: Core Schema, Constraints, & Indexes
-- All timestamps are UTC (TIMESTAMPTZ). All primary keys are UUIDs.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. profiles: User account metadata, role, status, and matching defaults
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT 'Guest',
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'moderator', 'admin')),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'banned')),
  suspended_until TIMESTAMPTZ NULL,
  ban_reason TEXT NULL,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (
    verification_status IN ('unverified', 'pending', 'verified', 'rejected', 'underage')
  ),
  is_dev_approved_tester BOOLEAN NOT NULL DEFAULT FALSE,
  accepted_guidelines_at TIMESTAMPTZ NULL,
  gender TEXT NOT NULL DEFAULT 'prefer_not_to_say' CHECK (
    gender IN ('woman', 'man', 'non_binary', 'prefer_not_to_say')
  ),
  country TEXT NOT NULL DEFAULT 'IN',
  preferred_language TEXT NOT NULL DEFAULT 'en',
  interests TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  last_seen_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_profiles_status_verification
  ON public.profiles (account_status, verification_status);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);

-- 2. age_verifications: Provider references & outcomes (NEVER raw ID documents)
CREATE TABLE IF NOT EXISTS public.age_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_reference_id TEXT NOT NULL UNIQUE,
  assurance_level TEXT NOT NULL DEFAULT 'id_liveness',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'verified', 'rejected', 'underage')
  ),
  verified_at TIMESTAMPTZ NULL,
  expires_at TIMESTAMPTZ NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_age_verifications_user
  ON public.age_verifications (user_id, created_at DESC);

-- 3. plans: Server-authoritative configurable plans (prices strictly in integer paise)
CREATE TABLE IF NOT EXISTS public.plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code IN ('FREE', 'STARTER', 'STANDARD', 'EXTENDED', 'MONTHLY')),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  duration_seconds INTEGER NULL CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  validity_days INTEGER NULL CHECK (validity_days IS NULL OR validity_days > 0),
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE CHECK (is_recurring = FALSE),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 4. payments: Razorpay orders & verified captures (NO card/UPI credentials stored)
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  plan_id UUID NOT NULL REFERENCES public.plans(id) ON DELETE RESTRICT,
  plan_code TEXT NOT NULL,
  razorpay_order_id TEXT NOT NULL UNIQUE,
  razorpay_payment_id TEXT NULL UNIQUE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status TEXT NOT NULL DEFAULT 'created' CHECK (
    status IN ('created', 'authorized', 'captured', 'failed', 'refunded')
  ),
  is_test_mode BOOLEAN NOT NULL DEFAULT TRUE,
  fulfilled_at TIMESTAMPTZ NULL,
  failure_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_payments_user_created
  ON public.payments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments (status);

-- 5. entitlements: Server-managed time & pass balances
CREATE TABLE IF NOT EXISTS public.entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  payment_id UUID NOT NULL UNIQUE REFERENCES public.payments(id) ON DELETE RESTRICT,
  plan_code TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('time_bank', 'monthly_pass')),
  total_seconds INTEGER NULL CHECK (total_seconds IS NULL OR total_seconds >= 0),
  remaining_seconds INTEGER NULL CHECK (remaining_seconds IS NULL OR remaining_seconds >= 0),
  valid_from TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  expires_at TIMESTAMPTZ NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'exhausted', 'expired', 'revoked', 'refunded')
  ),
  active_session_lock UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_entitlements_user_active
  ON public.entitlements (user_id, status, expires_at);

-- 6. match_queue: Active matchmaking waiting queue
CREATE TABLE IF NOT EXISTS public.match_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  socket_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'free' CHECK (mode IN ('free', 'premium')),
  preferred_language TEXT NULL,
  preferred_country TEXT NULL,
  preferred_interests TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  gender_preference TEXT NOT NULL DEFAULT 'any' CHECK (
    gender_preference IN ('any', 'woman', 'man', 'non_binary')
  ),
  user_gender TEXT NOT NULL DEFAULT 'prefer_not_to_say',
  user_country TEXT NOT NULL DEFAULT 'IN',
  user_language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (
    status IN ('waiting', 'reserved', 'cancelled', 'expired')
  ),
  heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- Prevent duplicate active queue entries for the same user
CREATE UNIQUE INDEX IF NOT EXISTS uq_match_queue_active_user
  ON public.match_queue (user_id)
  WHERE status IN ('waiting', 'reserved');

CREATE INDEX IF NOT EXISTS idx_match_queue_waiting
  ON public.match_queue (status, mode, created_at);

-- 7. chat_sessions: Private SFU-routed video rooms
CREATE TABLE IF NOT EXISTS public.chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_name TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL DEFAULT 'free' CHECK (mode IN ('free', 'premium')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'active', 'ended', 'terminated_by_mod')
  ),
  started_at TIMESTAMPTZ NULL,
  ended_at TIMESTAMPTZ NULL,
  last_billed_at TIMESTAMPTZ NULL,
  end_reason TEXT NULL,
  terminated_by UUID NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_status ON public.chat_sessions (status);

-- 8. session_members: Exactly two members per session, at most one active session per user
CREATE TABLE IF NOT EXISTS public.session_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  entitlement_id UUID NULL REFERENCES public.entitlements(id) ON DELETE SET NULL,
  is_premium_billed BOOLEAN NOT NULL DEFAULT FALSE,
  joined_media_at TIMESTAMPTZ NULL,
  left_at TIMESTAMPTZ NULL,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'left', 'disconnected', 'kicked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (session_id, user_id)
);

-- Prevent concurrent active video sessions for one account
CREATE UNIQUE INDEX IF NOT EXISTS uq_session_members_one_active_per_user
  ON public.session_members (user_id)
  WHERE state = 'active';

CREATE INDEX IF NOT EXISTS idx_session_members_session ON public.session_members (session_id);

-- 9. blocks: Mutual exclusion in matchmaking
CREATE TABLE IF NOT EXISTS public.blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_no_self_block CHECK (blocker_id <> blocked_id),
  UNIQUE (blocker_id, blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_blocks_pair ON public.blocks (blocker_id, blocked_id);
CREATE INDEX IF NOT EXISTS idx_blocks_reverse ON public.blocks (blocked_id, blocker_id);

-- 10. reports: Abuse, safety, & automated triage reports
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NULL REFERENCES public.chat_sessions(id) ON DELETE SET NULL,
  reporter_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reported_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user', 'automated_triage')),
  category TEXT NOT NULL CHECK (
    category IN (
      'harassment',
      'non_consensual_sexual_content',
      'suspected_minor',
      'hate_speech',
      'spam_or_scam',
      'self_harm_risk',
      'other'
    )
  ),
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'under_review', 'resolved_action_taken', 'resolved_no_action')
  ),
  reviewed_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  resolution_note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_reports_status_created ON public.reports (status, created_at DESC);

-- 11. webhook_events: Idempotency ledger for Razorpay, LiveKit, & Verification webhooks
CREATE TABLE IF NOT EXISTS public.webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (provider IN ('razorpay', 'livekit', 'age_verification', 'moderation')),
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (provider, event_id)
);

-- 12. audit_logs: Redacted immutable operational & moderation audit trail
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  ip_hash TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

-- 13. appeals: User moderation appeal workflow
CREATE TABLE IF NOT EXISTS public.appeals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected')),
  reviewed_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  decision_note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_appeals_status_created ON public.appeals (status, created_at DESC);

