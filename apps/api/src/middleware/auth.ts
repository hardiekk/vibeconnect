import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config/env.js';
import type { AppRepository } from '../db/repository.js';
import type { Profile } from '../db/types.js';
import { hmacSha256Hex, timingSafeEqualHex } from '../utils/crypto.js';

export interface VerifiedTokenClaims {
  userId: string;
  email: string;
  aal: 'aal1' | 'aal2';
}

export interface TokenVerifier {
  verifyAccessToken(token: string): Promise<VerifiedTokenClaims | null>;
}

export interface AuthContext {
  userId: string;
  email: string;
  aal: 'aal1' | 'aal2';
  profile: Profile;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
      rawBody?: Buffer;
    }
  }
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function verifyHs256Jwt(
  token: string,
  secret: string
): VerifiedTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const header = decodeBase64UrlJson(headerB64);
  if (!header || header.alg !== 'HS256') return null;

  const expectedHex = hmacSha256Hex(secret, `${headerB64}.${payloadB64}`);
  const actualHex = Buffer.from(
    sigB64.replace(/-/g, '+').replace(/_/g, '/'),
    'base64'
  ).toString('hex');

  if (!timingSafeEqualHex(expectedHex, actualHex)) return null;

  const payload = decodeBase64UrlJson(payloadB64);
  if (!payload || typeof payload.sub !== 'string') return null;
  if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
    return null;
  }

  const aal = payload.aal === 'aal2' ? 'aal2' : 'aal1';
  const email = typeof payload.email === 'string' ? payload.email : '';
  return {
    userId: payload.sub,
    email,
    aal,
  };
}

export class SupabaseTokenVerifier implements TokenVerifier {
  private supabase: SupabaseClient | null = null;

  constructor(private readonly config: AppConfig) {
    if (config.supabaseUrl && (config.supabaseServiceRoleKey || config.supabaseAnonKey)) {
      this.supabase = createClient(
        config.supabaseUrl,
        config.supabaseServiceRoleKey || config.supabaseAnonKey,
        { auth: { persistSession: false, autoRefreshToken: false } }
      );
    }
  }

  async verifyAccessToken(token: string): Promise<VerifiedTokenClaims | null> {
    if (!token) return null;

    if (this.config.supabaseJwtSecret) {
      const localClaims = verifyHs256Jwt(token, this.config.supabaseJwtSecret);
      if (localClaims) return localClaims;
    }

    if (!this.supabase) return null;

    const { data, error } = await this.supabase.auth.getUser(token);
    if (error || !data.user) return null;

    const parts = token.split('.');
    const payload = parts[1] ? decodeBase64UrlJson(parts[1]) : null;
    const aal = payload?.aal === 'aal2' ? 'aal2' : 'aal1';

    return {
      userId: data.user.id,
      email: data.user.email ?? '',
      aal,
    };
  }
}

export function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match?.[1] ?? null;
}

export function isAccountEligibleForMatching(
  profile: Profile,
  config: AppConfig
): { eligible: boolean; reason?: string } {
  if (profile.accountStatus === 'banned') {
    return { eligible: false, reason: 'Account is banned.' };
  }
  if (profile.accountStatus === 'suspended') {
    if (profile.suspendedUntil && new Date(profile.suspendedUntil).getTime() > Date.now()) {
      return { eligible: false, reason: 'Account is temporarily suspended.' };
    }
  }
  if (profile.verificationStatus !== 'verified') {
    return {
      eligible: false,
      reason:
        profile.verificationStatus === 'underage'
          ? 'Access denied: underage verification result.'
          : 'Verified adult age assurance is required before matching.',
    };
  }
  if (!profile.acceptedGuidelinesAt) {
    return {
      eligible: false,
      reason: 'Community guidelines and safety moderation disclosure must be accepted.',
    };
  }
  if (!config.allowPublicMatching) {
    const isListedTester =
      profile.isDevApprovedTester ||
      config.devApprovedTesterEmails.has(profile.email.toLowerCase());
    if (!isListedTester) {
      return {
        eligible: false,
        reason:
          'Public matching is currently gated to approved adult testers until production verification & moderation checks are active.',
      };
    }
  }
  return { eligible: true };
}

export function createAuthMiddleware(
  config: AppConfig,
  repo: AppRepository,
  verifier: TokenVerifier
) {
  const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const claims = await verifier.verifyAccessToken(token);
      if (!claims) {
        res.status(401).json({ error: 'Invalid or expired authentication token' });
        return;
      }

      let profile = await repo.getProfile(claims.userId);
      if (!profile) {
        profile = await repo.upsertProfile({
          id: claims.userId,
          email: claims.email,
          isDevApprovedTester: config.devApprovedTesterEmails.has(claims.email.toLowerCase()),
        });
      }

      req.auth = {
        userId: claims.userId,
        email: claims.email || profile.email,
        aal: claims.aal,
        profile,
      };
      next();
    } catch {
      res.status(401).json({ error: 'Authentication failed' });
    }
  };

  const requireEligibleAdult = (req: Request, res: Response, next: NextFunction) => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const check = isAccountEligibleForMatching(auth.profile, config);
    if (!check.eligible) {
      res.status(403).json({ error: check.reason ?? 'Account ineligible' });
      return;
    }
    next();
  };

  const requireAdminMfa = (req: Request, res: Response, next: NextFunction) => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (auth.profile.role !== 'admin' && auth.profile.role !== 'moderator') {
      res.status(403).json({ error: 'Moderator or administrator role required' });
      return;
    }
    if (auth.aal !== 'aal2') {
      res.status(403).json({
        error: 'Multi-factor authentication (AAL2) is required for admin moderation access.',
      });
      return;
    }
    next();
  };

  return { requireAuth, requireEligibleAdult, requireAdminMfa };
}

export function signTestJwt(
  claims: { sub: string; email: string; aal?: 'aal1' | 'aal2'; exp?: number },
  secret: string
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: claims.sub,
      email: claims.email,
      aal: claims.aal ?? 'aal1',
      exp: claims.exp ?? Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

