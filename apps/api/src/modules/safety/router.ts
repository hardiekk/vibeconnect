import {
  createAppealSchema,
  createBlockSchema,
  createReportSchema,
  REPORT_CATEGORIES,
} from '@vibeconnect/shared';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { AppRepository } from '../../db/repository.js';
import { hmacSha256Hex, sha256Hex, timingSafeEqualHex } from '../../utils/crypto.js';
import type { SessionLifecycleNotifier } from '../video/router.js';
import type { VideoService } from '../video/service.js';

const moderationWebhookSchema = z.object({
  eventId: z.string().min(4).max(128),
  sessionId: z.string().uuid(),
  reportedUserId: z.string().uuid(),
  category: z.enum(REPORT_CATEGORIES),
  confidence: z.number().min(0).max(1),
  summary: z.string().min(4).max(500),
});

export function createSafetyRouter(
  config: AppConfig,
  repo: AppRepository,
  requireAuth: RequestHandler,
  videoService: VideoService,
  notifier?: SessionLifecycleNotifier
) {
  const router = Router();

  router.post('/reports', requireAuth, async (req, res) => {
    const parsed = createReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid report payload', issues: parsed.error.issues });
      return;
    }

    const reporterId = req.auth!.userId;
    if (parsed.data.reportedUserId === reporterId) {
      res.status(400).json({ error: 'You cannot report yourself.' });
      return;
    }

    const report = await repo.createReport({
      sessionId: parsed.data.sessionId ?? null,
      reporterId,
      reportedUserId: parsed.data.reportedUserId,
      source: 'user',
      category: parsed.data.category,
      details: parsed.data.details,
    });

    // If reported inside an active session, end the session safely & add block
    if (parsed.data.sessionId) {
      const sess = await repo.getSessionById(parsed.data.sessionId);
      if (sess && sess.members.some((m) => m.userId === reporterId)) {
        await repo.createBlock(reporterId, parsed.data.reportedUserId, 'Auto-blocked upon report');
        await repo.endSessionAtomic(parsed.data.sessionId, 'user_reported');
        await videoService.deleteRoomSafely(sess.session.roomName);
        if (notifier) {
          await notifier.notifySessionEnded(parsed.data.sessionId, 'session_reported');
        }
      }
    }

    await repo.writeAuditLog({
      actorId: reporterId,
      actorRole: req.auth!.profile.role,
      action: 'safety.report_created',
      targetType: 'report',
      targetId: report.id,
      metadata: { category: report.category },
    });

    res.status(201).json({ report });
  });

  router.get('/blocks', requireAuth, async (req, res) => {
    const blocks = await repo.listUserBlocks(req.auth!.userId);
    res.json({ blocks });
  });

  router.post('/blocks', requireAuth, async (req, res) => {
    const parsed = createBlockSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid block request' });
      return;
    }

    const blockerId = req.auth!.userId;
    if (parsed.data.blockedUserId === blockerId) {
      res.status(400).json({ error: 'Cannot block yourself.' });
      return;
    }

    const block = await repo.createBlock(blockerId, parsed.data.blockedUserId, parsed.data.reason);

    // End active session if currently connected to blocked user
    const active = await repo.getActiveSessionForUser(blockerId);
    if (active && active.members.some((m) => m.userId === parsed.data.blockedUserId)) {
      await repo.endSessionAtomic(active.session.id, 'user_blocked');
      await videoService.deleteRoomSafely(active.session.roomName);
      if (notifier) {
        await notifier.notifySessionEnded(active.session.id, 'user_blocked');
      }
    }

    await repo.writeAuditLog({
      actorId: blockerId,
      actorRole: req.auth!.profile.role,
      action: 'safety.user_blocked',
      targetType: 'user',
      targetId: parsed.data.blockedUserId,
    });

    res.status(201).json({ block });
  });

  router.get('/appeals', requireAuth, async (req, res) => {
    const appeals = await repo.listAppeals(req.auth!.userId);
    res.json({ appeals });
  });

  router.post('/appeals', requireAuth, async (req, res) => {
    const parsed = createAppealSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide an appeal explanation (min 10 chars).' });
      return;
    }

    const appeal = await repo.createAppeal(req.auth!.userId, parsed.data.reason);
    await repo.writeAuditLog({
      actorId: req.auth!.userId,
      actorRole: req.auth!.profile.role,
      action: 'safety.appeal_submitted',
      targetType: 'appeal',
      targetId: appeal.id,
    });
    res.status(201).json({ appeal });
  });

  // Automated video safety triage webhook: creates human-review report, never infallible auto-ban
  router.post('/webhooks/moderation', async (req, res) => {
    if (!config.moderationWebhookSecret) {
      res.status(503).json({ error: 'Moderation provider webhook secret is not configured.' });
      return;
    }

    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const sig = String(req.headers['x-moderation-signature'] ?? '');
    const expected = hmacSha256Hex(config.moderationWebhookSecret, rawBody);
    if (!timingSafeEqualHex(expected, sig)) {
      res.status(401).json({ error: 'Invalid moderation webhook signature' });
      return;
    }

    const parsed = moderationWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid moderation webhook payload' });
      return;
    }

    const dedup = await repo.recordWebhookEvent({
      provider: 'moderation',
      eventId: parsed.data.eventId,
      eventType: `triage.${parsed.data.category}`,
      payloadHash: sha256Hex(rawBody),
    });

    if (dedup.alreadyProcessed) {
      res.json({ received: true, deduplicated: true });
      return;
    }

    const report = await repo.createReport({
      sessionId: parsed.data.sessionId,
      reporterId: null,
      reportedUserId: parsed.data.reportedUserId,
      source: 'automated_triage',
      category: parsed.data.category,
      details: `[Automated triage confidence=${parsed.data.confidence.toFixed(2)} - requires human review] ${parsed.data.summary}`,
    });

    // Immediate protective room interruption for high-confidence severe risk, pending human review
    if (
      parsed.data.confidence >= 0.9 &&
      (parsed.data.category === 'suspected_minor' ||
        parsed.data.category === 'non_consensual_sexual_content' ||
        parsed.data.category === 'self_harm_risk')
    ) {
      const sess = await repo.getSessionById(parsed.data.sessionId);
      if (sess && (sess.session.status === 'pending' || sess.session.status === 'active')) {
        await repo.endSessionAtomic(
          parsed.data.sessionId,
          `safety_triage_${parsed.data.category}`,
          'terminated_by_mod'
        );
        await videoService.deleteRoomSafely(sess.session.roomName);
        if (notifier) {
          await notifier.notifySessionEnded(parsed.data.sessionId, 'safety_intervention', true);
        }
      }
    }

    res.json({ received: true, reportId: report.id });
  });

  return router;
}

