# VibeConnect API & Socket.IO Reference

All protected HTTP endpoints require `Authorization: Bearer <supabase_access_token>`.

## REST Endpoints

| Method | Path | Auth / Gate | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns service readiness flags and UTC timestamp. |
| `GET` | `/api/profile` | Auth | Returns current user's profile, matching eligibility, and active premium balance. |
| `PATCH` | `/api/profile` | Auth | Updates display name, gender, country, language, interests, and guidelines consent. |
| `POST` | `/api/verification/start` | Auth | Starts third-party adult age assurance session (requires adult declaration + privacy notice). |
| `POST` | `/api/verification/webhook` | HMAC (`x-verification-signature`) | Idempotent provider callback updating verification outcome (`verified`/`rejected`/`underage`). |
| `GET` | `/api/plans` | Public | Lists active plans with server-stored integer paise prices. |
| `GET` | `/api/entitlements` | Auth | Lists user's active summary, entitlements, and payment history. |
| `POST` | `/api/payments/create-order` | Auth | Looks up server-side plan price in paise and creates Razorpay order. |
| `POST` | `/api/payments/verify` | Auth | Verifies Razorpay Checkout signature + fetches captured payment status, grants entitlement atomically. |
| `POST` | `/api/webhooks/razorpay` | HMAC (`x-razorpay-signature`) | Verifies raw-body signature, deduplicates via `webhook_events`, fulfills/fails/refunds idempotently. |
| `POST` | `/api/video/token` | Auth + Verified Adult | Verifies user is an active member of `sessionId` and issues short-lived LiveKit room token. |
| `POST` | `/api/webhooks/livekit` | LiveKit WebhookReceiver | Marks verified media join (`participant_joined`) to start billing and cleans up on `participant_left`/`room_finished`. |
| `POST` | `/api/reports` | Auth | Submits abuse/safety report for human review; if in-session, auto-blocks and ends room. |
| `GET` | `/api/blocks` | Auth | Lists user's blocked accounts. |
| `POST` | `/api/blocks` | Auth | Blocks a user permanently from future matches and ends any shared active session. |
| `GET` | `/api/appeals` | Auth | Lists current user's moderation appeals. |
| `POST` | `/api/appeals` | Auth | Submits a written moderation appeal. |
| `POST` | `/api/webhooks/moderation` | HMAC (`x-moderation-signature`) | Receives automated video triage signals into the human moderation queue. |
| `GET` | `/api/admin/metrics` | Admin/Mod + MFA (`aal2`) | Returns real database metrics and system health. |
| `GET` | `/api/admin/reports` | Admin/Mod + MFA (`aal2`) | Lists open/resolved safety reports and user appeals. |
| `POST` | `/api/admin/moderation` | Admin/Mod + MFA (`aal2`) | Executes `terminate_session`, `suspend_user`, `ban_user`, `unban_user`, `dismiss_report`, `approve_appeal`, `reject_appeal` + writes audit log. |
| `PATCH` | `/api/admin/plans` | Admin/Mod + MFA (`aal2`) | Updates configurable plan price (paise), duration, and active state. |

## Socket.IO Events (`/`)

Handshake requires `auth: { token }` and valid `Origin` matching `ALLOWED_ORIGINS`.

- **Client -> Server**
  - `queue:join` (`{ mode, language?, country?, interests?, genderPreference? }`, ack)
  - `queue:heartbeat`
  - `queue:leave`
  - `session:media-ready` (`{ sessionId }`)
  - `session:next` (`{ sessionId }`)
  - `session:stop` (`{ sessionId }`)
- **Server -> Client**
  - `state:sync` (`{ premium, activeSession }`)
  - `queue:waiting` / `queue:left`
  - `match:found` (`{ sessionId, roomName, mode, partner }` — excludes partner email/IP)
  - `session:activated` (`{ sessionId, startedAt, premium }`)
  - `premium:time-update` (`{ sessionId, remainingSeconds }`)
  - `premium:low-time-warning` (`{ remainingSeconds }`)
  - `premium:expired` (`{ sessionId, message }`)
  - `session:ended` (`{ sessionId, reason, terminatedByModerator?, premium }`)

