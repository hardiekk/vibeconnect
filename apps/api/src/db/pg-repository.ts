import crypto from 'node:crypto';
import type {
  GenderOption,
  ModerationAction,
  PlanCode,
  ReportCategory,
  UserRole,
} from '@vibeconnect/shared';
import { Pool, type PoolClient } from 'pg';
import { scoreMatchCompatibility } from './matching-utils.js';
import type {
  AppRepository,
  EnqueueInput,
  FulfillPaymentInput,
} from './repository.js';
import type {
  AdminMetrics,
  AgeVerification,
  Appeal,
  AuditLog,
  Block,
  ChatSession,
  Entitlement,
  MatchQueueEntry,
  MatchReservationResult,
  Payment,
  Plan,
  PremiumSummary,
  Profile,
  Report,
  SessionMember,
} from './types.js';

function iso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function isoNullable(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return iso(v);
}

function mapProfile(r: Record<string, unknown>): Profile {
  return {
    id: String(r.id),
    email: String(r.email),
    displayName: String(r.display_name),
    role: r.role as Profile['role'],
    accountStatus: r.account_status as Profile['accountStatus'],
    suspendedUntil: isoNullable(r.suspended_until),
    banReason: r.ban_reason ? String(r.ban_reason) : null,
    verificationStatus: r.verification_status as Profile['verificationStatus'],
    isDevApprovedTester: Boolean(r.is_dev_approved_tester),
    acceptedGuidelinesAt: isoNullable(r.accepted_guidelines_at),
    gender: r.gender as Profile['gender'],
    country: String(r.country),
    preferredLanguage: String(r.preferred_language),
    interests: Array.isArray(r.interests) ? r.interests.map(String) : [],
    lastSeenAt: isoNullable(r.last_seen_at),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

function mapPlan(r: Record<string, unknown>): Plan {
  return {
    id: String(r.id),
    code: r.code as PlanCode,
    name: String(r.name),
    description: String(r.description),
    pricePaise: Number(r.price_paise),
    currency: 'INR',
    durationSeconds: r.duration_seconds === null ? null : Number(r.duration_seconds),
    validityDays: r.validity_days === null ? null : Number(r.validity_days),
    isRecurring: Boolean(r.is_recurring),
    isActive: Boolean(r.is_active),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

function mapPayment(r: Record<string, unknown>): Payment {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    planId: String(r.plan_id),
    planCode: r.plan_code as PlanCode,
    razorpayOrderId: String(r.razorpay_order_id),
    razorpayPaymentId: r.razorpay_payment_id ? String(r.razorpay_payment_id) : null,
    amountPaise: Number(r.amount_paise),
    currency: 'INR',
    status: r.status as Payment['status'],
    isTestMode: Boolean(r.is_test_mode),
    fulfilledAt: isoNullable(r.fulfilled_at),
    failureReason: r.failure_reason ? String(r.failure_reason) : null,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

function mapEntitlement(r: Record<string, unknown>): Entitlement {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    paymentId: String(r.payment_id),
    planCode: r.plan_code as PlanCode,
    kind: r.kind as Entitlement['kind'],
    totalSeconds: r.total_seconds === null ? null : Number(r.total_seconds),
    remainingSeconds: r.remaining_seconds === null ? null : Number(r.remaining_seconds),
    validFrom: iso(r.valid_from),
    expiresAt: isoNullable(r.expires_at),
    status: r.status as Entitlement['status'],
    activeSessionLock: r.active_session_lock ? String(r.active_session_lock) : null,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

function mapQueue(r: Record<string, unknown>): MatchQueueEntry {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    socketId: String(r.socket_id),
    mode: r.mode as MatchQueueEntry['mode'],
    preferredLanguage: r.preferred_language ? String(r.preferred_language) : null,
    preferredCountry: r.preferred_country ? String(r.preferred_country) : null,
    preferredInterests: Array.isArray(r.preferred_interests) ? r.preferred_interests.map(String) : [],
    genderPreference: r.gender_preference as MatchQueueEntry['genderPreference'],
    userGender: r.user_gender as MatchQueueEntry['userGender'],
    userCountry: String(r.user_country),
    userLanguage: String(r.user_language),
    status: r.status as MatchQueueEntry['status'],
    heartbeatAt: iso(r.heartbeat_at),
    createdAt: iso(r.created_at),
  };
}

function mapSession(r: Record<string, unknown>): ChatSession {
  return {
    id: String(r.id),
    roomName: String(r.room_name),
    mode: r.mode as ChatSession['mode'],
    status: r.status as ChatSession['status'],
    startedAt: isoNullable(r.started_at),
    endedAt: isoNullable(r.ended_at),
    lastBilledAt: isoNullable(r.last_billed_at),
    endReason: r.end_reason ? String(r.end_reason) : null,
    terminatedBy: r.terminated_by ? String(r.terminated_by) : null,
    createdAt: iso(r.created_at),
  };
}

function mapMember(r: Record<string, unknown>): SessionMember {
  return {
    id: String(r.id),
    sessionId: String(r.session_id),
    userId: String(r.user_id),
    entitlementId: r.entitlement_id ? String(r.entitlement_id) : null,
    isPremiumBilled: Boolean(r.is_premium_billed),
    joinedMediaAt: isoNullable(r.joined_media_at),
    leftAt: isoNullable(r.left_at),
    state: r.state as SessionMember['state'],
    createdAt: iso(r.created_at),
  };
}

export class PostgresRepository implements AppRepository {
  constructor(private readonly pool: Pool) {}

  private async withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getProfile(userId: string): Promise<Profile | null> {
    const res = await this.pool.query('SELECT * FROM public.profiles WHERE id = $1', [userId]);
    return res.rows[0] ? mapProfile(res.rows[0]) : null;
  }

  async upsertProfile(input: {
    id: string;
    email: string;
    displayName?: string;
    role?: UserRole;
    isDevApprovedTester?: boolean;
  }): Promise<Profile> {
    const res = await this.pool.query(
      `INSERT INTO public.profiles (id, email, display_name, role, is_dev_approved_tester)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET
         email = EXCLUDED.email,
         updated_at = timezone('utc', now())
       RETURNING *`,
      [
        input.id,
        input.email,
        input.displayName ?? (input.email.split('@')[0] || 'Member'),
        input.role ?? 'user',
        input.isDevApprovedTester ?? false,
      ]
    );
    return mapProfile(res.rows[0]);
  }

  async updateProfile(
    userId: string,
    patch: Partial<{
      displayName: string;
      gender: GenderOption;
      country: string;
      preferredLanguage: string;
      interests: string[];
      acceptedGuidelinesAt: string | null;
      lastSeenAt: string;
      isDevApprovedTester: boolean;
    }>
  ): Promise<Profile | null> {
    const sets: string[] = [];
    const vals: unknown[] = [];
    let idx = 1;

    if (patch.displayName !== undefined) {
      sets.push(`display_name = $${idx++}`);
      vals.push(patch.displayName);
    }
    if (patch.gender !== undefined) {
      sets.push(`gender = $${idx++}`);
      vals.push(patch.gender);
    }
    if (patch.country !== undefined) {
      sets.push(`country = $${idx++}`);
      vals.push(patch.country);
    }
    if (patch.preferredLanguage !== undefined) {
      sets.push(`preferred_language = $${idx++}`);
      vals.push(patch.preferredLanguage);
    }
    if (patch.interests !== undefined) {
      sets.push(`interests = $${idx++}`);
      vals.push(patch.interests);
    }
    if (patch.acceptedGuidelinesAt !== undefined) {
      sets.push(`accepted_guidelines_at = $${idx++}`);
      vals.push(patch.acceptedGuidelinesAt);
    }
    if (patch.lastSeenAt !== undefined) {
      sets.push(`last_seen_at = $${idx++}`);
      vals.push(patch.lastSeenAt);
    }
    if (patch.isDevApprovedTester !== undefined) {
      sets.push(`is_dev_approved_tester = $${idx++}`);
      vals.push(patch.isDevApprovedTester);
    }

    if (sets.length === 0) return this.getProfile(userId);
    sets.push(`updated_at = timezone('utc', now())`);
    vals.push(userId);

    const res = await this.pool.query(
      `UPDATE public.profiles SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
      vals
    );
    return res.rows[0] ? mapProfile(res.rows[0]) : null;
  }

  async createAgeVerification(input: {
    userId: string;
    provider: string;
    providerReferenceId: string;
    assuranceLevel: string;
    status: 'pending' | 'verified' | 'rejected' | 'underage';
    metadata?: Record<string, unknown>;
  }): Promise<AgeVerification> {
    return this.withTx(async (client) => {
      const res = await client.query(
        `INSERT INTO public.age_verifications
          (user_id, provider, provider_reference_id, assurance_level, status, verified_at, metadata)
         VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 = 'verified' THEN timezone('utc', now()) ELSE NULL END, $6)
         RETURNING *`,
        [
          input.userId,
          input.provider,
          input.providerReferenceId,
          input.assuranceLevel,
          input.status,
          JSON.stringify(input.metadata ?? {}),
        ]
      );
      await client.query(
        `UPDATE public.profiles SET verification_status = $1, updated_at = timezone('utc', now()) WHERE id = $2`,
        [input.status, input.userId]
      );
      const r = res.rows[0];
      return {
        id: String(r.id),
        userId: String(r.user_id),
        provider: String(r.provider),
        providerReferenceId: String(r.provider_reference_id),
        assuranceLevel: String(r.assurance_level),
        status: r.status,
        verifiedAt: isoNullable(r.verified_at),
        expiresAt: isoNullable(r.expires_at),
        metadata: (r.metadata ?? {}) as Record<string, unknown>,
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      };
    });
  }

  async completeAgeVerification(input: {
    userId: string;
    providerReferenceId: string;
    outcome: 'verified' | 'rejected' | 'underage';
    assuranceLevel: string;
  }): Promise<AgeVerification | null> {
    return this.withTx(async (client) => {
      const res = await client.query(
        `UPDATE public.age_verifications
         SET status = $1,
             assurance_level = $2,
             verified_at = CASE WHEN $1 = 'verified' THEN timezone('utc', now()) ELSE NULL END,
             updated_at = timezone('utc', now())
         WHERE provider_reference_id = $3 AND user_id = $4
         RETURNING *`,
        [input.outcome, input.assuranceLevel, input.providerReferenceId, input.userId]
      );
      if (!res.rows[0]) return null;
      await client.query(
        `UPDATE public.profiles SET verification_status = $1, updated_at = timezone('utc', now()) WHERE id = $2`,
        [input.outcome, input.userId]
      );
      const r = res.rows[0];
      return {
        id: String(r.id),
        userId: String(r.user_id),
        provider: String(r.provider),
        providerReferenceId: String(r.provider_reference_id),
        assuranceLevel: String(r.assurance_level),
        status: r.status,
        verifiedAt: isoNullable(r.verified_at),
        expiresAt: isoNullable(r.expires_at),
        metadata: (r.metadata ?? {}) as Record<string, unknown>,
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      };
    });
  }

  async getPlans(includeInactive = false): Promise<Plan[]> {
    const res = await this.pool.query(
      includeInactive
        ? 'SELECT * FROM public.plans ORDER BY price_paise ASC'
        : 'SELECT * FROM public.plans WHERE is_active = TRUE ORDER BY price_paise ASC'
    );
    return res.rows.map(mapPlan);
  }

  async getPlanByCode(code: PlanCode): Promise<Plan | null> {
    const res = await this.pool.query('SELECT * FROM public.plans WHERE code = $1', [code]);
    return res.rows[0] ? mapPlan(res.rows[0]) : null;
  }

  async updatePlan(input: {
    code: PlanCode;
    pricePaise: number;
    durationSeconds: number | null;
    isActive: boolean;
  }): Promise<Plan | null> {
    const res = await this.pool.query(
      `UPDATE public.plans
       SET price_paise = $1, duration_seconds = $2, is_active = $3, updated_at = timezone('utc', now())
       WHERE code = $4
       RETURNING *`,
      [input.pricePaise, input.durationSeconds, input.isActive, input.code]
    );
    return res.rows[0] ? mapPlan(res.rows[0]) : null;
  }

  async createPaymentOrder(input: {
    userId: string;
    plan: Plan;
    razorpayOrderId: string;
    isTestMode: boolean;
  }): Promise<Payment> {
    const res = await this.pool.query(
      `INSERT INTO public.payments (user_id, plan_id, plan_code, razorpay_order_id, amount_paise, currency, status, is_test_mode)
       VALUES ($1, $2, $3, $4, $5, 'INR', 'created', $6)
       RETURNING *`,
      [
        input.userId,
        input.plan.id,
        input.plan.code,
        input.razorpayOrderId,
        input.plan.pricePaise,
        input.isTestMode,
      ]
    );
    return mapPayment(res.rows[0]);
  }

  async getPaymentByOrderId(orderId: string): Promise<Payment | null> {
    const res = await this.pool.query(
      'SELECT * FROM public.payments WHERE razorpay_order_id = $1',
      [orderId]
    );
    return res.rows[0] ? mapPayment(res.rows[0]) : null;
  }

  async listUserPayments(userId: string): Promise<Payment[]> {
    const res = await this.pool.query(
      'SELECT * FROM public.payments WHERE user_id = $1 ORDER BY created_at DESC',
      [userId]
    );
    return res.rows.map(mapPayment);
  }

  async fulfillPaymentAtomic(
    input: FulfillPaymentInput
  ): Promise<{ payment: Payment; entitlement: Entitlement; alreadyFulfilled: boolean }> {
    return this.withTx(async (client) => {
      const payRes = await client.query(
        'SELECT * FROM public.payments WHERE razorpay_order_id = $1 FOR UPDATE',
        [input.razorpayOrderId]
      );
      if (!payRes.rows[0]) {
        throw new Error('Payment order not found');
      }
      const payment = mapPayment(payRes.rows[0]);
      if (payment.amountPaise !== input.amountPaise || input.currency !== 'INR') {
        throw new Error('Payment amount or currency mismatch');
      }
      if (payment.fulfilledAt && payment.status === 'captured') {
        const existingEnt = await client.query(
          'SELECT * FROM public.entitlements WHERE payment_id = $1',
          [payment.id]
        );
        if (!existingEnt.rows[0]) {
          throw new Error('Inconsistent fulfillment state');
        }
        return {
          payment,
          entitlement: mapEntitlement(existingEnt.rows[0]),
          alreadyFulfilled: true,
        };
      }

      const planRes = await client.query('SELECT * FROM public.plans WHERE id = $1', [
        payment.planId,
      ]);
      const plan = mapPlan(planRes.rows[0]);

      const updatedPay = await client.query(
        `UPDATE public.payments
         SET status = 'captured',
             razorpay_payment_id = $1,
             is_test_mode = $2,
             fulfilled_at = timezone('utc', now()),
             updated_at = timezone('utc', now())
         WHERE id = $3
         RETURNING *`,
        [input.razorpayPaymentId, input.isTestMode, payment.id]
      );

      const kind = plan.code === 'MONTHLY' ? 'monthly_pass' : 'time_bank';
      const expiresAt =
        plan.validityDays !== null
          ? new Date(Date.now() + plan.validityDays * 24 * 3600 * 1000).toISOString()
          : null;

      const entRes = await client.query(
        `INSERT INTO public.entitlements
          (user_id, payment_id, plan_code, kind, total_seconds, remaining_seconds, expires_at, status)
         VALUES ($1, $2, $3, $4, $5, $5, $6, 'active')
         ON CONFLICT (payment_id) DO NOTHING
         RETURNING *`,
        [payment.userId, payment.id, plan.code, kind, plan.durationSeconds, expiresAt]
      );

      const finalEnt =
        entRes.rows[0] ??
        (await client.query('SELECT * FROM public.entitlements WHERE payment_id = $1', [payment.id]))
          .rows[0];

      return {
        payment: mapPayment(updatedPay.rows[0]),
        entitlement: mapEntitlement(finalEnt),
        alreadyFulfilled: !entRes.rows[0],
      };
    });
  }

  async markPaymentFailed(orderId: string, reason: string): Promise<Payment | null> {
    const res = await this.pool.query(
      `UPDATE public.payments
       SET status = 'failed', failure_reason = $1, updated_at = timezone('utc', now())
       WHERE razorpay_order_id = $2 AND status IN ('created', 'authorized')
       RETURNING *`,
      [reason, orderId]
    );
    return res.rows[0] ? mapPayment(res.rows[0]) : null;
  }

  async markPaymentRefunded(orderId: string): Promise<Payment | null> {
    return this.withTx(async (client) => {
      const res = await client.query(
        `UPDATE public.payments
         SET status = 'refunded', updated_at = timezone('utc', now())
         WHERE razorpay_order_id = $1
         RETURNING *`,
        [orderId]
      );
      if (!res.rows[0]) return null;
      const p = mapPayment(res.rows[0]);
      await client.query(
        `UPDATE public.entitlements SET status = 'refunded', updated_at = timezone('utc', now()) WHERE payment_id = $1`,
        [p.id]
      );
      return p;
    });
  }

  async listUserEntitlements(userId: string): Promise<Entitlement[]> {
    const res = await this.pool.query(
      'SELECT * FROM public.entitlements WHERE user_id = $1 ORDER BY created_at DESC',
      [userId]
    );
    return res.rows.map(mapEntitlement);
  }

  async getActivePremiumSummary(userId: string, now = new Date()): Promise<PremiumSummary> {
    const list = await this.listUserEntitlements(userId);
    const nowMs = now.getTime();
    let totalRemaining = 0;
    let hasMonthlyPass = false;
    let monthlyExpiresAt: string | null = null;
    let activeEntitlementId: string | null = null;

    for (const ent of list) {
      if (ent.status !== 'active') continue;
      if (ent.expiresAt && new Date(ent.expiresAt).getTime() <= nowMs) {
        await this.pool.query(
          `UPDATE public.entitlements SET status = 'expired', updated_at = timezone('utc', now()) WHERE id = $1`,
          [ent.id]
        );
        continue;
      }
      if (ent.kind === 'monthly_pass') {
        hasMonthlyPass = true;
        monthlyExpiresAt = ent.expiresAt;
        activeEntitlementId = ent.id;
      } else if ((ent.remainingSeconds ?? 0) > 0) {
        totalRemaining += ent.remainingSeconds ?? 0;
        if (!activeEntitlementId) activeEntitlementId = ent.id;
      }
    }

    return {
      hasPremiumAccess: hasMonthlyPass || totalRemaining > 0,
      remainingSeconds: totalRemaining > 0 ? totalRemaining : hasMonthlyPass ? null : 0,
      hasMonthlyPass,
      monthlyExpiresAt,
      activeEntitlementId,
    };
  }

  async acquireEntitlementLockForSession(
    userId: string,
    sessionId: string,
    now = new Date()
  ): Promise<Entitlement | null> {
    return this.withTx(async (client) => {
      const res = await client.query(
        `SELECT * FROM public.entitlements
         WHERE user_id = $1 AND status = 'active'
           AND (expires_at IS NULL OR expires_at > $2)
           AND (kind = 'monthly_pass' OR remaining_seconds > 0)
         ORDER BY CASE WHEN kind = 'monthly_pass' THEN 0 ELSE 1 END, created_at ASC
         LIMIT 1
         FOR UPDATE`,
        [userId, now.toISOString()]
      );
      if (!res.rows[0]) return null;
      const upd = await client.query(
        `UPDATE public.entitlements
         SET active_session_lock = $1, updated_at = timezone('utc', now())
         WHERE id = $2
         RETURNING *`,
        [sessionId, res.rows[0].id]
      );
      return mapEntitlement(upd.rows[0]);
    });
  }

  async debitActiveSessionTime(
    sessionId: string,
    now = new Date()
  ): Promise<{
    debitedUsers: Array<{ userId: string; remainingSeconds: number | null; expired: boolean }>;
    shouldEndSession: boolean;
  }> {
    return this.withTx(async (client) => {
      const sessRes = await client.query(
        'SELECT * FROM public.chat_sessions WHERE id = $1 FOR UPDATE',
        [sessionId]
      );
      if (!sessRes.rows[0]) {
        return { debitedUsers: [], shouldEndSession: true };
      }
      const sess = mapSession(sessRes.rows[0]);
      if (sess.status !== 'active' || sess.mode !== 'premium') {
        return { debitedUsers: [], shouldEndSession: false };
      }

      const memRes = await client.query(
        `SELECT * FROM public.session_members WHERE session_id = $1 AND state = 'active'`,
        [sessionId]
      );
      const members = memRes.rows.map(mapMember);
      if (members.length < 2 || members.some((m) => !m.joinedMediaAt)) {
        return { debitedUsers: [], shouldEndSession: false };
      }

      const lastBilledMs = sess.lastBilledAt
        ? new Date(sess.lastBilledAt).getTime()
        : sess.startedAt
          ? new Date(sess.startedAt).getTime()
          : now.getTime();
      const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - lastBilledMs) / 1000));
      if (elapsedSeconds <= 0) {
        return { debitedUsers: [], shouldEndSession: false };
      }

      const debitedUsers: Array<{ userId: string; remainingSeconds: number | null; expired: boolean }> = [];
      let shouldEndSession = false;

      for (const member of members) {
        if (!member.isPremiumBilled || !member.entitlementId) continue;
        const entRes = await client.query(
          'SELECT * FROM public.entitlements WHERE id = $1 FOR UPDATE',
          [member.entitlementId]
        );
        if (!entRes.rows[0]) {
          shouldEndSession = true;
          debitedUsers.push({ userId: member.userId, remainingSeconds: 0, expired: true });
          continue;
        }
        const ent = mapEntitlement(entRes.rows[0]);
        if (ent.expiresAt && new Date(ent.expiresAt).getTime() <= now.getTime()) {
          await client.query(
            `UPDATE public.entitlements SET status = 'expired', active_session_lock = NULL, updated_at = timezone('utc', now()) WHERE id = $1`,
            [ent.id]
          );
          shouldEndSession = true;
          debitedUsers.push({ userId: member.userId, remainingSeconds: 0, expired: true });
          continue;
        }
        if (ent.kind === 'monthly_pass') {
          debitedUsers.push({ userId: member.userId, remainingSeconds: null, expired: false });
          continue;
        }

        const nextRemaining = Math.max(0, (ent.remainingSeconds ?? 0) - elapsedSeconds);
        const exhausted = nextRemaining === 0;
        await client.query(
          `UPDATE public.entitlements
           SET remaining_seconds = $1,
               status = CASE WHEN $2 THEN 'exhausted' ELSE 'active' END,
               active_session_lock = CASE WHEN $2 THEN NULL ELSE active_session_lock END,
               updated_at = timezone('utc', now())
           WHERE id = $3`,
          [nextRemaining, exhausted, ent.id]
        );
        if (exhausted) shouldEndSession = true;
        debitedUsers.push({
          userId: member.userId,
          remainingSeconds: nextRemaining,
          expired: exhausted,
        });
      }

      await client.query(
        'UPDATE public.chat_sessions SET last_billed_at = $1 WHERE id = $2',
        [now.toISOString(), sessionId]
      );

      return { debitedUsers, shouldEndSession };
    });
  }

  async enqueueMatch(input: EnqueueInput): Promise<MatchQueueEntry> {
    return this.withTx(async (client) => {
      // Check active session guard
      const activeSess = await client.query(
        `SELECT 1 FROM public.session_members WHERE user_id = $1 AND state = 'active'`,
        [input.userId]
      );
      if (activeSess.rows.length > 0) {
        throw new Error('User already has an active video session');
      }

      // Cancel any previous stale/waiting queue entries for this user
      await client.query(
        `UPDATE public.match_queue
         SET status = 'cancelled'
         WHERE user_id = $1 AND status IN ('waiting', 'reserved')`,
        [input.userId]
      );

      const res = await client.query(
        `INSERT INTO public.match_queue
          (user_id, socket_id, mode, preferred_language, preferred_country, preferred_interests,
           gender_preference, user_gender, user_country, user_language, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'waiting')
         RETURNING *`,
        [
          input.userId,
          input.socketId,
          input.mode,
          input.mode === 'premium' ? input.preferredLanguage : null,
          input.mode === 'premium' ? input.preferredCountry : null,
          input.mode === 'premium' ? input.preferredInterests : [],
          input.mode === 'premium' ? input.genderPreference : 'any',
          input.userGender,
          input.userCountry,
          input.userLanguage,
        ]
      );
      return mapQueue(res.rows[0]);
    });
  }

  async cancelMatchQueue(userId: string): Promise<number> {
    const res = await this.pool.query(
      `UPDATE public.match_queue SET status = 'cancelled'
       WHERE user_id = $1 AND status IN ('waiting', 'reserved')`,
      [userId]
    );
    return res.rowCount ?? 0;
  }

  async heartbeatQueue(userId: string, socketId: string): Promise<void> {
    await this.pool.query(
      `UPDATE public.match_queue SET heartbeat_at = timezone('utc', now()), socket_id = $1
       WHERE user_id = $2 AND status = 'waiting'`,
      [socketId, userId]
    );
  }

  async cleanupStaleQueue(maxAgeMs: number): Promise<number> {
    const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
    const res = await this.pool.query(
      `UPDATE public.match_queue SET status = 'expired'
       WHERE status = 'waiting' AND heartbeat_at < $1`,
      [cutoff]
    );
    return res.rowCount ?? 0;
  }

  async tryFindAndReserveMatchAtomic(userId: string): Promise<MatchReservationResult | null> {
    return this.withTx(async (client) => {
      // Lock requester queue row
      const reqRes = await client.query(
        `SELECT * FROM public.match_queue
         WHERE user_id = $1 AND status = 'waiting'
         FOR UPDATE SKIP LOCKED`,
        [userId]
      );
      if (!reqRes.rows[0]) return null;
      const requester = mapQueue(reqRes.rows[0]);

      // Ensure requester is not already in an active session
      const reqActive = await client.query(
        `SELECT 1 FROM public.session_members WHERE user_id = $1 AND state = 'active'`,
        [userId]
      );
      if (reqActive.rows.length > 0) return null;

      // Fetch candidate waiting entries excluding self, blocked, banned/suspended, or active session users
      const candRes = await client.query(
        `SELECT mq.* FROM public.match_queue mq
         JOIN public.profiles p ON p.id = mq.user_id
         WHERE mq.status = 'waiting'
           AND mq.mode = $1
           AND mq.user_id <> $2
           AND p.account_status = 'active'
           AND p.verification_status = 'verified'
           AND p.accepted_guidelines_at IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM public.session_members sm
             WHERE sm.user_id = mq.user_id AND sm.state = 'active'
           )
           AND NOT EXISTS (
             SELECT 1 FROM public.blocks b
             WHERE (b.blocker_id = $2 AND b.blocked_id = mq.user_id)
                OR (b.blocker_id = mq.user_id AND b.blocked_id = $2)
           )
         ORDER BY mq.created_at ASC
         LIMIT 50
         FOR UPDATE OF mq SKIP LOCKED`,
        [requester.mode, requester.userId]
      );

      let bestCandidate: MatchQueueEntry | null = null;
      let bestScore = -1;

      for (const row of candRes.rows) {
        const cand = mapQueue(row);
        const score = scoreMatchCompatibility(requester, cand);
        if (score !== null && score > bestScore) {
          bestScore = score;
          bestCandidate = cand;
        }
      }

      if (!bestCandidate) return null;

      // Atomically reserve both queue entries
      await client.query(
        `UPDATE public.match_queue SET status = 'reserved' WHERE id = ANY($1::uuid[])`,
        [[requester.id, bestCandidate.id]]
      );

      const roomName = `vc_${crypto.randomUUID().replace(/-/g, '')}`;
      const sessRes = await client.query(
        `INSERT INTO public.chat_sessions (room_name, mode, status)
         VALUES ($1, $2, 'pending')
         RETURNING *`,
        [roomName, requester.mode]
      );
      const session = mapSession(sessRes.rows[0]);

      let reqEntId: string | null = null;
      let candEntId: string | null = null;
      if (requester.mode === 'premium') {
        const e1 = await client.query(
          `SELECT id FROM public.entitlements
           WHERE user_id = $1 AND status = 'active' AND (expires_at IS NULL OR expires_at > timezone('utc', now()))
             AND (kind = 'monthly_pass' OR remaining_seconds > 0)
           ORDER BY CASE WHEN kind = 'monthly_pass' THEN 0 ELSE 1 END, created_at ASC
           LIMIT 1 FOR UPDATE`,
          [requester.userId]
        );
        const e2 = await client.query(
          `SELECT id FROM public.entitlements
           WHERE user_id = $1 AND status = 'active' AND (expires_at IS NULL OR expires_at > timezone('utc', now()))
             AND (kind = 'monthly_pass' OR remaining_seconds > 0)
           ORDER BY CASE WHEN kind = 'monthly_pass' THEN 0 ELSE 1 END, created_at ASC
           LIMIT 1 FOR UPDATE`,
          [bestCandidate.userId]
        );
        if (!e1.rows[0] || !e2.rows[0]) {
          throw new Error('Premium entitlement unavailable during atomic reservation');
        }
        reqEntId = String(e1.rows[0].id);
        candEntId = String(e2.rows[0].id);
        await client.query(
          `UPDATE public.entitlements SET active_session_lock = $1, updated_at = timezone('utc', now())
           WHERE id = ANY($2::uuid[])`,
          [session.id, [reqEntId, candEntId]]
        );
      }

      const m1Res = await client.query(
        `INSERT INTO public.session_members (session_id, user_id, entitlement_id, is_premium_billed, state)
         VALUES ($1, $2, $3, $4, 'active') RETURNING *`,
        [session.id, requester.userId, reqEntId, requester.mode === 'premium']
      );
      const m2Res = await client.query(
        `INSERT INTO public.session_members (session_id, user_id, entitlement_id, is_premium_billed, state)
         VALUES ($1, $2, $3, $4, 'active') RETURNING *`,
        [session.id, bestCandidate.userId, candEntId, requester.mode === 'premium']
      );

      return {
        session,
        members: [mapMember(m1Res.rows[0]), mapMember(m2Res.rows[0])],
        queueEntries: [
          { ...requester, status: 'reserved' },
          { ...bestCandidate, status: 'reserved' },
        ],
      };
    });
  }

  async getActiveSessionForUser(
    userId: string
  ): Promise<{ session: ChatSession; members: SessionMember[] } | null> {
    const res = await this.pool.query(
      `SELECT cs.* FROM public.chat_sessions cs
       JOIN public.session_members sm ON sm.session_id = cs.id
       WHERE sm.user_id = $1 AND sm.state = 'active' AND cs.status IN ('pending', 'active')
       LIMIT 1`,
      [userId]
    );
    if (!res.rows[0]) return null;
    const session = mapSession(res.rows[0]);
    const memRes = await this.pool.query(
      'SELECT * FROM public.session_members WHERE session_id = $1',
      [session.id]
    );
    return { session, members: memRes.rows.map(mapMember) };
  }

  async getSessionById(
    sessionId: string
  ): Promise<{ session: ChatSession; members: SessionMember[] } | null> {
    const res = await this.pool.query('SELECT * FROM public.chat_sessions WHERE id = $1', [
      sessionId,
    ]);
    if (!res.rows[0]) return null;
    const memRes = await this.pool.query(
      'SELECT * FROM public.session_members WHERE session_id = $1',
      [sessionId]
    );
    return { session: mapSession(res.rows[0]), members: memRes.rows.map(mapMember) };
  }

  async markSessionMediaJoined(
    sessionId: string,
    userId: string,
    now = new Date()
  ): Promise<ChatSession | null> {
    return this.withTx(async (client) => {
      await client.query(
        `UPDATE public.session_members
         SET joined_media_at = COALESCE(joined_media_at, $1)
         WHERE session_id = $2 AND user_id = $3 AND state = 'active'`,
        [now.toISOString(), sessionId, userId]
      );

      const memRes = await client.query(
        `SELECT * FROM public.session_members WHERE session_id = $1 AND state = 'active'`,
        [sessionId]
      );
      const members = memRes.rows.map(mapMember);
      const bothJoined = members.length === 2 && members.every((m) => m.joinedMediaAt !== null);

      const sessRes = await client.query(
        `UPDATE public.chat_sessions
         SET status = CASE WHEN $1 THEN 'active' ELSE status END,
             started_at = CASE WHEN $1 AND started_at IS NULL THEN $2 ELSE started_at END,
             last_billed_at = CASE WHEN $1 AND last_billed_at IS NULL THEN $2 ELSE last_billed_at END
         WHERE id = $3
         RETURNING *`,
        [bothJoined, now.toISOString(), sessionId]
      );
      return sessRes.rows[0] ? mapSession(sessRes.rows[0]) : null;
    });
  }

  async endSessionAtomic(
    sessionId: string,
    reason: string,
    status: 'ended' | 'terminated_by_mod' = 'ended',
    terminatedBy: string | null = null
  ): Promise<{ session: ChatSession; members: SessionMember[] } | null> {
    // Debit any final elapsed premium seconds before closing
    await this.debitActiveSessionTime(sessionId);

    return this.withTx(async (client) => {
      const sessRes = await client.query(
        `UPDATE public.chat_sessions
         SET status = $1,
             ended_at = COALESCE(ended_at, timezone('utc', now())),
             end_reason = COALESCE(end_reason, $2),
             terminated_by = COALESCE(terminated_by, $3)
         WHERE id = $4
         RETURNING *`,
        [status, reason, terminatedBy, sessionId]
      );
      if (!sessRes.rows[0]) return null;

      const memRes = await client.query(
        `UPDATE public.session_members
         SET state = CASE WHEN $1 = 'terminated_by_mod' THEN 'kicked' ELSE 'left' END,
             left_at = COALESCE(left_at, timezone('utc', now()))
         WHERE session_id = $2 AND state = 'active'
         RETURNING *`,
        [status, sessionId]
      );

      await client.query(
        `UPDATE public.entitlements
         SET active_session_lock = NULL, updated_at = timezone('utc', now())
         WHERE active_session_lock = $1`,
        [sessionId]
      );

      const allMembers = await client.query(
        'SELECT * FROM public.session_members WHERE session_id = $1',
        [sessionId]
      );

      return {
        session: mapSession(sessRes.rows[0]),
        members: (allMembers.rows.length ? allMembers.rows : memRes.rows).map(mapMember),
      };
    });
  }

  async createBlock(blockerId: string, blockedId: string, reason?: string): Promise<Block> {
    const res = await this.pool.query(
      `INSERT INTO public.blocks (blocker_id, blocked_id, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET reason = COALESCE(EXCLUDED.reason, public.blocks.reason)
       RETURNING *`,
      [blockerId, blockedId, reason ?? null]
    );
    const r = res.rows[0];
    return {
      id: String(r.id),
      blockerId: String(r.blocker_id),
      blockedId: String(r.blocked_id),
      reason: r.reason ? String(r.reason) : null,
      createdAt: iso(r.created_at),
    };
  }

  async isBlockedPair(userA: string, userB: string): Promise<boolean> {
    const res = await this.pool.query(
      `SELECT 1 FROM public.blocks
       WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)
       LIMIT 1`,
      [userA, userB]
    );
    return res.rows.length > 0;
  }

  async listUserBlocks(userId: string): Promise<Block[]> {
    const res = await this.pool.query(
      'SELECT * FROM public.blocks WHERE blocker_id = $1 ORDER BY created_at DESC',
      [userId]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      blockerId: String(r.blocker_id),
      blockedId: String(r.blocked_id),
      reason: r.reason ? String(r.reason) : null,
      createdAt: iso(r.created_at),
    }));
  }

  async createReport(input: {
    sessionId?: string | null;
    reporterId?: string | null;
    reportedUserId: string;
    source: 'user' | 'automated_triage';
    category: ReportCategory;
    details: string;
  }): Promise<Report> {
    const res = await this.pool.query(
      `INSERT INTO public.reports (session_id, reporter_id, reported_user_id, source, category, details)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        input.sessionId ?? null,
        input.reporterId ?? null,
        input.reportedUserId,
        input.source,
        input.category,
        input.details,
      ]
    );
    const r = res.rows[0];
    return {
      id: String(r.id),
      sessionId: r.session_id ? String(r.session_id) : null,
      reporterId: r.reporter_id ? String(r.reporter_id) : null,
      reportedUserId: String(r.reported_user_id),
      source: r.source,
      category: r.category,
      details: String(r.details),
      status: r.status,
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
      reviewedAt: isoNullable(r.reviewed_at),
      resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
      createdAt: iso(r.created_at),
    };
  }

  async listReports(statusFilter?: string): Promise<Report[]> {
    const res = await this.pool.query(
      statusFilter
        ? 'SELECT * FROM public.reports WHERE status = $1 ORDER BY created_at DESC LIMIT 100'
        : 'SELECT * FROM public.reports ORDER BY created_at DESC LIMIT 100',
      statusFilter ? [statusFilter] : []
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      sessionId: r.session_id ? String(r.session_id) : null,
      reporterId: r.reporter_id ? String(r.reporter_id) : null,
      reportedUserId: String(r.reported_user_id),
      source: r.source,
      category: r.category,
      details: String(r.details),
      status: r.status,
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
      reviewedAt: isoNullable(r.reviewed_at),
      resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
      createdAt: iso(r.created_at),
    }));
  }

  async createAppeal(userId: string, reason: string): Promise<Appeal> {
    const res = await this.pool.query(
      `INSERT INTO public.appeals (user_id, reason) VALUES ($1, $2) RETURNING *`,
      [userId, reason]
    );
    const r = res.rows[0];
    return {
      id: String(r.id),
      userId: String(r.user_id),
      reason: String(r.reason),
      status: r.status,
      reviewedBy: null,
      reviewedAt: null,
      decisionNote: null,
      createdAt: iso(r.created_at),
    };
  }

  async listAppeals(userId?: string): Promise<Appeal[]> {
    const res = await this.pool.query(
      userId
        ? 'SELECT * FROM public.appeals WHERE user_id = $1 ORDER BY created_at DESC'
        : 'SELECT * FROM public.appeals ORDER BY created_at DESC LIMIT 100',
      userId ? [userId] : []
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      reason: String(r.reason),
      status: r.status,
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
      reviewedAt: isoNullable(r.reviewed_at),
      decisionNote: r.decision_note ? String(r.decision_note) : null,
      createdAt: iso(r.created_at),
    }));
  }

  async recordWebhookEvent(input: {
    provider: 'razorpay' | 'livekit' | 'age_verification' | 'moderation';
    eventId: string;
    eventType: string;
    payloadHash: string;
  }): Promise<{ alreadyProcessed: boolean }> {
    const res = await this.pool.query(
      `INSERT INTO public.webhook_events (provider, event_id, event_type, payload_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (provider, event_id) DO NOTHING
       RETURNING id`,
      [input.provider, input.eventId, input.eventType, input.payloadHash]
    );
    return { alreadyProcessed: res.rows.length === 0 };
  }

  async writeAuditLog(input: {
    actorId?: string | null;
    actorRole: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
    ipHash?: string | null;
  }): Promise<AuditLog> {
    const res = await this.pool.query(
      `INSERT INTO public.audit_logs (actor_id, actor_role, action, target_type, target_id, metadata, ip_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        input.actorId ?? null,
        input.actorRole,
        input.action,
        input.targetType,
        input.targetId ?? null,
        JSON.stringify(input.metadata ?? {}),
        input.ipHash ?? null,
      ]
    );
    const r = res.rows[0];
    return {
      id: String(r.id),
      actorId: r.actor_id ? String(r.actor_id) : null,
      actorRole: String(r.actor_role),
      action: String(r.action),
      targetType: String(r.target_type),
      targetId: r.target_id ? String(r.target_id) : null,
      metadata: (r.metadata ?? {}) as Record<string, unknown>,
      ipHash: r.ip_hash ? String(r.ip_hash) : null,
      createdAt: iso(r.created_at),
    };
  }

  async getAdminMetrics(): Promise<AdminMetrics> {
    const res = await this.pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM public.profiles) AS registered_users,
        (SELECT COUNT(*)::int FROM public.profiles WHERE verification_status = 'verified') AS verified_adult_users,
        (SELECT COUNT(*)::int FROM public.match_queue WHERE status = 'waiting') AS waiting_users,
        (SELECT COUNT(*)::int FROM public.chat_sessions WHERE status IN ('pending', 'active')) AS active_sessions,
        (SELECT COUNT(*)::int FROM public.payments WHERE status = 'captured') AS successful_payments,
        (SELECT COALESCE(SUM(amount_paise), 0)::bigint FROM public.payments WHERE status = 'captured') AS total_revenue_paise,
        (SELECT COUNT(*)::int FROM public.reports WHERE status IN ('open', 'under_review')) AS open_reports,
        (SELECT COUNT(*)::int FROM public.profiles WHERE account_status = 'suspended') AS suspended_accounts,
        (SELECT COUNT(*)::int FROM public.profiles WHERE account_status = 'banned') AS banned_accounts,
        (SELECT COUNT(*)::int FROM public.appeals WHERE status = 'open') AS open_appeals
    `);
    const r = res.rows[0];
    return {
      registeredUsers: Number(r.registered_users),
      verifiedAdultUsers: Number(r.verified_adult_users),
      waitingUsers: Number(r.waiting_users),
      activeSessions: Number(r.active_sessions),
      successfulPayments: Number(r.successful_payments),
      totalRevenuePaise: Number(r.total_revenue_paise),
      openReports: Number(r.open_reports),
      suspendedAccounts: Number(r.suspended_accounts),
      bannedAccounts: Number(r.banned_accounts),
      openAppeals: Number(r.open_appeals),
    };
  }

  async executeAdminModeration(input: {
    adminId: string;
    action: ModerationAction;
    targetUserId?: string;
    sessionId?: string;
    reportId?: string;
    suspensionHours?: number;
    reason: string;
  }): Promise<{ ok: boolean; details: string }> {
    if (input.action === 'terminate_session' && input.sessionId) {
      await this.endSessionAtomic(
        input.sessionId,
        input.reason,
        'terminated_by_mod',
        input.adminId
      );
    }

    if (input.action === 'suspend_user' && input.targetUserId) {
      const hours = input.suspensionHours ?? 24;
      const until = new Date(Date.now() + hours * 3600 * 1000).toISOString();
      await this.pool.query(
        `UPDATE public.profiles
         SET account_status = 'suspended', suspended_until = $1, ban_reason = $2, updated_at = timezone('utc', now())
         WHERE id = $3`,
        [until, input.reason, input.targetUserId]
      );
      await this.cancelMatchQueue(input.targetUserId);
      const active = await this.getActiveSessionForUser(input.targetUserId);
      if (active) {
        await this.endSessionAtomic(active.session.id, input.reason, 'terminated_by_mod', input.adminId);
      }
    }

    if (input.action === 'ban_user' && input.targetUserId) {
      await this.pool.query(
        `UPDATE public.profiles
         SET account_status = 'banned', suspended_until = NULL, ban_reason = $1, updated_at = timezone('utc', now())
         WHERE id = $2`,
        [input.reason, input.targetUserId]
      );
      await this.cancelMatchQueue(input.targetUserId);
      const active = await this.getActiveSessionForUser(input.targetUserId);
      if (active) {
        await this.endSessionAtomic(active.session.id, input.reason, 'terminated_by_mod', input.adminId);
      }
    }

    if (input.action === 'unban_user' && input.targetUserId) {
      await this.pool.query(
        `UPDATE public.profiles
         SET account_status = 'active', suspended_until = NULL, ban_reason = NULL, updated_at = timezone('utc', now())
         WHERE id = $1`,
        [input.targetUserId]
      );
    }

    if (input.reportId) {
      const nextStatus =
        input.action === 'dismiss_report' ? 'resolved_no_action' : 'resolved_action_taken';
      await this.pool.query(
        `UPDATE public.reports
         SET status = $1, reviewed_by = $2, reviewed_at = timezone('utc', now()), resolution_note = $3
         WHERE id = $4`,
        [nextStatus, input.adminId, input.reason, input.reportId]
      );
    }

    if ((input.action === 'approve_appeal' || input.action === 'reject_appeal') && input.targetUserId) {
      const appealStatus = input.action === 'approve_appeal' ? 'approved' : 'rejected';
      await this.pool.query(
        `UPDATE public.appeals
         SET status = $1, reviewed_by = $2, reviewed_at = timezone('utc', now()), decision_note = $3
         WHERE user_id = $4 AND status = 'open'`,
        [appealStatus, input.adminId, input.reason, input.targetUserId]
      );
      if (input.action === 'approve_appeal') {
        await this.pool.query(
          `UPDATE public.profiles
           SET account_status = 'active', suspended_until = NULL, ban_reason = NULL, updated_at = timezone('utc', now())
           WHERE id = $1`,
          [input.targetUserId]
        );
      }
    }

    await this.writeAuditLog({
      actorId: input.adminId,
      actorRole: 'admin',
      action: `moderation.${input.action}`,
      targetType: input.sessionId ? 'session' : input.targetUserId ? 'user' : 'report',
      targetId: input.sessionId ?? input.targetUserId ?? input.reportId ?? null,
      metadata: { reason: input.reason, reportId: input.reportId },
    });

    return { ok: true, details: `Executed ${input.action}` };
  }
}

