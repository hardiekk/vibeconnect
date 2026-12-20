import type {
  AccountStatus,
  GenderOption,
  GenderPreference,
  PlanCode,
  ReportCategory,
  ReportStatus,
  UserRole,
  VerificationStatus,
} from '@vibeconnect/shared';

export interface Profile {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  suspendedUntil: string | null;
  banReason: string | null;
  verificationStatus: VerificationStatus;
  isDevApprovedTester: boolean;
  acceptedGuidelinesAt: string | null;
  gender: GenderOption;
  country: string;
  preferredLanguage: string;
  interests: string[];
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgeVerification {
  id: string;
  userId: string;
  provider: string;
  providerReferenceId: string;
  assuranceLevel: string;
  status: 'pending' | 'verified' | 'rejected' | 'underage';
  verifiedAt: string | null;
  expiresAt: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface Plan {
  id: string;
  code: PlanCode;
  name: string;
  description: string;
  pricePaise: number;
  currency: 'INR';
  durationSeconds: number | null;
  validityDays: number | null;
  isRecurring: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  userId: string;
  planId: string;
  planCode: PlanCode;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  amountPaise: number;
  currency: 'INR';
  status: 'created' | 'authorized' | 'captured' | 'failed' | 'refunded';
  isTestMode: boolean;
  fulfilledAt: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Entitlement {
  id: string;
  userId: string;
  paymentId: string;
  planCode: PlanCode;
  kind: 'time_bank' | 'monthly_pass';
  totalSeconds: number | null;
  remainingSeconds: number | null;
  validFrom: string;
  expiresAt: string | null;
  status: 'active' | 'exhausted' | 'expired' | 'revoked' | 'refunded';
  activeSessionLock: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MatchQueueEntry {
  id: string;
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
  status: 'waiting' | 'reserved' | 'cancelled' | 'expired';
  heartbeatAt: string;
  createdAt: string;
}

export interface ChatSession {
  id: string;
  roomName: string;
  mode: 'free' | 'premium';
  status: 'pending' | 'active' | 'ended' | 'terminated_by_mod';
  startedAt: string | null;
  endedAt: string | null;
  lastBilledAt: string | null;
  endReason: string | null;
  terminatedBy: string | null;
  createdAt: string;
}

export interface SessionMember {
  id: string;
  sessionId: string;
  userId: string;
  entitlementId: string | null;
  isPremiumBilled: boolean;
  joinedMediaAt: string | null;
  leftAt: string | null;
  state: 'active' | 'left' | 'disconnected' | 'kicked';
  createdAt: string;
}

export interface Block {
  id: string;
  blockerId: string;
  blockedId: string;
  reason: string | null;
  createdAt: string;
}

export interface Report {
  id: string;
  sessionId: string | null;
  reporterId: string | null;
  reportedUserId: string;
  source: 'user' | 'automated_triage';
  category: ReportCategory;
  details: string;
  status: ReportStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
}

export interface Appeal {
  id: string;
  userId: string;
  reason: string;
  status: 'open' | 'approved' | 'rejected';
  reviewedBy: string | null;
  reviewedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ipHash: string | null;
  createdAt: string;
}

export interface AdminMetrics {
  registeredUsers: number;
  verifiedAdultUsers: number;
  waitingUsers: number;
  activeSessions: number;
  successfulPayments: number;
  totalRevenuePaise: number;
  openReports: number;
  suspendedAccounts: number;
  bannedAccounts: number;
  openAppeals: number;
}

export interface PremiumSummary {
  hasPremiumAccess: boolean;
  remainingSeconds: number | null;
  hasMonthlyPass: boolean;
  monthlyExpiresAt: string | null;
  activeEntitlementId: string | null;
}

export interface MatchReservationResult {
  session: ChatSession;
  members: [SessionMember, SessionMember];
  queueEntries: [MatchQueueEntry, MatchQueueEntry];
}

