import crypto from 'node:crypto';
import type {
  GenderOption,
  ModerationAction,
  PlanCode,
  ReportCategory,
  UserRole,
} from '@vibeconnect/shared';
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

function nowIso(d = new Date()): string {
  return d.toISOString();
}

function seedDefaultPlans(): Plan[] {
  const ts = nowIso();
  return [
    {
      id: crypto.randomUUID(),
      code: 'FREE',
      name: 'Free Random',
      description: 'Standard random matching with community safety protections.',
      pricePaise: 0,
      currency: 'INR',
      durationSeconds: null,
      validityDays: null,
      isRecurring: false,
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: crypto.randomUUID(),
      code: 'STARTER',
      name: 'Starter Pass',
      description: '30 minutes of active premium-filtered conversation time.',
      pricePaise: 900,
      currency: 'INR',
      durationSeconds: 1800,
      validityDays: null,
      isRecurring: false,
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: crypto.randomUUID(),
      code: 'STANDARD',
      name: 'Standard Pass',
      description: '60 minutes of active premium-filtered conversation time.',
      pricePaise: 1900,
      currency: 'INR',
      durationSeconds: 3600,
      validityDays: null,
      isRecurring: false,
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: crypto.randomUUID(),
      code: 'EXTENDED',
      name: 'Extended Pass',
      description: '180 minutes of active premium-filtered conversation time.',
      pricePaise: 4900,
      currency: 'INR',
      durationSeconds: 10800,
      validityDays: null,
      isRecurring: false,
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: crypto.randomUUID(),
      code: 'MONTHLY',
      name: 'Monthly Pass',
      description: 'Unlimited premium matching filters for 30 calendar days (no auto-renewal).',
      pricePaise: 49900,
      currency: 'INR',
      durationSeconds: null,
      validityDays: 30,
      isRecurring: false,
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    },
  ];
}

/**
 * Transactional in-memory repository strictly for automated unit/integration tests.
 * Mirrors PostgreSQL unique constraints, atomic match reservation, and idempotency.
 */
export class InMemoryRepository implements AppRepository {
  public profiles = new Map<string, Profile>();
  public ageVerifications = new Map<string, AgeVerification>();
  public plans = new Map<PlanCode, Plan>();
  public payments = new Map<string, Payment>();
  public entitlements = new Map<string, Entitlement>();
  public queue: MatchQueueEntry[] = [];
  public sessions = new Map<string, ChatSession>();
  public sessionMembers: SessionMember[] = [];
  public blocks: Block[] = [];
  public reports: Report[] = [];
  public appeals: Appeal[] = [];
  public webhookEvents = new Set<string>();
  public auditLogs: AuditLog[] = [];

  private txChain: Promise<unknown> = Promise.resolve();

  constructor() {
    for (const plan of seedDefaultPlans()) {
      this.plans.set(plan.code, plan);
    }
  }

  private runSerialized<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.txChain.then(() => fn());
    this.txChain = next.catch(() => undefined);
    return next;
  }

  async getProfile(userId: string): Promise<Profile | null> {
    return this.profiles.get(userId) ?? null;
  }

  async upsertProfile(input: {
    id: string;
    email: string;
    displayName?: string;
    role?: UserRole;
    isDevApprovedTester?: boolean;
  }): Promise<Profile> {
    const existing = this.profiles.get(input.id);
    const ts = nowIso();
    if (existing) {
      const updated = { ...existing, email: input.email, updatedAt: ts };
      this.profiles.set(input.id, updated);
      return updated;
    }
    const created: Profile = {
      id: input.id,
      email: input.email,
      displayName: input.displayName ?? (input.email.split('@')[0] || 'Member'),
      role: input.role ?? 'user',
      accountStatus: 'active',
      suspendedUntil: null,
      banReason: null,
      verificationStatus: 'unverified',
      isDevApprovedTester: input.isDevApprovedTester ?? false,
      acceptedGuidelinesAt: null,
      gender: 'prefer_not_to_say',
      country: 'IN',
      preferredLanguage: 'en',
      interests: [],
      lastSeenAt: null,
      createdAt: ts,
      updatedAt: ts,
    };
    this.profiles.set(input.id, created);
    return created;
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
    const existing = this.profiles.get(userId);
    if (!existing) return null;
    const updated: Profile = {
      ...existing,
      ...patch,
      updatedAt: nowIso(),
    };
    this.profiles.set(userId, updated);
    return updated;
  }

  async createAgeVerification(input: {
    userId: string;
    provider: string;
    providerReferenceId: string;
    assuranceLevel: string;
    status: 'pending' | 'verified' | 'rejected' | 'underage';
    metadata?: Record<string, unknown>;
  }): Promise<AgeVerification> {
    const ts = nowIso();
    const record: AgeVerification = {
      id: crypto.randomUUID(),
      userId: input.userId,
      provider: input.provider,
      providerReferenceId: input.providerReferenceId,
      assuranceLevel: input.assuranceLevel,
      status: input.status,
      verifiedAt: input.status === 'verified' ? ts : null,
      expiresAt: null,
      metadata: input.metadata ?? {},
      createdAt: ts,
      updatedAt: ts,
    };
    this.ageVerifications.set(record.providerReferenceId, record);
    const p = this.profiles.get(input.userId);
    if (p) {
      this.profiles.set(input.userId, { ...p, verificationStatus: input.status, updatedAt: ts });
    }
    return record;
  }

  async completeAgeVerification(input: {
    userId: string;
    providerReferenceId: string;
    outcome: 'verified' | 'rejected' | 'underage';
    assuranceLevel: string;
  }): Promise<AgeVerification | null> {
    const existing = this.ageVerifications.get(input.providerReferenceId);
    if (!existing || existing.userId !== input.userId) return null;
    const ts = nowIso();
    const updated: AgeVerification = {
      ...existing,
      status: input.outcome,
      assuranceLevel: input.assuranceLevel,
      verifiedAt: input.outcome === 'verified' ? ts : null,
      updatedAt: ts,
    };
    this.ageVerifications.set(input.providerReferenceId, updated);
    const p = this.profiles.get(input.userId);
    if (p) {
      this.profiles.set(input.userId, { ...p, verificationStatus: input.outcome, updatedAt: ts });
    }
    return updated;
  }

  async getPlans(includeInactive = false): Promise<Plan[]> {
    return Array.from(this.plans.values())
      .filter((p) => includeInactive || p.isActive)
      .sort((a, b) => a.pricePaise - b.pricePaise);
  }

  async getPlanByCode(code: PlanCode): Promise<Plan | null> {
    return this.plans.get(code) ?? null;
  }

  async updatePlan(input: {
    code: PlanCode;
    pricePaise: number;
    durationSeconds: number | null;
    isActive: boolean;
  }): Promise<Plan | null> {
    const plan = this.plans.get(input.code);
    if (!plan) return null;
    const updated: Plan = {
      ...plan,
      pricePaise: input.pricePaise,
      durationSeconds: input.durationSeconds,
      isActive: input.isActive,
      updatedAt: nowIso(),
    };
    this.plans.set(input.code, updated);
    return updated;
  }

  async createPaymentOrder(input: {
    userId: string;
    plan: Plan;
    razorpayOrderId: string;
    isTestMode: boolean;
  }): Promise<Payment> {
    const ts = nowIso();
    const payment: Payment = {
      id: crypto.randomUUID(),
      userId: input.userId,
      planId: input.plan.id,
      planCode: input.plan.code,
      razorpayOrderId: input.razorpayOrderId,
      razorpayPaymentId: null,
      amountPaise: input.plan.pricePaise,
      currency: 'INR',
      status: 'created',
      isTestMode: input.isTestMode,
      fulfilledAt: null,
      failureReason: null,
      createdAt: ts,
      updatedAt: ts,
    };
    this.payments.set(payment.razorpayOrderId, payment);
    return payment;
  }

  async getPaymentByOrderId(orderId: string): Promise<Payment | null> {
    return this.payments.get(orderId) ?? null;
  }

  async listUserPayments(userId: string): Promise<Payment[]> {
    return Array.from(this.payments.values())
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async fulfillPaymentAtomic(
    input: FulfillPaymentInput
  ): Promise<{ payment: Payment; entitlement: Entitlement; alreadyFulfilled: boolean }> {
    return this.runSerialized(() => {
      const payment = this.payments.get(input.razorpayOrderId);
      if (!payment) throw new Error('Payment order not found');
      if (payment.amountPaise !== input.amountPaise || input.currency !== 'INR') {
        throw new Error('Payment amount or currency mismatch');
      }
      if (payment.fulfilledAt && payment.status === 'captured') {
        const existingEnt = Array.from(this.entitlements.values()).find(
          (e) => e.paymentId === payment.id
        );
        if (!existingEnt) throw new Error('Inconsistent fulfillment state');
        return { payment, entitlement: existingEnt, alreadyFulfilled: true };
      }

      const plan = Array.from(this.plans.values()).find((p) => p.id === payment.planId);
      if (!plan) throw new Error('Plan not found');

      const ts = nowIso();
      const updatedPayment: Payment = {
        ...payment,
        status: 'captured',
        razorpayPaymentId: input.razorpayPaymentId,
        isTestMode: input.isTestMode,
        fulfilledAt: ts,
        updatedAt: ts,
      };
      this.payments.set(updatedPayment.razorpayOrderId, updatedPayment);

      const ent: Entitlement = {
        id: crypto.randomUUID(),
        userId: payment.userId,
        paymentId: payment.id,
        planCode: plan.code,
        kind: plan.code === 'MONTHLY' ? 'monthly_pass' : 'time_bank',
        totalSeconds: plan.durationSeconds,
        remainingSeconds: plan.durationSeconds,
        validFrom: ts,
        expiresAt:
          plan.validityDays !== null
            ? new Date(Date.now() + plan.validityDays * 24 * 3600 * 1000).toISOString()
            : null,
        status: 'active',
        activeSessionLock: null,
        createdAt: ts,
        updatedAt: ts,
      };
      this.entitlements.set(ent.id, ent);

      return { payment: updatedPayment, entitlement: ent, alreadyFulfilled: false };
    });
  }

  async markPaymentFailed(orderId: string, reason: string): Promise<Payment | null> {
    const p = this.payments.get(orderId);
    if (!p || (p.status !== 'created' && p.status !== 'authorized')) return null;
    const updated: Payment = { ...p, status: 'failed', failureReason: reason, updatedAt: nowIso() };
    this.payments.set(orderId, updated);
    return updated;
  }

  async markPaymentRefunded(orderId: string): Promise<Payment | null> {
    const p = this.payments.get(orderId);
    if (!p) return null;
    const ts = nowIso();
    const updated: Payment = { ...p, status: 'refunded', updatedAt: ts };
    this.payments.set(orderId, updated);
    for (const [id, ent] of this.entitlements.entries()) {
      if (ent.paymentId === p.id) {
        this.entitlements.set(id, { ...ent, status: 'refunded', updatedAt: ts });
      }
    }
    return updated;
  }

  async listUserEntitlements(userId: string): Promise<Entitlement[]> {
    return Array.from(this.entitlements.values())
      .filter((e) => e.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getActivePremiumSummary(userId: string, now = new Date()): Promise<PremiumSummary> {
    const nowMs = now.getTime();
    let totalRemaining = 0;
    let hasMonthlyPass = false;
    let monthlyExpiresAt: string | null = null;
    let activeEntitlementId: string | null = null;

    for (const ent of await this.listUserEntitlements(userId)) {
      if (ent.status !== 'active') continue;
      if (ent.expiresAt && new Date(ent.expiresAt).getTime() <= nowMs) {
        this.entitlements.set(ent.id, { ...ent, status: 'expired', updatedAt: nowIso(now) });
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
    const nowMs = now.getTime();
    const candidates = Array.from(this.entitlements.values())
      .filter(
        (e) =>
          e.userId === userId &&
          e.status === 'active' &&
          (!e.expiresAt || new Date(e.expiresAt).getTime() > nowMs) &&
          (e.kind === 'monthly_pass' || (e.remainingSeconds ?? 0) > 0)
      )
      .sort((a, b) => (a.kind === 'monthly_pass' ? -1 : b.kind === 'monthly_pass' ? 1 : 0));
    const chosen = candidates[0];
    if (!chosen) return null;
    const locked = { ...chosen, activeSessionLock: sessionId, updatedAt: nowIso(now) };
    this.entitlements.set(chosen.id, locked);
    return locked;
  }

  async debitActiveSessionTime(
    sessionId: string,
    now = new Date()
  ): Promise<{
    debitedUsers: Array<{ userId: string; remainingSeconds: number | null; expired: boolean }>;
    shouldEndSession: boolean;
  }> {
    return this.runSerialized(() => {
      const sess = this.sessions.get(sessionId);
      if (!sess || sess.status !== 'active' || sess.mode !== 'premium') {
        return { debitedUsers: [], shouldEndSession: false };
      }
      const members = this.sessionMembers.filter(
        (m) => m.sessionId === sessionId && m.state === 'active'
      );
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

      for (const m of members) {
        if (!m.isPremiumBilled || !m.entitlementId) continue;
        const ent = this.entitlements.get(m.entitlementId);
        if (!ent) {
          shouldEndSession = true;
          debitedUsers.push({ userId: m.userId, remainingSeconds: 0, expired: true });
          continue;
        }
        if (ent.expiresAt && new Date(ent.expiresAt).getTime() <= now.getTime()) {
          this.entitlements.set(ent.id, {
            ...ent,
            status: 'expired',
            activeSessionLock: null,
            updatedAt: nowIso(now),
          });
          shouldEndSession = true;
          debitedUsers.push({ userId: m.userId, remainingSeconds: 0, expired: true });
          continue;
        }
        if (ent.kind === 'monthly_pass') {
          debitedUsers.push({ userId: m.userId, remainingSeconds: null, expired: false });
          continue;
        }

        const nextRemaining = Math.max(0, (ent.remainingSeconds ?? 0) - elapsedSeconds);
        const exhausted = nextRemaining === 0;
        this.entitlements.set(ent.id, {
          ...ent,
          remainingSeconds: nextRemaining,
          status: exhausted ? 'exhausted' : 'active',
          activeSessionLock: exhausted ? null : ent.activeSessionLock,
          updatedAt: nowIso(now),
        });
        if (exhausted) shouldEndSession = true;
        debitedUsers.push({ userId: m.userId, remainingSeconds: nextRemaining, expired: exhausted });
      }

      this.sessions.set(sessionId, { ...sess, lastBilledAt: nowIso(now) });
      return { debitedUsers, shouldEndSession };
    });
  }

  async enqueueMatch(input: EnqueueInput): Promise<MatchQueueEntry> {
    return this.runSerialized(() => {
      const hasActive = this.sessionMembers.some(
        (m) => m.userId === input.userId && m.state === 'active'
      );
      if (hasActive) {
        throw new Error('User already has an active video session');
      }

      for (const entry of this.queue) {
        if (
          entry.userId === input.userId &&
          (entry.status === 'waiting' || entry.status === 'reserved')
        ) {
          entry.status = 'cancelled';
        }
      }

      const ts = nowIso();
      const created: MatchQueueEntry = {
        id: crypto.randomUUID(),
        userId: input.userId,
        socketId: input.socketId,
        mode: input.mode,
        preferredLanguage: input.mode === 'premium' ? input.preferredLanguage : null,
        preferredCountry: input.mode === 'premium' ? input.preferredCountry : null,
        preferredInterests: input.mode === 'premium' ? input.preferredInterests : [],
        genderPreference: input.mode === 'premium' ? input.genderPreference : 'any',
        userGender: input.userGender,
        userCountry: input.userCountry,
        userLanguage: input.userLanguage,
        status: 'waiting',
        heartbeatAt: ts,
        createdAt: ts,
      };
      this.queue.push(created);
      return created;
    });
  }

  async cancelMatchQueue(userId: string): Promise<number> {
    return this.runSerialized(() => {
      let count = 0;
      for (const entry of this.queue) {
        if (entry.userId === userId && (entry.status === 'waiting' || entry.status === 'reserved')) {
          entry.status = 'cancelled';
          count += 1;
        }
      }
      return count;
    });
  }

  async heartbeatQueue(userId: string, socketId: string): Promise<void> {
    for (const entry of this.queue) {
      if (entry.userId === userId && entry.status === 'waiting') {
        entry.heartbeatAt = nowIso();
        entry.socketId = socketId;
      }
    }
  }

  async cleanupStaleQueue(maxAgeMs: number): Promise<number> {
    const cutoff = Date.now() - maxAgeMs;
    let count = 0;
    for (const entry of this.queue) {
      if (entry.status === 'waiting' && new Date(entry.heartbeatAt).getTime() < cutoff) {
        entry.status = 'expired';
        count += 1;
      }
    }
    return count;
  }

  async tryFindAndReserveMatchAtomic(userId: string): Promise<MatchReservationResult | null> {
    return this.runSerialized(async () => {
      const requester = this.queue.find((q) => q.userId === userId && q.status === 'waiting');
      if (!requester) return null;

      if (this.sessionMembers.some((m) => m.userId === userId && m.state === 'active')) {
        return null;
      }

      let bestCandidate: MatchQueueEntry | null = null;
      let bestScore = -1;

      for (const cand of this.queue) {
        if (cand.status !== 'waiting' || cand.userId === userId) continue;
        const p = this.profiles.get(cand.userId);
        if (
          !p ||
          p.accountStatus !== 'active' ||
          p.verificationStatus !== 'verified' ||
          !p.acceptedGuidelinesAt
        ) {
          continue;
        }
        if (this.sessionMembers.some((m) => m.userId === cand.userId && m.state === 'active')) {
          continue;
        }
        const blocked = this.blocks.some(
          (b) =>
            (b.blockerId === userId && b.blockedId === cand.userId) ||
            (b.blockerId === cand.userId && b.blockedId === userId)
        );
        if (blocked) continue;

        const score = scoreMatchCompatibility(requester, cand);
        if (score !== null && score > bestScore) {
          bestScore = score;
          bestCandidate = cand;
        }
      }

      if (!bestCandidate) return null;

      requester.status = 'reserved';
      bestCandidate.status = 'reserved';

      const ts = nowIso();
      const session: ChatSession = {
        id: crypto.randomUUID(),
        roomName: `vc_${crypto.randomUUID().replace(/-/g, '')}`,
        mode: requester.mode,
        status: 'pending',
        startedAt: null,
        endedAt: null,
        lastBilledAt: null,
        endReason: null,
        terminatedBy: null,
        createdAt: ts,
      };
      this.sessions.set(session.id, session);

      let reqEntId: string | null = null;
      let candEntId: string | null = null;
      if (requester.mode === 'premium') {
        const e1 = await this.acquireEntitlementLockForSession(requester.userId, session.id);
        const e2 = await this.acquireEntitlementLockForSession(bestCandidate.userId, session.id);
        if (!e1 || !e2) {
          requester.status = 'waiting';
          bestCandidate.status = 'waiting';
          this.sessions.delete(session.id);
          return null;
        }
        reqEntId = e1.id;
        candEntId = e2.id;
      }

      const m1: SessionMember = {
        id: crypto.randomUUID(),
        sessionId: session.id,
        userId: requester.userId,
        entitlementId: reqEntId,
        isPremiumBilled: requester.mode === 'premium',
        joinedMediaAt: null,
        leftAt: null,
        state: 'active',
        createdAt: ts,
      };
      const m2: SessionMember = {
        id: crypto.randomUUID(),
        sessionId: session.id,
        userId: bestCandidate.userId,
        entitlementId: candEntId,
        isPremiumBilled: requester.mode === 'premium',
        joinedMediaAt: null,
        leftAt: null,
        state: 'active',
        createdAt: ts,
      };
      this.sessionMembers.push(m1, m2);

      return {
        session,
        members: [m1, m2],
        queueEntries: [requester, bestCandidate],
      };
    });
  }

  async getActiveSessionForUser(
    userId: string
  ): Promise<{ session: ChatSession; members: SessionMember[] } | null> {
    const activeMember = this.sessionMembers.find(
      (m) => m.userId === userId && m.state === 'active'
    );
    if (!activeMember) return null;
    const session = this.sessions.get(activeMember.sessionId);
    if (!session || (session.status !== 'pending' && session.status !== 'active')) return null;
    return {
      session,
      members: this.sessionMembers.filter((m) => m.sessionId === session.id),
    };
  }

  async getSessionById(
    sessionId: string
  ): Promise<{ session: ChatSession; members: SessionMember[] } | null> {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    return {
      session,
      members: this.sessionMembers.filter((m) => m.sessionId === sessionId),
    };
  }

  async markSessionMediaJoined(
    sessionId: string,
    userId: string,
    now = new Date()
  ): Promise<ChatSession | null> {
    return this.runSerialized(() => {
      const ts = nowIso(now);
      for (const m of this.sessionMembers) {
        if (m.sessionId === sessionId && m.userId === userId && m.state === 'active') {
          m.joinedMediaAt = m.joinedMediaAt ?? ts;
        }
      }
      const sess = this.sessions.get(sessionId);
      if (!sess) return null;
      const activeMembers = this.sessionMembers.filter(
        (m) => m.sessionId === sessionId && m.state === 'active'
      );
      const bothJoined =
        activeMembers.length === 2 && activeMembers.every((m) => m.joinedMediaAt !== null);
      if (bothJoined) {
        const updated: ChatSession = {
          ...sess,
          status: 'active',
          startedAt: sess.startedAt ?? ts,
          lastBilledAt: sess.lastBilledAt ?? ts,
        };
        this.sessions.set(sessionId, updated);
        return updated;
      }
      return sess;
    });
  }

  async endSessionAtomic(
    sessionId: string,
    reason: string,
    status: 'ended' | 'terminated_by_mod' = 'ended',
    terminatedBy: string | null = null
  ): Promise<{ session: ChatSession; members: SessionMember[] } | null> {
    await this.debitActiveSessionTime(sessionId);
    return this.runSerialized(() => {
      const sess = this.sessions.get(sessionId);
      if (!sess) return null;
      const ts = nowIso();
      const updated: ChatSession = {
        ...sess,
        status,
        endedAt: sess.endedAt ?? ts,
        endReason: sess.endReason ?? reason,
        terminatedBy: sess.terminatedBy ?? terminatedBy,
      };
      this.sessions.set(sessionId, updated);

      for (const m of this.sessionMembers) {
        if (m.sessionId === sessionId && m.state === 'active') {
          m.state = status === 'terminated_by_mod' ? 'kicked' : 'left';
          m.leftAt = m.leftAt ?? ts;
        }
      }

      for (const [id, ent] of this.entitlements.entries()) {
        if (ent.activeSessionLock === sessionId) {
          this.entitlements.set(id, { ...ent, activeSessionLock: null, updatedAt: ts });
        }
      }

      return {
        session: updated,
        members: this.sessionMembers.filter((m) => m.sessionId === sessionId),
      };
    });
  }

  async createBlock(blockerId: string, blockedId: string, reason?: string): Promise<Block> {
    const existing = this.blocks.find(
      (b) => b.blockerId === blockerId && b.blockedId === blockedId
    );
    if (existing) return existing;
    const block: Block = {
      id: crypto.randomUUID(),
      blockerId,
      blockedId,
      reason: reason ?? null,
      createdAt: nowIso(),
    };
    this.blocks.push(block);
    return block;
  }

  async isBlockedPair(userA: string, userB: string): Promise<boolean> {
    return this.blocks.some(
      (b) =>
        (b.blockerId === userA && b.blockedId === userB) ||
        (b.blockerId === userB && b.blockedId === userA)
    );
  }

  async listUserBlocks(userId: string): Promise<Block[]> {
    return this.blocks.filter((b) => b.blockerId === userId);
  }

  async createReport(input: {
    sessionId?: string | null;
    reporterId?: string | null;
    reportedUserId: string;
    source: 'user' | 'automated_triage';
    category: ReportCategory;
    details: string;
  }): Promise<Report> {
    const report: Report = {
      id: crypto.randomUUID(),
      sessionId: input.sessionId ?? null,
      reporterId: input.reporterId ?? null,
      reportedUserId: input.reportedUserId,
      source: input.source,
      category: input.category,
      details: input.details,
      status: 'open',
      reviewedBy: null,
      reviewedAt: null,
      resolutionNote: null,
      createdAt: nowIso(),
    };
    this.reports.push(report);
    return report;
  }

  async listReports(statusFilter?: string): Promise<Report[]> {
    return this.reports
      .filter((r) => !statusFilter || r.status === statusFilter)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createAppeal(userId: string, reason: string): Promise<Appeal> {
    const appeal: Appeal = {
      id: crypto.randomUUID(),
      userId,
      reason,
      status: 'open',
      reviewedBy: null,
      reviewedAt: null,
      decisionNote: null,
      createdAt: nowIso(),
    };
    this.appeals.push(appeal);
    return appeal;
  }

  async listAppeals(userId?: string): Promise<Appeal[]> {
    return this.appeals
      .filter((a) => !userId || a.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async recordWebhookEvent(input: {
    provider: 'razorpay' | 'livekit' | 'age_verification' | 'moderation';
    eventId: string;
    eventType: string;
    payloadHash: string;
  }): Promise<{ alreadyProcessed: boolean }> {
    const key = `${input.provider}:${input.eventId}`;
    if (this.webhookEvents.has(key)) return { alreadyProcessed: true };
    this.webhookEvents.add(key);
    return { alreadyProcessed: false };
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
    const log: AuditLog = {
      id: crypto.randomUUID(),
      actorId: input.actorId ?? null,
      actorRole: input.actorRole,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      metadata: input.metadata ?? {},
      ipHash: input.ipHash ?? null,
      createdAt: nowIso(),
    };
    this.auditLogs.push(log);
    return log;
  }

  async getAdminMetrics(): Promise<AdminMetrics> {
    const profiles = Array.from(this.profiles.values());
    const payments = Array.from(this.payments.values()).filter((p) => p.status === 'captured');
    return {
      registeredUsers: profiles.length,
      verifiedAdultUsers: profiles.filter((p) => p.verificationStatus === 'verified').length,
      waitingUsers: this.queue.filter((q) => q.status === 'waiting').length,
      activeSessions: Array.from(this.sessions.values()).filter(
        (s) => s.status === 'pending' || s.status === 'active'
      ).length,
      successfulPayments: payments.length,
      totalRevenuePaise: payments.reduce((sum, p) => sum + p.amountPaise, 0),
      openReports: this.reports.filter(
        (r) => r.status === 'open' || r.status === 'under_review'
      ).length,
      suspendedAccounts: profiles.filter((p) => p.accountStatus === 'suspended').length,
      bannedAccounts: profiles.filter((p) => p.accountStatus === 'banned').length,
      openAppeals: this.appeals.filter((a) => a.status === 'open').length,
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
      const p = this.profiles.get(input.targetUserId);
      if (p) {
        this.profiles.set(input.targetUserId, {
          ...p,
          accountStatus: 'suspended',
          suspendedUntil: new Date(
            Date.now() + (input.suspensionHours ?? 24) * 3600 * 1000
          ).toISOString(),
          banReason: input.reason,
          updatedAt: nowIso(),
        });
      }
      await this.cancelMatchQueue(input.targetUserId);
      const active = await this.getActiveSessionForUser(input.targetUserId);
      if (active) {
        await this.endSessionAtomic(active.session.id, input.reason, 'terminated_by_mod', input.adminId);
      }
    }
    if (input.action === 'ban_user' && input.targetUserId) {
      const p = this.profiles.get(input.targetUserId);
      if (p) {
        this.profiles.set(input.targetUserId, {
          ...p,
          accountStatus: 'banned',
          suspendedUntil: null,
          banReason: input.reason,
          updatedAt: nowIso(),
        });
      }
      await this.cancelMatchQueue(input.targetUserId);
      const active = await this.getActiveSessionForUser(input.targetUserId);
      if (active) {
        await this.endSessionAtomic(active.session.id, input.reason, 'terminated_by_mod', input.adminId);
      }
    }
    if (input.action === 'unban_user' && input.targetUserId) {
      const p = this.profiles.get(input.targetUserId);
      if (p) {
        this.profiles.set(input.targetUserId, {
          ...p,
          accountStatus: 'active',
          suspendedUntil: null,
          banReason: null,
          updatedAt: nowIso(),
        });
      }
    }
    if (input.reportId) {
      const r = this.reports.find((rep) => rep.id === input.reportId);
      if (r) {
        r.status = input.action === 'dismiss_report' ? 'resolved_no_action' : 'resolved_action_taken';
        r.reviewedBy = input.adminId;
        r.reviewedAt = nowIso();
        r.resolutionNote = input.reason;
      }
    }
    if (
      (input.action === 'approve_appeal' || input.action === 'reject_appeal') &&
      input.targetUserId
    ) {
      for (const a of this.appeals) {
        if (a.userId === input.targetUserId && a.status === 'open') {
          a.status = input.action === 'approve_appeal' ? 'approved' : 'rejected';
          a.reviewedBy = input.adminId;
          a.reviewedAt = nowIso();
          a.decisionNote = input.reason;
        }
      }
      if (input.action === 'approve_appeal') {
        const p = this.profiles.get(input.targetUserId);
        if (p) {
          this.profiles.set(input.targetUserId, {
            ...p,
            accountStatus: 'active',
            suspendedUntil: null,
            banReason: null,
            updatedAt: nowIso(),
          });
        }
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

