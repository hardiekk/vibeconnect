import { adminModerationSchema, adminPlanUpdateSchema } from '@vibeconnect/shared';
import { Router, type RequestHandler } from 'express';
import type { AppConfig } from '../../config/env.js';
import type { AppRepository } from '../../db/repository.js';
import type { SessionLifecycleNotifier } from '../video/router.js';
import type { VideoService } from '../video/service.js';

export function createAdminRouter(
  config: AppConfig,
  repo: AppRepository,
  requireAuth: RequestHandler,
  requireAdminMfa: RequestHandler,
  videoService: VideoService,
  notifier?: SessionLifecycleNotifier,
  getOnlineCount?: () => number
) {
  const router = Router();
  router.use(requireAuth, requireAdminMfa);

  router.get('/metrics', async (_req, res) => {
    const dbMetrics = await repo.getAdminMetrics();
    res.json({
      metrics: {
        ...dbMetrics,
        onlineUsers: getOnlineCount ? getOnlineCount() : 0,
      },
      systemHealth: {
        status: 'ok',
        readiness: config.readiness,
        timestampUtc: new Date().toISOString(),
      },
    });
  });

  router.get('/reports', async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const [reports, appeals] = await Promise.all([
      repo.listReports(status),
      repo.listAppeals(),
    ]);
    res.json({ reports, appeals });
  });

  router.post('/moderation', async (req, res) => {
    const parsed = adminModerationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid moderation action payload', issues: parsed.error.issues });
      return;
    }

    const input = parsed.data;
    let sessionRoomName: string | null = null;
    let affectedSessionId: string | null = input.sessionId ?? null;
    if (input.sessionId) {
      const s = await repo.getSessionById(input.sessionId);
      sessionRoomName = s?.session.roomName ?? null;
    } else if (
      (input.action === 'suspend_user' || input.action === 'ban_user') &&
      input.targetUserId
    ) {
      const active = await repo.getActiveSessionForUser(input.targetUserId);
      sessionRoomName = active?.session.roomName ?? null;
      affectedSessionId = active?.session.id ?? null;
    }

    const result = await repo.executeAdminModeration({
      adminId: req.auth!.userId,
      ...input,
    });

    if (sessionRoomName) {
      await videoService.deleteRoomSafely(sessionRoomName);
    }

    if (affectedSessionId && notifier) {
      await notifier.notifySessionEnded(
        affectedSessionId,
        input.sessionId ? 'terminated_by_moderator' : 'account_moderated',
        true
      );
    }

    res.json(result);
  });

  router.patch('/plans', async (req, res) => {
    const parsed = adminPlanUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid plan update payload', issues: parsed.error.issues });
      return;
    }
    const updated = await repo.updatePlan({
      code: parsed.data.planCode,
      pricePaise: parsed.data.pricePaise,
      durationSeconds: parsed.data.durationSeconds,
      isActive: parsed.data.isActive,
    });
    if (!updated) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }
    await repo.writeAuditLog({
      actorId: req.auth!.userId,
      actorRole: req.auth!.profile.role,
      action: 'admin.plan_updated',
      targetType: 'plan',
      targetId: updated.code,
      metadata: {
        pricePaise: updated.pricePaise,
        durationSeconds: updated.durationSeconds,
        isActive: updated.isActive,
      },
    });
    res.json({ plan: updated });
  });

  return router;
}
