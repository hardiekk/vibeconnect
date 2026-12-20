import type { Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  connectSocket,
  createTestHarness,
  emitWithAck,
  waitForEvent,
} from './helpers/test-harness.js';

describe('Safety Reports & Admin Moderation Dashboard', () => {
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

  it('15 & 16. Reports reach moderation dashboard (MFA gated) and moderator terminates active session', async () => {
    const u1 = await harness.seedUser({ email: 'rep1@test.com', verified: true });
    const u2 = await harness.seedUser({ email: 'rep2@test.com', verified: true });
    const adminNoMfa = await harness.seedUser({
      email: 'admin@test.com',
      role: 'admin',
      verified: true,
      aal: 'aal1',
    });
    const adminMfa = await harness.seedUser({
      id: adminNoMfa.id,
      email: 'admin@test.com',
      role: 'admin',
      verified: true,
      aal: 'aal2',
    });

    const s1 = await connectSocket(harness.baseUrl, u1.token);
    const s2 = await connectSocket(harness.baseUrl, u2.token);
    openSockets.push(s1, s2);

    const m1P = waitForEvent<{ sessionId: string }>(s1, 'match:found');
    await emitWithAck(s1, 'queue:join', { mode: 'free' });
    await emitWithAck(s2, 'queue:join', { mode: 'free' });
    const match = await m1P;

    const deniedAdmin = await request(harness.bundle.app)
      .get('/api/admin/metrics')
      .set('Authorization', `Bearer ${adminNoMfa.token}`);
    expect(deniedAdmin.status).toBe(403);

    const repRes = await request(harness.bundle.app)
      .post('/api/reports')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({
        reportedUserId: u2.id,
        category: 'harassment',
        details: 'Abusive behavior during video chat.',
      });
    expect(repRes.status).toBe(201);

    const modReports = await request(harness.bundle.app)
      .get('/api/admin/reports')
      .set('Authorization', `Bearer ${adminMfa.token}`);
    expect(modReports.status).toBe(200);
    expect(modReports.body.reports).toHaveLength(1);

    const modKilledSocket = waitForEvent<{ reason: string; terminatedByModerator: boolean }>(
      s2,
      'session:ended'
    );
    const modRes = await request(harness.bundle.app)
      .post('/api/admin/moderation')
      .set('Authorization', `Bearer ${adminMfa.token}`)
      .send({
        action: 'terminate_session',
        sessionId: match.sessionId,
        reportId: repRes.body.report.id,
        reason: 'Confirmed safety violation',
      });
    expect(modRes.status).toBe(200);

    const killedEvent = await modKilledSocket;
    expect(killedEvent.terminatedByModerator).toBe(true);
    expect(harness.repo.auditLogs.some((l) => l.action === 'moderation.terminate_session')).toBe(
      true
    );
  });
});

