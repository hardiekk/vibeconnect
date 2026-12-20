import type {
  GenderOption,
  GenderPreference,
  ModerationAction,
  PlanCode,
  ReportCategory,
  UserRole,
} from '@vibeconnect/shared';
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

export interface EnqueueInput {
  userId: string;
  socketId: string;
  mode: 'free' | 'premium';
  preferredLanguage: string | null;
  preferredCountry: string | null;
  preferredInterests: string[];
  genderPreference: GenderPreference;
  userGender: GenderOption;
  userCountry: string;
  userLanguage: string;
}

export interface FulfillPaymentInput {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amountPaise: number;
  currency: string;
  isTestMode: boolean;
}

export interface AppRepository {
  // Profiles
  getProfile(userId: string): Promise<Profile | null>;
  upsertProfile(input: {
    id: string;
    email: string;
    displayName?: string;
    role?: UserRole;
    isDevApprovedTester?: boolean;
  }): Promise<Profile>;
  updateProfile(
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
  ): Promise<Profile | null>;

  // Age Verifications
  createAgeVerification(input: {
    userId: string;
    provider: string;
    providerReferenceId: string;
    assuranceLevel: string;
    status: 'pending' | 'verified' | 'rejected' | 'underage';
    metadata?: Record<string, unknown>;
  }): Promise<AgeVerification>;
  completeAgeVerification(input: {
    userId: string;
    providerReferenceId: string;
    outcome: 'verified' | 'rejected' | 'underage';
    assuranceLevel: string;
  }): Promise<AgeVerification | null>;

  // Plans & Billing
  getPlans(includeInactive?: boolean): Promise<Plan[]>;
  getPlanByCode(code: PlanCode): Promise<Plan | null>;
  updatePlan(input: {
    code: PlanCode;
    pricePaise: number;
    durationSeconds: number | null;
    isActive: boolean;
  }): Promise<Plan | null>;

  createPaymentOrder(input: {
    userId: string;
    plan: Plan;
    razorpayOrderId: string;
    isTestMode: boolean;
  }): Promise<Payment>;
  getPaymentByOrderId(orderId: string): Promise<Payment | null>;
  listUserPayments(userId: string): Promise<Payment[]>;
  fulfillPaymentAtomic(
    input: FulfillPaymentInput
  ): Promise<{ payment: Payment; entitlement: Entitlement; alreadyFulfilled: boolean }>;
  markPaymentFailed(orderId: string, reason: string): Promise<Payment | null>;
  markPaymentRefunded(orderId: string): Promise<Payment | null>;

  // Entitlements & Time Ledger
  listUserEntitlements(userId: string): Promise<Entitlement[]>;
  getActivePremiumSummary(userId: string, now?: Date): Promise<PremiumSummary>;
  acquireEntitlementLockForSession(
    userId: string,
    sessionId: string,
    now?: Date
  ): Promise<Entitlement | null>;
  debitActiveSessionTime(
    sessionId: string,
    now?: Date
  ): Promise<{
    debitedUsers: Array<{ userId: string; remainingSeconds: number | null; expired: boolean }>;
    shouldEndSession: boolean;
  }>;

  // Matchmaking & Sessions
  enqueueMatch(input: EnqueueInput): Promise<MatchQueueEntry>;
  cancelMatchQueue(userId: string): Promise<number>;
  heartbeatQueue(userId: string, socketId: string): Promise<void>;
  cleanupStaleQueue(maxAgeMs: number): Promise<number>;
  tryFindAndReserveMatchAtomic(userId: string): Promise<MatchReservationResult | null>;

  getActiveSessionForUser(
    userId: string
  ): Promise<{ session: ChatSession; members: SessionMember[] } | null>;
  getSessionById(
    sessionId: string
  ): Promise<{ session: ChatSession; members: SessionMember[] } | null>;
  markSessionMediaJoined(sessionId: string, userId: string, now?: Date): Promise<ChatSession | null>;
  endSessionAtomic(
    sessionId: string,
    reason: string,
    status?: 'ended' | 'terminated_by_mod',
    terminatedBy?: string | null
  ): Promise<{ session: ChatSession; members: SessionMember[] } | null>;

  // Safety: Blocks, Reports, Appeals
  createBlock(blockerId: string, blockedId: string, reason?: string): Promise<Block>;
  isBlockedPair(userA: string, userB: string): Promise<boolean>;
  listUserBlocks(userId: string): Promise<Block[]>;

  createReport(input: {
    sessionId?: string | null;
    reporterId?: string | null;
    reportedUserId: string;
    source: 'user' | 'automated_triage';
    category: ReportCategory;
    details: string;
  }): Promise<Report>;
  listReports(statusFilter?: string): Promise<Report[]>;

  createAppeal(userId: string, reason: string): Promise<Appeal>;
  listAppeals(userId?: string): Promise<Appeal[]>;

  // Webhooks & Audit
  recordWebhookEvent(input: {
    provider: 'razorpay' | 'livekit' | 'age_verification' | 'moderation';
    eventId: string;
    eventType: string;
    payloadHash: string;
  }): Promise<{ alreadyProcessed: boolean }>;

  writeAuditLog(input: {
    actorId?: string | null;
    actorRole: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
    ipHash?: string | null;
  }): Promise<AuditLog>;

  // Admin
  getAdminMetrics(): Promise<AdminMetrics>;
  executeAdminModeration(input: {
    adminId: string;
    action: ModerationAction;
    targetUserId?: string;
    sessionId?: string;
    reportId?: string;
    suspensionHours?: number;
    reason: string;
  }): Promise<{ ok: boolean; details: string }>;
}

