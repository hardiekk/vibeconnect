import { z } from 'zod';
import {
  GENDER_OPTIONS,
  GENDER_PREFERENCE_OPTIONS,
  MODERATION_ACTIONS,
  PLAN_CODES,
  REPORT_CATEGORIES,
  SUPPORTED_LANGUAGES,
} from './constants.js';

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(32).optional(),
  gender: z.enum(GENDER_OPTIONS).optional(),
  country: z.string().trim().min(2).max(3).toUpperCase().optional(),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES).optional(),
  interests: z.array(z.string().trim().min(2).max(24)).max(8).optional(),
  acceptedGuidelines: z.boolean().optional(),
});

export const verificationStartSchema = z.object({
  provider: z.enum(['persona', 'yoti', 'veriff', 'dev_allowlist']).optional(),
  confirmedAdultDeclaration: z.literal(true),
  acceptedPrivacyNotice: z.literal(true),
});

export const verificationWebhookSchema = z.object({
  referenceId: z.string().min(4).max(128),
  userId: z.string().uuid(),
  outcome: z.enum(['verified', 'rejected', 'underage']),
  assuranceLevel: z.string().min(2).max(64).default('id_liveness'),
  providerEventId: z.string().min(4).max(128),
});

export const matchPreferencesSchema = z.object({
  mode: z.enum(['free', 'premium']).default('free'),
  language: z.string().trim().min(2).max(10).optional(),
  country: z.string().trim().min(2).max(3).toUpperCase().optional(),
  interests: z.array(z.string().trim().min(2).max(24)).max(5).optional(),
  genderPreference: z.enum(GENDER_PREFERENCE_OPTIONS).default('any'),
});

export type MatchPreferencesInput = z.infer<typeof matchPreferencesSchema>;

export const createOrderSchema = z.object({
  planCode: z.enum(PLAN_CODES).refine((code) => code !== 'FREE', {
    message: 'FREE plan does not require payment.',
  }),
});

export const verifyPaymentSchema = z.object({
  razorpayOrderId: z.string().min(6).max(100),
  razorpayPaymentId: z.string().min(6).max(100),
  razorpaySignature: z.string().min(16).max(256),
});

export const videoTokenRequestSchema = z.object({
  sessionId: z.string().uuid(),
});

export const createReportSchema = z.object({
  sessionId: z.string().uuid().optional(),
  reportedUserId: z.string().uuid(),
  category: z.enum(REPORT_CATEGORIES),
  details: z.string().trim().min(5).max(1000),
});

export const createBlockSchema = z.object({
  blockedUserId: z.string().uuid(),
  reason: z.string().trim().max(250).optional(),
});

export const createAppealSchema = z.object({
  reason: z.string().trim().min(10).max(1500),
});

export const adminModerationSchema = z.object({
  action: z.enum(MODERATION_ACTIONS),
  targetUserId: z.string().uuid().optional(),
  sessionId: z.string().uuid().optional(),
  reportId: z.string().uuid().optional(),
  suspensionHours: z.number().int().min(1).max(24 * 365).optional(),
  reason: z.string().trim().min(4).max(500),
});

export const adminPlanUpdateSchema = z.object({
  planCode: z.enum(PLAN_CODES),
  pricePaise: z.number().int().min(0).max(10_000_000),
  durationSeconds: z.number().int().min(0).max(365 * 24 * 3600).nullable(),
  isActive: z.boolean(),
});

