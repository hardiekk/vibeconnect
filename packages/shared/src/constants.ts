export const PLAN_CODES = [
  'FREE',
  'STARTER',
  'STANDARD',
  'EXTENDED',
  'MONTHLY',
] as const;

export type PlanCode = (typeof PLAN_CODES)[number];

export const ACCOUNT_STATUSES = [
  'active',
  'suspended',
  'banned',
] as const;

export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const VERIFICATION_STATUSES = [
  'unverified',
  'pending',
  'verified',
  'rejected',
  'underage',
] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const USER_ROLES = ['user', 'moderator', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const GENDER_OPTIONS = [
  'woman',
  'man',
  'non_binary',
  'prefer_not_to_say',
] as const;
export type GenderOption = (typeof GENDER_OPTIONS)[number];

export const GENDER_PREFERENCE_OPTIONS = [
  'any',
  'woman',
  'man',
  'non_binary',
] as const;
export type GenderPreference = (typeof GENDER_PREFERENCE_OPTIONS)[number];

export const REPORT_CATEGORIES = [
  'harassment',
  'non_consensual_sexual_content',
  'suspected_minor',
  'hate_speech',
  'spam_or_scam',
  'self_harm_risk',
  'other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_STATUSES = [
  'open',
  'under_review',
  'resolved_action_taken',
  'resolved_no_action',
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const MODERATION_ACTIONS = [
  'terminate_session',
  'suspend_user',
  'ban_user',
  'unban_user',
  'dismiss_report',
  'approve_appeal',
  'reject_appeal',
] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export const SUPPORTED_LANGUAGES = [
  'en',
  'hi',
  'es',
  'fr',
  'de',
  'pt',
  'ja',
] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const SUPPORTED_COUNTRIES = [
  'IN',
  'US',
  'GB',
  'CA',
  'AU',
  'DE',
  'SG',
  'ANY',
] as const;

export const PREMIUM_LOW_TIME_WARNING_SECONDS = 120;
export const HEARTBEAT_INTERVAL_SECONDS = 10;

