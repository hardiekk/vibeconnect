-- ============================================================================
-- VibeConnect Migration 0003: Seed Configurable Premium Plans (Paise Values)
-- ============================================================================

INSERT INTO public.plans (code, name, description, price_paise, currency, duration_seconds, validity_days, is_recurring, is_active)
VALUES
  ('FREE', 'Free Random', 'Standard random matching with community safety protections.', 0, 'INR', NULL, NULL, FALSE, TRUE),
  ('STARTER', 'Starter Pass', '30 minutes of active premium-filtered conversation time.', 900, 'INR', 1800, NULL, FALSE, TRUE),
  ('STANDARD', 'Standard Pass', '60 minutes of active premium-filtered conversation time.', 1900, 'INR', 3600, NULL, FALSE, TRUE),
  ('EXTENDED', 'Extended Pass', '180 minutes of active premium-filtered conversation time.', 4900, 'INR', 10800, NULL, FALSE, TRUE),
  ('MONTHLY', 'Monthly Pass', 'Unlimited premium matching filters for 30 calendar days (no auto-renewal).', 49900, 'INR', NULL, 30, FALSE, TRUE)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_paise = EXCLUDED.price_paise,
  duration_seconds = EXCLUDED.duration_seconds,
  validity_days = EXCLUDED.validity_days,
  is_recurring = FALSE;

