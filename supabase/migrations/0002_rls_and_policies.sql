-- ============================================================================
-- VibeConnect Migration 0002: Row Level Security (RLS) & Access Hardening
-- Users can ONLY read their own profile, payments, entitlements, blocks, and appeals.
-- Operational, moderation, webhook, and audit records are restricted to backend service_role.
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.age_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appeals ENABLE ROW LEVEL SECURITY;

-- Profiles: users can view their own profile; updates go through validated backend API
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

-- Plans: active pricing plans are readable by authenticated/anon clients (read-only)
CREATE POLICY "Active plans are publicly readable"
  ON public.plans FOR SELECT
  TO anon, authenticated
  USING (is_active = TRUE);

-- Age verifications: users can view only their own verification status (no provider secrets)
CREATE POLICY "Users can view own age verification status"
  ON public.age_verifications FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Payments: users can view only their own payment records
CREATE POLICY "Users can view own payments"
  ON public.payments FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Entitlements: users can view only their own entitlements
CREATE POLICY "Users can view own entitlements"
  ON public.entitlements FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Blocks: users can view only blocks they created
CREATE POLICY "Users can view own created blocks"
  ON public.blocks FOR SELECT
  TO authenticated
  USING (auth.uid() = blocker_id);

-- Appeals: users can view only their own appeals
CREATE POLICY "Users can view own appeals"
  ON public.appeals FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Reports: users can view only reports they submitted (reporter_id = auth.uid())
CREATE POLICY "Users can view own submitted reports"
  ON public.reports FOR SELECT
  TO authenticated
  USING (auth.uid() = reporter_id);

-- Session members: users can view their own session membership records
CREATE POLICY "Users can view own session memberships"
  ON public.session_members FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Explicitly no client-direct policies on match_queue, chat_sessions,
-- webhook_events, or audit_logs: only backend service_role bypasses RLS.

-- Auto-create profile row on Supabase auth signup
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(split_part(NEW.email, '@', 1), 'Member')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

