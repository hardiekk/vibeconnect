# VibeConnect

Minimal, security-first adult (18+) social video discovery MVP built as a modular monolith with Next.js, TypeScript, Tailwind CSS, Express, Socket.IO, LiveKit Cloud, Supabase (Auth + PostgreSQL + RLS), and Razorpay.

## Documentation Index
- [Architecture & Folder Structure](docs/ARCHITECTURE.md)
- [Setup, Configuration & Deployment](docs/SETUP_AND_DEPLOYMENT.md)
- [API & Socket.IO Reference](docs/API.md)
- [Security & Safety Checklist](docs/SECURITY_CHECKLIST.md)

## Quick Commands

```bash
npm install
npm --workspace=@vibeconnect/shared run build
npm run typecheck
npm test
npm run build
```

## Known Limitations (MVP Scope)
1. **External Provider Activation**: Age verification (`AGE_VERIFICATION_*`), video moderation triage (`MODERATION_*`), LiveKit Cloud (`LIVEKIT_*`), Supabase (`SUPABASE_*`, `DATABASE_URL`), and Razorpay (`RAZORPAY_*`) require real credentials before enabling those features in live environments; unconfigured integrations remain explicitly disabled.
2. **Public Matching Gate**: `ALLOW_PUBLIC_MATCHING` defaults to `false`, restricting matching to verified `DEV_APPROVED_TESTER_EMAILS` until third-party age verification and human moderation staffing are active.
3. **Ephemeral Fallback on Missing `DATABASE_URL`**: If `DATABASE_URL` is omitted locally, the API boots with a non-persistent in-memory store strictly so health/setup screens remain inspectable; configure `DATABASE_URL` for any persistent environment.
4. **Razorpay Live Mode**: `RAZORPAY_LIVE_MODE_ENABLED` must stay `false` (test mode) until merchant KYC and production compliance checks are completed.

