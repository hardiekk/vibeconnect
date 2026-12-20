import type { Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  connectSocket,
  createTestHarness,
  emitWithAck,
  waitForEvent,
} from './helpers/test-harness.js';

describe('Matchmaking, Video Tokens & Eligibility', () => {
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

  it('1. Two verified adult users connect and receive room tokens without exposing PII or IP', async () => {
    const u1 = await harness.seedUser({ email: 'alice@test.com', verified: true });
    const u2 = await harness.seedUser({ email: 'bob@test.com', verified: true });

    const s1 = await connectSocket(harness.baseUrl, u1.token);
    const s2 = await connectSocket(harness.baseUrl, u2.token);
    openSockets.push(s1, s2);

    const p1Match = waitForEvent<{
      sessionId: string;
      roomName: string;
      partner: Record<string, unknown>;
    }>(s1, 'match:found');
    const p2Match = waitForEvent<{
      sessionId: string;
      roomName: string;
      partner: Record<string, unknown>;
    }>(s2, 'match:found');

    await emitWithAck(s1, 'queue:join', { mode: 'free' });
    await emitWithAck(s2, 'queue:join', { mode: 'free' });

    const [m1, m2] = await Promise.all([p1Match, p2Match]);
    expect(m1.sessionId).toBe(m2.sessionId);
    expect(m1.partner.id).toBe(u2.id);
    expect(m1.partner.email).toBeUndefined();

    const tokRes = await request(harness.bundle.app)
      .post('/api/video/token')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ sessionId: m1.sessionId });

    expect(tokRes.status).toBe(200);
    expect(typeof tokRes.body.token).toBe('string');
    expect(tokRes.body.roomName).toBe(m1.roomName);
  });

  it('2. User successfully skips to another match', async () => {
    const u1 = await harness.seedUser({ email: 'u1@test.com', verified: true });
    const u2 = await harness.seedUser({ email: 'u2@test.com', verified: true });
    const u3 = await harness.seedUser({ email: 'u3@test.com', verified: true });

    const s1 = await connectSocket(harness.baseUrl, u1.token);
    const s2 = await connectSocket(harness.baseUrl, u2.token);
    const s3 = await connectSocket(harness.baseUrl, u3.token);
    openSockets.push(s1, s2, s3);

    const firstMatch = waitForEvent<{ sessionId: string }>(s1, 'match:found');
    await emitWithAck(s1, 'queue:join', { mode: 'free' });
    await emitWithAck(s2, 'queue:join', { mode: 'free' });
    const m1 = await firstMatch;

    const u2Ended = waitForEvent<{ sessionId: string; reason: string }>(s2, 'session:ended');
    s1.emit('session:next', { sessionId: m1.sessionId });
    const endedPayload = await u2Ended;
    expect(endedPayload.reason).toBe('user_next');

    const nextMatchS1 = waitForEvent<{ sessionId: string; partner: { id: string } }>(
      s1,
      'match:found'
    );
    await emitWithAck(s3, 'queue:join', { mode: 'free' });
    await emitWithAck(s1, 'queue:join', { mode: 'free' });
    const m2 = await nextMatchS1;
    expect(m2.partner.id).toBe(u3.id);
    expect(m2.sessionId).not.toBe(m1.sessionId);
  });

  it('4. Unexpected disconnect cleans up session and notifies partner', async () => {
    const u1 = await harness.seedUser({ email: 'd1@test.com', verified: true });
    const u2 = await harness.seedUser({ email: 'd2@test.com', verified: true });

    const s1 = await connectSocket(harness.baseUrl, u1.token);
    const s2 = await connectSocket(harness.baseUrl, u2.token);
    openSockets.push(s1, s2);

    const p1 = waitForEvent<{ sessionId: string }>(s1, 'match:found');
    await emitWithAck(s1, 'queue:join', { mode: 'free' });
    await emitWithAck(s2, 'queue:join', { mode: 'free' });
    await p1;

    const partnerNotified = waitForEvent<{ reason: string }>(s2, 'session:ended');
    s1.disconnect();
    const ended = await partnerNotified;
    expect(ended.reason).toBe('user_disconnected');
    expect(await harness.repo.getActiveSessionForUser(u2.id)).toBeNull();
  });

  it('5. Simultaneous matching prevents self-matching and duplicate sessions', async () => {
    const u1 = await harness.seedUser({ email: 'sim1@test.com', verified: true });
    const u2 = await harness.seedUser({ email: 'sim2@test.com', verified: true });

    const s1 = await connectSocket(harness.baseUrl, u1.token);
    const s2 = await connectSocket(harness.baseUrl, u2.token);
    openSockets.push(s1, s2);

    const m1P = waitForEvent<{ sessionId: string; partner: { id: string } }>(s1, 'match:found');
    const m2P = waitForEvent<{ sessionId: string; partner: { id: string } }>(s2, 'match:found');

    await Promise.all([
      emitWithAck(s1, 'queue:join', { mode: 'free' }),
      emitWithAck(s2, 'queue:join', { mode: 'free' }),
    ]);

    const [m1, m2] = await Promise.all([m1P, m2P]);
    expect(m1.sessionId).toBe(m2.sessionId);
    expect(m1.partner.id).toBe(u2.id);
    expect(m2.partner.id).toBe(u1.id);
    expect(harness.repo.sessions.size).toBe(1);
  });

  it('6. Unauthorized room token request is denied', async () => {
    const u1 = await harness.seedUser({ email: 'r1@test.com', verified: true });
    const u2 = await harness.seedUser({ email: 'r2@test.com', verified: true });
    const intruder = await harness.seedUser({ email: 'intruder@test.com', verified: true });

    const s1 = await connectSocket(harness.baseUrl, u1.token);
    const s2 = await connectSocket(harness.baseUrl, u2.token);
    openSockets.push(s1, s2);

    const m1P = waitForEvent<{ sessionId: string }>(s1, 'match:found');
    await emitWithAck(s1, 'queue:join', { mode: 'free' });
    await emitWithAck(s2, 'queue:join', { mode: 'free' });
    const m1 = await m1P;

    const res = await request(harness.bundle.app)
      .post('/api/video/token')
      .set('Authorization', `Bearer ${intruder.token}`)
      .send({ sessionId: m1.sessionId });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/not a member/i);
  });

  it('7. Blocked users cannot rematch', async () => {
    const u1 = await harness.seedUser({ email: 'b1@test.com', verified: true });
    const u2 = await harness.seedUser({ email: 'b2@test.com', verified: true });

    const blockRes = await request(harness.bundle.app)
      .post('/api/blocks')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ blockedUserId: u2.id });
    expect(blockRes.status).toBe(201);

    const s1 = await connectSocket(harness.baseUrl, u1.token);
    const s2 = await connectSocket(harness.baseUrl, u2.token);
    openSockets.push(s1, s2);

    let matched = false;
    s1.once('match:found', () => {
      matched = true;
    });

    await emitWithAck(s1, 'queue:join', { mode: 'free' });
    await emitWithAck(s2, 'queue:join', { mode: 'free' });
    await new Promise((r) => setTimeout(r, 150));

    expect(matched).toBe(false);
  });

  it('8 & 9. Banned, underage, unverified, and non-tester accounts are denied', async () => {
    const banned = await harness.seedUser({ email: 'banned@test.com', verified: true, banned: true });
    const underage = await harness.seedUser({ email: 'minor@test.com', underage: true });
    const unverified = await harness.seedUser({ email: 'unver@test.com', verified: false });
    const nonTester = await harness.seedUser({ email: 'pub@test.com', verified: true, tester: false });

    await expect(connectSocket(harness.baseUrl, banned.token)).rejects.toThrow();

    for (const bad of [underage, unverified, nonTester]) {
      const s = await connectSocket(harness.baseUrl, bad.token);
      openSockets.push(s);
      const ack = await emitWithAck(s, 'queue:join', { mode: 'free' });
      expect(ack.ok).toBe(false);
    }
  });
});

