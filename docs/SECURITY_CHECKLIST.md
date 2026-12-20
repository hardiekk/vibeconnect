# VibeConnect Security & Safety Checklist

- [x] **No Hardcoded Secrets**: All keys, JWT secrets, Razorpay secrets, and LiveKit secrets load strictly from environment variables.
- [x] **Server-Authoritative Pricing & Billing**: Plan prices stored as integer `price_paise` in PostgreSQL; browser-supplied prices/durations are never accepted.
- [x] **Atomic Idempotent Payment Fulfillment**: Razorpay Checkout verifies HMAC-SHA256 (`order_id|payment_id`) + fetches captured payment; Razorpay webhook verifies `x-razorpay-signature` over raw request body and deduplicates via `webhook_events (provider, event_id)` + `entitlements (payment_id)`.
- [x] **No Auto-Renewal / No Stored Card or UPI Data**: `plans.is_recurring` constrained to `FALSE`; zero card/UPI fields stored in database.
- [x] **LiveKit SFU IP Privacy**: Direct peer-to-peer WebRTC IPs are never exposed; all media routes through LiveKit SFU with short-lived (`LIVEKIT_TOKEN_TTL_SECONDS`) room-scoped tokens.
- [x] **Truthful Encryption Disclosure**: Does not claim end-to-end encryption where server-side safety moderation may operate.
- [x] **Adult Age Assurance Gate**: Requires third-party verification result (`verification_status = 'verified'`), guidelines acceptance, and pre-launch dev tester allowlist (`ALLOW_PUBLIC_MATCHING=false`). Raw ID documents are never stored.
- [x] **Concurrency & Race Condition Prevention**: PostgreSQL transactions + `FOR UPDATE SKIP LOCKED` + partial unique indexes (`uq_match_queue_active_user`, `uq_session_members_one_active_per_user`) block self-matching, duplicate queues, concurrent tabs, and blocked-user rematches.
- [x] **Row Level Security (RLS)**: Enabled on all 13 tables; users can read only their own private records while operational/moderation tables stay isolated to backend `service_role`.
- [x] **Admin MFA Enforcement**: All `/api/admin/*` routes enforce `role IN ('admin', 'moderator')` AND `aal === 'aal2'`.
- [x] **Transport, Headers, Validation & Rate Limiting**: Helmet CSP, restricted CORS & WebSocket `Origin` checks, Zod validation on all inputs, parameterized SQL, account+IP rate limiters, and redacted structured logs.

