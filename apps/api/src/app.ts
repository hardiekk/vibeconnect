import http from 'node:http';
import express, { type Request } from 'express';
import type { AppConfig } from './config/env.js';
import type { AppRepository } from './db/repository.js';
import {
  createAuthMiddleware,
  SupabaseTokenVerifier,
  type TokenVerifier,
} from './middleware/auth.js';
import { buildSecurityMiddleware, errorHandler } from './middleware/security.js';
import { createAdminRouter } from './modules/admin/router.js';
import { createBillingRouter } from './modules/billing/router.js';
import {
  BillingService,
  RealRazorpayGateway,
  type RazorpayGateway,
} from './modules/billing/service.js';
import { MatchmakingGateway } from './modules/matchmaking/gateway.js';
import { createProfileRouter } from './modules/profile/router.js';
import { createSafetyRouter } from './modules/safety/router.js';
import { createVerificationRouter } from './modules/verification/router.js';
import { createVideoRouter, type SessionLifecycleNotifier } from './modules/video/router.js';
import { VideoService } from './modules/video/service.js';

export interface AppDependencies {
  config: AppConfig;
  repo: AppRepository;
  tokenVerifier?: TokenVerifier;
  razorpayGateway?: RazorpayGateway | null;
  withSocketGateway?: boolean;
}

export function createAppBundle(deps: AppDependencies) {
  const { config, repo } = deps;
  const app = express();
  const httpServer = http.createServer(app);

  app.set('trust proxy', 1);

  const security = buildSecurityMiddleware(config);
  app.use(security.helmetMiddleware);
  app.use(security.corsMiddleware);

  // Preserve raw body for cryptographic webhook signature verification
  app.use(
    express.json({
      limit: '256kb',
      verify: (req: Request, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  app.use(security.apiRateLimiter);

  const tokenVerifier = deps.tokenVerifier ?? new SupabaseTokenVerifier(config);
  const videoService = new VideoService(config);

  const gatewayClient: RazorpayGateway | null =
    deps.razorpayGateway !== undefined
      ? deps.razorpayGateway
      : config.readiness.razorpay
        ? new RealRazorpayGateway(config.razorpayKeyId, config.razorpayKeySecret)
        : null;

  const billingService = new BillingService(config, repo, gatewayClient);

  const matchmakingGateway =
    deps.withSocketGateway === false
      ? null
      : new MatchmakingGateway(httpServer, config, repo, tokenVerifier, videoService);

  const notifier: SessionLifecycleNotifier | undefined = matchmakingGateway ?? undefined;
  const { requireAuth, requireEligibleAdult, requireAdminMfa } = createAuthMiddleware(
    config,
    repo,
    tokenVerifier
  );

  app.get('/', (_req, res) => {
    res.json({
      name: config.appName,
      service: 'api',
      status: 'ok',
      healthEndpoint: '/api/health',
      readiness: config.readiness,
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      appName: config.appName,
      readiness: config.readiness,
      timestampUtc: new Date().toISOString(),
    });
  });

  app.use('/api/profile', requireAuth, createProfileRouter(config, repo));
  app.use(
    '/api/verification',
    security.sensitiveRateLimiter,
    createVerificationRouter(config, repo, requireAuth)
  );
  app.use('/api', createBillingRouter(repo, billingService, requireAuth));
  app.use(
    '/api',
    createVideoRouter(repo, videoService, requireAuth, requireEligibleAdult, notifier)
  );
  app.use('/api', createSafetyRouter(config, repo, requireAuth, videoService, notifier));
  app.use(
    '/api/admin',
    createAdminRouter(
      config,
      repo,
      requireAuth,
      requireAdminMfa,
      videoService,
      notifier,
      () => matchmakingGateway?.getOnlineUserCount() ?? 0
    )
  );

  app.use(errorHandler);

  return {
    app,
    httpServer,
    matchmakingGateway,
    videoService,
    billingService,
  };
}

