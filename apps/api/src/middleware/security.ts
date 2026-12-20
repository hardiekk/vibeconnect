import cors from 'cors';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type { AppConfig } from '../config/env.js';
import { logger } from '../utils/logger.js';

export function buildSecurityMiddleware(config: AppConfig) {
  const helmetMiddleware = helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'", ...config.allowedOrigins],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });

  const corsMiddleware = cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (config.allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('CORS origin denied'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Razorpay-Signature'],
  });

  const apiRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: config.nodeEnv === 'test' ? 1000 : 120,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const uid = req.auth?.userId;
      return uid ? `user:${uid}` : `ip:${req.ip ?? 'unknown'}`;
    },
    message: { error: 'Too many requests. Please slow down.' },
  });

  const sensitiveRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: config.nodeEnv === 'test' ? 500 : 25,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const uid = req.auth?.userId;
      return uid ? `sens:${uid}` : `sens_ip:${req.ip ?? 'unknown'}`;
    },
    message: { error: 'Rate limit exceeded for sensitive operation.' },
  });

  return {
    helmetMiddleware,
    corsMiddleware,
    apiRateLimiter,
    sensitiveRateLimiter,
  };
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  if (message === 'CORS origin denied') {
    res.status(403).json({ error: 'Origin not allowed' });
    return;
  }
  logger.error('Unhandled request error', { message });
  res.status(500).json({ error: 'Internal server error' });
}

