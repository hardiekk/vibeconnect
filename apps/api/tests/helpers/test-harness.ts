import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { io as ioClient, type Socket } from 'socket.io-client';
import { createAppBundle } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { InMemoryRepository } from '../../src/db/memory-repository.js';
import { signTestJwt, verifyHs256Jwt, type TokenVerifier } from '../../src/middleware/auth.js';
import type { RazorpayGateway } from '../../src/modules/billing/service.js';

export const TEST_JWT_SECRET = 'test-jwt-secret-must-be-long-enough-12345';
export const TEST_RZP_SECRET = 'rzp_test_secret_12345';
export const TEST_RZP_WEBHOOK_SECRET = 'rzp_webhook_secret_12345';
export const TEST_LIVEKIT_KEY = 'devkey';
export const TEST_LIVEKIT_SECRET = 'devsecret_123456789012345678901234567890';

export class TestRazorpayGateway implements RazorpayGateway {
  public orders = new Map<string, { id: string; amount: number; currency: string }>();
  public payments = new Map<
    string,
    { id: string; order_id: string; amount: number; currency: string; status: string }
  >();

  async createOrder(params: {
    amountPaise: number;
    currency: 'INR';
    receipt: string;
    notes: Record<string, string>;
  }) {
    const id = `order_${crypto.randomBytes(6).toString('hex')}`;
    const order = { id, amount: params.amountPaise, currency: params.currency };
    this.orders.set(id, order);
    return order;
  }

  async fetchPayment(paymentId: string) {
    const found = this.payments.get(paymentId);
    if (!found) throw new Error('Payment not found');
    return found;
  }
}

export function connectSocket(baseUrl: string, token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = ioClient(baseUrl, {
      auth: { token },
      extraHeaders: { origin: 'http://localhost:3000' },
      transports: ['websocket'],
    });
    s.once('connect', () => resolve(s));
    s.once('connect_error', (err) => reject(err));
  });
}

export function waitForEvent<T = unknown>(
  socket: Socket,
  event: string,
  timeoutMs = 4000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for socket event: ${event}`));
    }, timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

export function emitWithAck<T = { ok: boolean; error?: string }>(
  socket: Socket,
  event: string,
  payload: unknown
): Promise<T> {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res: T) => resolve(res));
  });
}

export async function createTestHarness() {
  const repo = new InMemoryRepository();
  const rzpGateway = new TestRazorpayGateway();
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '4099',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    SUPABASE_JWT_SECRET: TEST_JWT_SECRET,
    LIVEKIT_URL: 'wss://test.livekit.cloud',
    LIVEKIT_API_KEY: TEST_LIVEKIT_KEY,
    LIVEKIT_API_SECRET: TEST_LIVEKIT_SECRET,
    RAZORPAY_KEY_ID: 'rzp_test_123456',
    RAZORPAY_KEY_SECRET: TEST_RZP_SECRET,
    RAZORPAY_WEBHOOK_SECRET: TEST_RZP_WEBHOOK_SECRET,
    AGE_VERIFICATION_PROVIDER: 'persona',
    AGE_VERIFICATION_API_KEY: 'av_key',
    AGE_VERIFICATION_WEBHOOK_SECRET: 'av_webhook_secret',
  });

  const verifier: TokenVerifier = {
    async verifyAccessToken(token) {
      return verifyHs256Jwt(token, TEST_JWT_SECRET);
    },
  };

  const bundle = createAppBundle({
    config,
    repo,
    tokenVerifier: verifier,
    razorpayGateway: rzpGateway,
  });

  await new Promise<void>((resolve) => {
    bundle.httpServer.listen(0, () => resolve());
  });
  const addr = bundle.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function seedUser(opts: {
    id?: string;
    email: string;
    role?: 'user' | 'moderator' | 'admin';
    verified?: boolean;
    underage?: boolean;
    guidelines?: boolean;
    tester?: boolean;
    banned?: boolean;
    aal?: 'aal1' | 'aal2';
  }) {
    const id = opts.id ?? crypto.randomUUID();
    await repo.upsertProfile({
      id,
      email: opts.email,
      displayName: opts.email.split('@')[0],
      role: opts.role ?? 'user',
      isDevApprovedTester: opts.tester ?? true,
    });

    if (opts.verified) {
      await repo.createAgeVerification({
        userId: id,
        provider: 'persona',
        providerReferenceId: `ver_${id}`,
        assuranceLevel: 'id_liveness',
        status: 'verified',
      });
    } else if (opts.underage) {
      await repo.createAgeVerification({
        userId: id,
        provider: 'persona',
        providerReferenceId: `ver_${id}`,
        assuranceLevel: 'id_liveness',
        status: 'underage',
      });
    }

    if (opts.guidelines !== false) {
      await repo.updateProfile(id, { acceptedGuidelinesAt: new Date().toISOString() });
    }

    if (opts.banned) {
      const p = repo.profiles.get(id)!;
      repo.profiles.set(id, { ...p, accountStatus: 'banned', banReason: 'Test ban' });
    }

    const token = signTestJwt(
      { sub: id, email: opts.email, aal: opts.aal ?? 'aal1' },
      TEST_JWT_SECRET
    );
    return { id, token };
  }

  function resetState() {
    repo.profiles.clear();
    repo.ageVerifications.clear();
    repo.payments.clear();
    repo.entitlements.clear();
    repo.queue.length = 0;
    repo.sessions.clear();
    repo.sessionMembers.length = 0;
    repo.blocks.length = 0;
    repo.reports.length = 0;
    repo.appeals.length = 0;
    repo.webhookEvents.clear();
    repo.auditLogs.length = 0;
  }

  function close() {
    bundle.matchmakingGateway?.stop();
    bundle.httpServer.close();
  }

  return {
    repo,
    rzpGateway,
    config,
    bundle,
    baseUrl,
    seedUser,
    resetState,
    close,
  };
}

