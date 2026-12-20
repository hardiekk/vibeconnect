# VibeConnect Architecture & Folder Structure

VibeConnect uses a **modular monolith architecture** inside an npm workspace monorepo. It avoids unnecessary microservices during the MVP stage while preserving crisp internal domain boundaries, strict TypeScript contracts, and PostgreSQL transactional guarantees.

## High-Level Architecture

```
+-------------------------------------------------------------------+
|                        Next.js Frontend (Vercel)                  |
|  - Dark charcoal UI (Tailwind CSS + shadcn/ui components)         |
|  - Supabase Auth client (JWT + MFA session)                       |
|  - LiveKit WebRTC SFU client (managed media, no direct P2P IP)    |
|  - Authenticated Socket.IO client (matchmaking + synced timers)   |
|  - Razorpay Checkout launcher (price/duration never trusted)      |
+---------------------------------+---------------------------------+
                                  | HTTPS + WSS (CORS & Origin Checked)
+---------------------------------v---------------------------------+
|             Express + Socket.IO Modular Monolith (Railway)        |
|  Modules:                                                         |
|   - auth/         Supabase JWT verification, tester/adult gate,   |
|                   admin MFA enforcement, rate limiting            |
|   - verification/ Age assurance start + signed webhook            |
|   - matchmaking/  Socket.IO rooms, queue, atomic pairing, cleanup |
|   - billing/      Plans, Razorpay orders, raw-body webhooks,      |
|                   idempotent entitlement ledger & time debiting   |
|   - video/        LiveKit room authorization, short-lived tokens, |
|                   LiveKit room/participant webhooks               |
|   - safety/       Reports, blocks, moderation triage, appeals     |
|   - admin/        Real DB metrics, report queue, room kill, bans  |
+---------------------------------+---------------------------------+
                                  | Parameterized SQL / Pool / Service Role
+---------------------------------v---------------------------------+
|                  Supabase PostgreSQL + RLS                        |
|  - Transactional row-level locking for atomic match reservation   |
|  - Unique partial indexes preventing duplicate queues/sessions    |
|  - Idempotent webhook_events & payment fulfillment constraints    |
|  - Row Level Security isolating user data from admin/mod tables   |
+-------------------------------------------------------------------+
```

## Monorepo Folder Structure

```
vibeconnect/
├── package.json                       # Workspace root scripts
├── tsconfig.base.json                 # Shared strict TS compiler settings
├── .env.example                       # Complete environment template
├── scripts/
│   ├── migrate.sh                     # Ordered PostgreSQL migration runner
│   └── check-env.mjs                  # Safe env readiness checker
├── docs/
│   ├── ARCHITECTURE.md                # System design & module boundaries
│   ├── SETUP_AND_DEPLOYMENT.md        # Supabase, LiveKit, Razorpay, Vercel, Railway
│   ├── API.md                         # REST & Socket.IO API specification
│   └── SECURITY_CHECKLIST.md          # Pre-launch security & safety gates
├── supabase/
│   └── migrations/
│       ├── 0001_initial_schema.sql    # Core tables, constraints, indexes
│       ├── 0002_rls_and_policies.sql  # RLS policies & privilege hardening
│       └── 0003_seed_plans.sql        # Default configurable INR plans (in paise)
├── packages/
│   └── shared/                        # @vibeconnect/shared
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── constants.ts           # Plan codes, statuses, report categories
│           └── schemas.ts             # Zod schemas shared by API & Web
└── apps/
    ├── api/                           # @vibeconnect/api (Express + Socket.IO)
    │   ├── .env.example               # Backend-only env template (Railway)
    │   ├── package.json
    │   ├── tsconfig.json
    │   ├── vitest.config.ts
    │   ├── src/
    │   │   ├── index.ts               # HTTP + Socket.IO server entrypoint
    │   │   ├── app.ts                 # Express app factory (testable)
    │   │   ├── config/                # Env validation & integration readiness
    │   │   ├── db/                    # PostgreSQL pool + repository interface + test adapter
    │   │   ├── middleware/            # Auth, adult gate, admin MFA, rate limit, CSP/CORS, errors
    │   │   ├── modules/
    │   │   │   ├── profile/           # GET/PATCH /api/profile, guidelines consent
    │   │   │   ├── verification/      # Adult age assurance start & webhook
    │   │   │   ├── billing/           # Plans, Razorpay orders/verify/webhook, time ledger
    │   │   │   ├── video/             # LiveKit short-lived token + webhook
    │   │   │   ├── matchmaking/       # Queue, preferences, atomic pairing, Socket.IO gateway
    │   │   │   ├── safety/            # Reports, blocks, appeals, automated hook
    │   │   │   └── admin/             # Metrics, moderation queue, session terminate, bans
    │   │   └── utils/                 # Redacted logger, crypto timing-safe helpers
    │   └── tests/
    │       ├── helpers/               # Shared API test harness
    │       ├── matchmaking.test.ts    # Pairing, skip, disconnect, blocks, gates
    │       ├── billing.test.ts        # Razorpay signatures, webhooks, time expiry
    │       └── safety-admin.test.ts   # Reports, MFA admin gate, room termination
    └── web/                           # @vibeconnect/web (Next.js App Router)
        ├── .env.local.example         # Frontend-only public env template (Vercel)
        ├── package.json
        ├── tsconfig.json
        ├── tailwind.config.ts
        ├── next.config.ts             # CSP & security headers
        ├── tests/
        │   └── ui-behavior.test.ts    # Media permissions, mobile drawer, pages
        └── src/
            ├── app/
            │   ├── layout.tsx         # Dark charcoal shell, typography, navbar
            │   ├── page.tsx           # Landing page
            │   ├── auth/page.tsx      # Login & registration
            │   ├── verify/page.tsx    # Adult age verification & guidelines
            │   ├── setup/page.tsx     # Camera & microphone test setup
            │   ├── chat/page.tsx      # Video chat workspace
            │   ├── plans/page.tsx     # Premium plans & Razorpay checkout
            │   ├── account/page.tsx   # Account, active entitlements, payment history, appeals
            │   ├── safety/page.tsx    # Safety, moderation & privacy disclosure
            │   └── admin/page.tsx     # Admin moderation & real-time metrics dashboard
            ├── components/
            │   ├── ui/                # Accessible shadcn-style primitives
            │   ├── layout/            # navbar.tsx, config-guard.tsx
            │   └── chat/              # video-workspace.tsx
            └── lib/
                ├── api.ts             # Typed API client
                ├── supabase.ts        # Browser Supabase client
                └── socket.ts          # Authenticated Socket.IO client
```

## Security & Trust Boundaries

1. **Zero Client Trust for Billing & Access**: Plan prices (integer paise), durations, room access, and active premium seconds live strictly on the backend and PostgreSQL.
2. **Managed SFU Media Routing**: All audio/video routes through LiveKit Cloud SFU so participants never learn each other's direct IP addresses.
3. **Privacy & Safety Disclosures**: Automated safety triage is disclosed prior to joining rooms; calls are never permanently recorded; AI detections trigger human review rather than irreversible automated bans.
4. **Atomic Concurrency Control**: PostgreSQL transactions, `FOR UPDATE SKIP LOCKED`, and unique partial constraints guarantee no self-matching, no duplicate queue entries, no concurrent sessions per account, and idempotent payment webhook fulfillment.

