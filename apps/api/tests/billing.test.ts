import type { Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hmacSha256Hex } from '../src/utils/crypto.js';
import {
  connectSocket,
  createTestHarness,
  emitWithAck,
  TEST_RZP_SECRET,
  TEST_RZP_WEBHOOK_SECRET,
  waitForEvent,
} from './helpers/test-harness.js';

describe('Razorpay Billing, Webhooks & Premium Time Management', () => {
  let harness: Awaited<ReturnType<typeof createTestHarness>>;
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  beforeEach(() => {
    for (const s of openSockets) s.disconnect();
    openSockets.length = 0;
    harness.resetState();
  });

  afterAll(() => {
    for (const s of openSockets) s.disconnect();
    harness?.close();
  });

  it('10, 11 & 12. Valid test payment grants premium time, forged payment is rejected, duplicate webhook is idempotent', async () => {
    const user = await harness.seedUser({ email: 'payer@test.com', verified: true });

    const orderRes = await request(harness.bundle.app)
      .post('/api/payments/create-order')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ planCode: 'STARTER' });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.amountPaise).toBe(900);
    expect(orderRes.body.isTestMode).toBe(true);

    const orderId = orderRes.body.orderId as string;
    const paymentId = 'pay_test_valid_001';
    harness.rzpGateway.payments.set(paymentId, {
      id: paymentId,
      order_id: orderId,
      amount: 900,
      currency: 'INR',
      status: 'captured',
    });

    const forgedRes = await request(harness.bundle.app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: 'deadbeef'.repeat(8),
      });
    expect(forgedRes.status).toBe(400);

    const validSig = hmacSha256Hex(TEST_RZP_SECRET, `${orderId}|${paymentId}`);
    const verifyRes = await request(harness.bundle.app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.summary.remainingSeconds).toBe(1800);

    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: paymentId,
            order_id: orderId,
            amount: 900,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const webhookSig = hmacSha256Hex(TEST_RZP_WEBHOOK_SECRET, webhookBody);

    const wh1 = await request(harness.bundle.app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', webhookSig)
      .set('x-razorpay-event-id', 'evt_dup_1')
      .send(webhookBody);
    expect(wh1.status).toBe(200);

    const wh2 = await request(harness.bundle.app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', webhookSig)
      .set('x-razorpay-event-id', 'evt_dup_1')
      .send(webhookBody);
    expect(wh2.status).toBe(200);
    expect(wh2.body.deduplicated).toBe(true);

    const entRes = await request(harness.bundle.app)
      .get('/api/entitlements')
      .set('Authorization', `Bearer ${user.token}`);
    expect(entRes.body.entitlements).toHaveLength(1);
    expect(entRes.body.summary.remainingSeconds).toBe(1800);
  });

  it('13 & 14. Concurrent tabs cannot duplicate premium time and premium expiration ends session cleanly', async () => {
    const u1 = await harness.seedUser({ email: 'prem1@test.com', verified: true });
    const u2 = await harness.seedUser({ email: 'prem2@test.com', verified: true });

    const plan = (await harness.repo.getPlanByCode('STARTER'))!;
    const p1Order = await harness.repo.createPaymentOrder({
      userId: u1.id,
      plan,
      razorpayOrderId: 'ord_p1',
      isTestMode: true,
    });
    const f1 = await harness.repo.fulfillPaymentAtomic({
      razorpayOrderId: p1Order.razorpayOrderId,
      razorpayPaymentId: 'pay_p1',
      amountPaise: 900,
      currency: 'INR',
      isTestMode: true,
    });
    harness.repo.entitlements.set(f1.entitlement.id, { ...f1.entitlement, remainingSeconds: 10 });

    const p2Order = await harness.repo.createPaymentOrder({
      userId: u2.id,
      plan,
      razorpayOrderId: 'ord_p2',
      isTestMode: true,
    });
    await harness.repo.fulfillPaymentAtomic({
      razorpayOrderId: p2Order.razorpayOrderId,
      razorpayPaymentId: 'pay_p2',
      amountPaise: 900,
      currency: 'INR',
      isTestMode: true,
    });

    const s1TabA = await connectSocket(harness.baseUrl, u1.token);
    const s1TabB = await connectSocket(harness.baseUrl, u1.token);
    const s2 = await connectSocket(harness.baseUrl, u2.token);
    openSockets.push(s1TabA, s1TabB, s2);

    const matchP = waitForEvent<{ sessionId: string }>(s1TabA, 'match:found');
    await emitWithAck(s1TabA, 'queue:join', { mode: 'premium' });
    await emitWithAck(s2, 'queue:join', { mode: 'premium' });
    const matched = await matchP;

    const tabBAck = await emitWithAck(s1TabB, 'queue:join', { mode: 'premium' });
    expect(tabBAck.ok).toBe(false);
    expect(tabBAck.error).toMatch(/active video session/i);

    const activatedP = waitForEvent(s1TabA, 'session:activated');
    s1TabA.emit('session:media-ready', { sessionId: matched.sessionId });
    s2.emit('session:media-ready', { sessionId: matched.sessionId });
    await activatedP;

    const expiredP = waitForEvent<{ sessionId: string }>(s1TabA, 'premium:expired');
    const endedP = waitForEvent<{ reason: string }>(s2, 'session:ended');
    await harness.bundle.matchmakingGateway!.processBillingTick(new Date(Date.now() + 15_000));

    await expiredP;
    const ended = await endedP;
    expect(ended.reason).toBe('premium_time_expired');

    const summaryAfter = await harness.repo.getActivePremiumSummary(u1.id);
    expect(summaryAfter.hasPremiumAccess).toBe(false);
    expect(summaryAfter.remainingSeconds).toBe(0);
  });
});

