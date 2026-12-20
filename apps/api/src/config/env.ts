import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load monorepo root .env first, then allow apps/api/.env to override
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

const rawEnvSchema = z.object({
  APP_NAME: z.string().default('VibeConnect'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  FRONTEND_ORIGIN: z.string().default('http://localhost:3000'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),

  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  SUPABASE_JWT_SECRET: z.string().optional().default(''),
  DATABASE_URL: z.string().optional().default(''),

  ALLOW_PUBLIC_MATCHING: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
  DEV_APPROVED_TESTER_EMAILS: z.string().optional().default(''),

  AGE_VERIFICATION_PROVIDER: z.string().optional().default('unconfigured'),
  AGE_VERIFICATION_API_KEY: z.string().optional().default(''),
  AGE_VERIFICATION_WEBHOOK_SECRET: z.string().optional().default(''),
  AGE_VERIFICATION_START_URL: z.string().optional().default(''),

  LIVEKIT_URL: z.string().optional().default(''),
  LIVEKIT_API_KEY: z.string().optional().default(''),
  LIVEKIT_API_SECRET: z.string().optional().default(''),
  LIVEKIT_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(600),

  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  RAZORPAY_LIVE_MODE_ENABLED: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true'),

  MODERATION_PROVIDER: z.string().optional().default('unconfigured'),
  MODERATION_API_KEY: z.string().optional().default(''),
  MODERATION_WEBHOOK_SECRET: z.string().optional().default(''),
});

export interface ServiceReadiness {
  database: boolean;
  supabaseAuth: boolean;
  livekit: boolean;
  razorpay: boolean;
  razorpayMode: 'unconfigured' | 'test' | 'live';
  ageVerification: boolean;
  moderation: boolean;
  publicMatchingEnabled: boolean;
}

export interface AppConfig {
  appName: string;
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  frontendOrigin: string;
  allowedOrigins: string[];
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  supabaseJwtSecret: string;
  databaseUrl: string;
  allowPublicMatching: boolean;
  devApprovedTesterEmails: Set<string>;
  ageVerificationProvider: string;
  ageVerificationApiKey: string;
  ageVerificationWebhookSecret: string;
  ageVerificationStartUrl: string;
  livekitUrl: string;
  livekitApiKey: string;
  livekitApiSecret: string;
  livekitTokenTtlSeconds: number;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  razorpayLiveModeEnabled: boolean;
  moderationProvider: string;
  moderationApiKey: string;
  moderationWebhookSecret: string;
  readiness: ServiceReadiness;
}

export function loadConfig(overrides?: Partial<Record<string, string>>): AppConfig {
  const parsed = rawEnvSchema.parse({ ...process.env, ...overrides });

  const allowedOrigins = parsed.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (parsed.FRONTEND_ORIGIN && !allowedOrigins.includes(parsed.FRONTEND_ORIGIN)) {
    allowedOrigins.push(parsed.FRONTEND_ORIGIN);
  }

  const devApprovedTesterEmails = new Set(
    parsed.DEV_APPROVED_TESTER_EMAILS.split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );

  const razorpayConfigured = Boolean(parsed.RAZORPAY_KEY_ID && parsed.RAZORPAY_KEY_SECRET);
  const razorpayIsTestKey = parsed.RAZORPAY_KEY_ID.startsWith('rzp_test_');
  const razorpayMode: ServiceReadiness['razorpayMode'] = !razorpayConfigured
    ? 'unconfigured'
    : parsed.RAZORPAY_LIVE_MODE_ENABLED && !razorpayIsTestKey
      ? 'live'
      : 'test';

  const ageVerificationConfigured =
    parsed.AGE_VERIFICATION_PROVIDER !== 'unconfigured' &&
    Boolean(parsed.AGE_VERIFICATION_API_KEY && parsed.AGE_VERIFICATION_WEBHOOK_SECRET);

  const moderationConfigured =
    parsed.MODERATION_PROVIDER !== 'unconfigured' &&
    Boolean(parsed.MODERATION_API_KEY);

  return {
    appName: parsed.APP_NAME,
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    frontendOrigin: parsed.FRONTEND_ORIGIN,
    allowedOrigins,
    supabaseUrl: parsed.SUPABASE_URL,
    supabaseAnonKey: parsed.SUPABASE_ANON_KEY,
    supabaseServiceRoleKey: parsed.SUPABASE_SERVICE_ROLE_KEY,
    supabaseJwtSecret: parsed.SUPABASE_JWT_SECRET,
    databaseUrl: parsed.DATABASE_URL,
    allowPublicMatching: parsed.ALLOW_PUBLIC_MATCHING,
    devApprovedTesterEmails,
    ageVerificationProvider: parsed.AGE_VERIFICATION_PROVIDER,
    ageVerificationApiKey: parsed.AGE_VERIFICATION_API_KEY,
    ageVerificationWebhookSecret: parsed.AGE_VERIFICATION_WEBHOOK_SECRET,
    ageVerificationStartUrl: parsed.AGE_VERIFICATION_START_URL,
    livekitUrl: parsed.LIVEKIT_URL,
    livekitApiKey: parsed.LIVEKIT_API_KEY,
    livekitApiSecret: parsed.LIVEKIT_API_SECRET,
    livekitTokenTtlSeconds: parsed.LIVEKIT_TOKEN_TTL_SECONDS,
    razorpayKeyId: parsed.RAZORPAY_KEY_ID,
    razorpayKeySecret: parsed.RAZORPAY_KEY_SECRET,
    razorpayWebhookSecret: parsed.RAZORPAY_WEBHOOK_SECRET,
    razorpayLiveModeEnabled: parsed.RAZORPAY_LIVE_MODE_ENABLED,
    moderationProvider: parsed.MODERATION_PROVIDER,
    moderationApiKey: parsed.MODERATION_API_KEY,
    moderationWebhookSecret: parsed.MODERATION_WEBHOOK_SECRET,
    readiness: {
      database: Boolean(parsed.DATABASE_URL),
      supabaseAuth: Boolean(parsed.SUPABASE_URL && (parsed.SUPABASE_ANON_KEY || parsed.SUPABASE_SERVICE_ROLE_KEY)),
      livekit: Boolean(parsed.LIVEKIT_URL && parsed.LIVEKIT_API_KEY && parsed.LIVEKIT_API_SECRET),
      razorpay: razorpayConfigured,
      razorpayMode,
      ageVerification: ageVerificationConfigured,
      moderation: moderationConfigured,
      publicMatchingEnabled: parsed.ALLOW_PUBLIC_MATCHING && ageVerificationConfigured,
    },
  };
}

