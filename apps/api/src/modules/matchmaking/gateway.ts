import type { Server as HttpServer } from 'node:http';
import {
  matchPreferencesSchema,
  PREMIUM_LOW_TIME_WARNING_SECONDS,
} from '@vibeconnect/shared';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import type { AppConfig } from '../../config/env.js';
import type { AppRepository } from '../../db/repository.js';
import {
  isAccountEligibleForMatching,
  type TokenVerifier,
} from '../../middleware/auth.js';
import { logger } from '../../utils/logger.js';
import type { SessionLifecycleNotifier } from '../video/router.js';
import type { VideoService } from '../video/service.js';

interface AuthedSocket extends Socket {
  data: {
    userId: string;
    email: string;
  };
}

export class MatchmakingGateway implements SessionLifecycleNotifier {
  public readonly io: SocketIOServer;
  private readonly userSockets = new Map<string, Set<string>>();
  private readonly activePremiumSessions = new Set<string>();
  private readonly lowTimeWarned = new Set<string>();
  private billingTimer: NodeJS.Timeout | null = null;

  constructor(
    httpServer: HttpServer,
    private readonly config: AppConfig,
    private readonly repo: AppRepository,
    private readonly verifier: TokenVerifier,
    private readonly videoService: VideoService
  ) {
    this.io = new SocketIOServer(httpServer, {
      cors: {
        origin: (origin, cb) => {
          if (!origin || config.allowedOrigins.includes(origin)) {
            cb(null, true);
            return;
          }
          cb(new Error('WebSocket origin denied'));
        },
        credentials: true,
      },
      allowRequest: (req, cb) => {
        const origin = req.headers.origin;
        if (!origin || config.allowedOrigins.includes(origin)) {
          cb(null, true);
          return;
        }
        cb('Origin not allowed', false);
      },
    });

    this.setupAuthMiddleware();
    this.setupEventHandlers();
    this.startBillingTicker();
  }

  public getOnlineUserCount(): number {
    return this.userSockets.size;
  }

  public stop(): void {
    if (this.billingTimer) {
      clearInterval(this.billingTimer);
      this.billingTimer = null;
    }
    this.io.close();
  }

  private setupAuthMiddleware(): void {
    this.io.use(async (socket, next) => {
      try {
        const token =
          typeof socket.handshake.auth?.token === 'string'
            ? socket.handshake.auth.token
            : null;
        if (!token) {
          next(new Error('Authentication token required'));
          return;
        }

        const claims = await this.verifier.verifyAccessToken(token);
        if (!claims) {
          next(new Error('Invalid authentication token'));
          return;
        }

        let profile = await this.repo.getProfile(claims.userId);
        if (!profile) {
          profile = await this.repo.upsertProfile({
            id: claims.userId,
            email: claims.email,
            isDevApprovedTester: this.config.devApprovedTesterEmails.has(
              claims.email.toLowerCase()
            ),
          });
        }

        if (profile.accountStatus === 'banned') {
          next(new Error('Account is banned'));
          return;
        }

        socket.data.userId = claims.userId;
        socket.data.email = claims.email || profile.email;
        next();
      } catch {
        next(new Error('Socket authentication failed'));
      }
    });
  }

  private emitToUser(userId: string, event: string, payload: unknown): void {
    const sockets = this.userSockets.get(userId);
    if (!sockets) return;
    for (const sid of sockets) {
      this.io.to(sid).emit(event, payload);
    }
  }

  private setupEventHandlers(): void {
    this.io.on('connection', async (rawSocket: Socket) => {
      const socket = rawSocket as AuthedSocket;
      const userId = socket.data.userId;

      if (!this.userSockets.has(userId)) {
        this.userSockets.set(userId, new Set());
      }
      this.userSockets.get(userId)!.add(socket.id);

      // Sync active session or premium recovery state on reconnect
      const active = await this.repo.getActiveSessionForUser(userId);
      const summary = await this.repo.getActivePremiumSummary(userId);
      socket.emit('state:sync', {
        premium: summary,
        activeSession: active
          ? {
              sessionId: active.session.id,
              roomName: active.session.roomName,
              mode: active.session.mode,
              status: active.session.status,
            }
          : null,
      });

      socket.on('queue:join', async (rawPayload: unknown, ack?: (res: unknown) => void) => {
        try {
          const parsed = matchPreferencesSchema.safeParse(rawPayload ?? {});
          if (!parsed.success) {
            ack?.({ ok: false, error: 'Invalid matchmaking preferences' });
            return;
          }

          const profile = await this.repo.getProfile(userId);
          if (!profile) {
            ack?.({ ok: false, error: 'Profile not found' });
            return;
          }

          const eligibility = isAccountEligibleForMatching(profile, this.config);
          if (!eligibility.eligible) {
            ack?.({ ok: false, error: eligibility.reason ?? 'Account ineligible' });
            return;
          }

          // Prevent concurrent sessions across tabs
          const existingActive = await this.repo.getActiveSessionForUser(userId);
          if (existingActive) {
            ack?.({ ok: false, error: 'You already have an active video session.' });
            return;
          }

          const prefs = parsed.data;
          if (prefs.mode === 'premium') {
            const summaryNow = await this.repo.getActivePremiumSummary(userId);
            if (!summaryNow.hasPremiumAccess) {
              ack?.({
                ok: false,
                error: 'No active premium pass or remaining minutes. Switch to free matching or purchase a plan.',
              });
              return;
            }
          }

          await this.repo.cleanupStaleQueue(90_000);

          await this.repo.enqueueMatch({
            userId,
            socketId: socket.id,
            mode: prefs.mode,
            preferredLanguage: prefs.language ?? null,
            preferredCountry: prefs.country ?? null,
            preferredInterests: prefs.interests ?? [],
            genderPreference: prefs.genderPreference,
            userGender: profile.gender,
            userCountry: profile.country,
            userLanguage: profile.preferredLanguage,
          });

          ack?.({ ok: true, status: 'waiting' });
          socket.emit('queue:waiting', { mode: prefs.mode });

          await this.attemptMatch(userId);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to join queue';
          ack?.({ ok: false, error: msg });
        }
      });

      socket.on('queue:heartbeat', async () => {
        await this.repo.heartbeatQueue(userId, socket.id);
      });

      socket.on('queue:leave', async () => {
        await this.repo.cancelMatchQueue(userId);
        socket.emit('queue:left');
      });

      socket.on('session:media-ready', async (payload: { sessionId?: string }) => {
        if (!payload?.sessionId) return;
        const found = await this.repo.getSessionById(payload.sessionId);
        if (!found || !found.members.some((m) => m.userId === userId && m.state === 'active')) {
          return;
        }
        const updated = await this.repo.markSessionMediaJoined(payload.sessionId, userId);
        if (updated?.status === 'active') {
          await this.notifySessionActivated(updated.id);
        }
      });

      socket.on('session:next', async (payload: { sessionId?: string }) => {
        await this.handleLeaveSession(userId, payload?.sessionId, 'user_next');
      });

      socket.on('session:stop', async (payload: { sessionId?: string }) => {
        await this.repo.cancelMatchQueue(userId);
        await this.handleLeaveSession(userId, payload?.sessionId, 'user_stopped');
      });

      socket.on('disconnect', async () => {
        const set = this.userSockets.get(userId);
        if (set) {
          set.delete(socket.id);
          if (set.size === 0) {
            this.userSockets.delete(userId);
            await this.repo.cancelMatchQueue(userId);
            const activeSess = await this.repo.getActiveSessionForUser(userId);
            if (activeSess) {
              await this.handleLeaveSession(userId, activeSess.session.id, 'user_disconnected');
            }
          }
        }
      });
    });
  }

  private async attemptMatch(userId: string): Promise<void> {
    const reservation = await this.repo.tryFindAndReserveMatchAtomic(userId);
    if (!reservation) return;

    const { session, members } = reservation;
    const [m1, m2] = members;
    const [p1, p2] = await Promise.all([
      this.repo.getProfile(m1.userId),
      this.repo.getProfile(m2.userId),
    ]);

    if (!p1 || !p2) return;

    if (session.mode === 'premium') {
      this.activePremiumSessions.add(session.id);
    }

    // Never expose partner email or IP address
    this.emitToUser(m1.userId, 'match:found', {
      sessionId: session.id,
      roomName: session.roomName,
      mode: session.mode,
      partner: {
        id: p2.id,
        displayName: p2.displayName,
        country: p2.country,
        preferredLanguage: p2.preferredLanguage,
        interests: p2.interests,
      },
    });

    this.emitToUser(m2.userId, 'match:found', {
      sessionId: session.id,
      roomName: session.roomName,
      mode: session.mode,
      partner: {
        id: p1.id,
        displayName: p1.displayName,
        country: p1.country,
        preferredLanguage: p1.preferredLanguage,
        interests: p1.interests,
      },
    });

    logger.info('Match reserved', { sessionId: session.id, mode: session.mode });
  }

  private async handleLeaveSession(
    userId: string,
    sessionId: string | undefined,
    reason: string
  ): Promise<void> {
    const active = sessionId
      ? await this.repo.getSessionById(sessionId)
      : await this.repo.getActiveSessionForUser(userId);

    if (!active || !active.members.some((m) => m.userId === userId)) return;

    const ended = await this.repo.endSessionAtomic(active.session.id, reason);
    this.activePremiumSessions.delete(active.session.id);
    await this.videoService.deleteRoomSafely(active.session.roomName);

    if (ended) {
      for (const m of ended.members) {
        const summary = await this.repo.getActivePremiumSummary(m.userId);
        this.emitToUser(m.userId, 'session:ended', {
          sessionId: ended.session.id,
          reason,
          premium: summary,
        });
      }
    }
  }

  public async notifySessionActivated(sessionId: string): Promise<void> {
    const found = await this.repo.getSessionById(sessionId);
    if (!found) return;
    if (found.session.mode === 'premium') {
      this.activePremiumSessions.add(sessionId);
    }
    for (const m of found.members) {
      const summary = await this.repo.getActivePremiumSummary(m.userId);
      this.emitToUser(m.userId, 'session:activated', {
        sessionId,
        startedAt: found.session.startedAt,
        premium: summary,
      });
    }
  }

  public async notifySessionEnded(
    sessionId: string,
    reason: string,
    byMod = false
  ): Promise<void> {
    this.activePremiumSessions.delete(sessionId);
    const found = await this.repo.getSessionById(sessionId);
    if (!found) return;
    for (const m of found.members) {
      const summary = await this.repo.getActivePremiumSummary(m.userId);
      this.emitToUser(m.userId, 'session:ended', {
        sessionId,
        reason,
        terminatedByModerator: byMod,
        premium: summary,
      });
    }
  }

  public async processBillingTick(now = new Date()): Promise<void> {
    for (const sessionId of Array.from(this.activePremiumSessions)) {
      const result = await this.repo.debitActiveSessionTime(sessionId, now);
      for (const debited of result.debitedUsers) {
        this.emitToUser(debited.userId, 'premium:time-update', {
          sessionId,
          remainingSeconds: debited.remainingSeconds,
        });
        if (
          debited.remainingSeconds !== null &&
          debited.remainingSeconds > 0 &&
          debited.remainingSeconds <= PREMIUM_LOW_TIME_WARNING_SECONDS &&
          !this.lowTimeWarned.has(`${sessionId}:${debited.userId}`)
        ) {
          this.lowTimeWarned.add(`${sessionId}:${debited.userId}`);
          this.emitToUser(debited.userId, 'premium:low-time-warning', {
            remainingSeconds: debited.remainingSeconds,
          });
        }
        if (debited.expired) {
          this.emitToUser(debited.userId, 'premium:expired', {
            sessionId,
            message: 'Your premium time has expired. You may return to free random matching.',
          });
        }
      }

      if (result.shouldEndSession) {
        const ended = await this.repo.endSessionAtomic(sessionId, 'premium_time_expired');
        this.activePremiumSessions.delete(sessionId);
        if (ended) {
          await this.videoService.deleteRoomSafely(ended.session.roomName);
          await this.notifySessionEnded(sessionId, 'premium_time_expired');
        }
      }
    }
  }

  private startBillingTicker(): void {
    this.billingTimer = setInterval(() => {
      void this.processBillingTick();
    }, 5000);
    this.billingTimer.unref();
  }
}

