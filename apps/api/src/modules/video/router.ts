import { videoTokenRequestSchema } from '@vibeconnect/shared';
import { Router, type RequestHandler } from 'express';
import type { AppRepository } from '../../db/repository.js';
import { sha256Hex } from '../../utils/crypto.js';
import type { VideoService } from './service.js';

export interface SessionLifecycleNotifier {
  notifySessionEnded(sessionId: string, reason: string, byMod?: boolean): Promise<void>;
  notifySessionActivated(sessionId: string): Promise<void>;
}

export function createVideoRouter(
  repo: AppRepository,
  videoService: VideoService,
  requireAuth: RequestHandler,
  requireEligibleAdult: RequestHandler,
  notifier?: SessionLifecycleNotifier
) {
  const router = Router();

  router.post('/video/token', requireAuth, requireEligibleAdult, async (req, res) => {
    const parsed = videoTokenRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sessionId' });
      return;
    }

    const userId = req.auth!.userId;
    const found = await repo.getSessionById(parsed.data.sessionId);
    if (!found) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    const { session, members } = found;
    if (session.status !== 'pending' && session.status !== 'active') {
      res.status(403).json({ error: 'Session is no longer active' });
      return;
    }

    const member = members.find((m) => m.userId === userId && m.state === 'active');
    if (!member) {
      res.status(403).json({ error: 'Unauthorized: you are not a member of this private room' });
      return;
    }

    // Re-check blocks between session members before issuing token
    const partner = members.find((m) => m.userId !== userId);
    if (partner && (await repo.isBlockedPair(userId, partner.userId))) {
      res.status(403).json({ error: 'Blocked users cannot connect.' });
      return;
    }

    if (!videoService.isConfigured()) {
      res.status(503).json({
        error:
          'LiveKit Cloud is not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET.',
      });
      return;
    }

    const issued = await videoService.createRoomToken({
      roomName: session.roomName,
      userId,
      displayName: req.auth!.profile.displayName,
    });

    await repo.writeAuditLog({
      actorId: userId,
      actorRole: req.auth!.profile.role,
      action: 'video.token_issued',
      targetType: 'session',
      targetId: session.id,
      metadata: { mode: session.mode },
    });

    res.json({
      sessionId: session.id,
      roomName: session.roomName,
      ...issued,
    });
  });

  router.post('/webhooks/livekit', async (req, res) => {
    if (!videoService.isConfigured()) {
      res.status(503).json({ error: 'LiveKit is not configured.' });
      return;
    }

    const rawString = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    const authHeader = req.headers.authorization;

    let event;
    try {
      event = await videoService.verifyWebhook(rawString, authHeader);
    } catch {
      res.status(401).json({ error: 'Invalid LiveKit webhook signature' });
      return;
    }

    const eventId = event.id || sha256Hex(rawString);
    const dedup = await repo.recordWebhookEvent({
      provider: 'livekit',
      eventId,
      eventType: event.event,
      payloadHash: sha256Hex(rawString),
    });

    if (dedup.alreadyProcessed) {
      res.json({ received: true, deduplicated: true });
      return;
    }

    const roomName = event.room?.name;
    const participantIdentity = event.participant?.identity;

    if (roomName && participantIdentity) {
      const active = await repo.getActiveSessionForUser(participantIdentity);
      if (active && active.session.roomName === roomName) {
        if (event.event === 'participant_joined') {
          const updated = await repo.markSessionMediaJoined(
            active.session.id,
            participantIdentity
          );
          if (updated?.status === 'active' && notifier) {
            await notifier.notifySessionActivated(updated.id);
          }
        } else if (event.event === 'participant_left' || event.event === 'room_finished') {
          await repo.endSessionAtomic(active.session.id, `livekit_${event.event}`);
          if (notifier) {
            await notifier.notifySessionEnded(active.session.id, 'partner_disconnected');
          }
        }
      }
    }

    res.json({ received: true });
  });

  return router;
}

