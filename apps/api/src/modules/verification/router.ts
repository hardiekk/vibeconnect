import crypto from 'node:crypto';
import { verificationStartSchema, verificationWebhookSchema } from '@vibeconnect/shared';
import { Router, type RequestHandler } from 'express';
import type { AppConfig } from '../../config/env.js';
import type { AppRepository } from '../../db/repository.js';
import { hmacSha256Hex, sha256Hex, timingSafeEqualHex } from '../../utils/crypto.js';

export function createVerificationRouter(
  config: AppConfig,
  repo: AppRepository,
  requireAuth: RequestHandler
) {
  const router = Router();

  router.post('/start', requireAuth, async (req, res) => {
    const parsed = verificationStartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification request', issues: parsed.error.issues });
      return;
    }

    const auth = req.auth!;
    if (auth.profile.accountStatus === 'banned') {
      res.status(403).json({ error: 'Banned accounts cannot initiate verification.' });
      return;
    }
    if (auth.profile.verificationStatus === 'underage') {
      res.status(403).json({ error: 'Accounts marked underage cannot re-verify.' });
      return;
    }

    if (!config.readiness.ageVerification) {
      res.status(503).json({
        error:
          'Adult age assurance provider is not configured. Configure AGE_VERIFICATION_PROVIDER, AGE_VERIFICATION_API_KEY, and AGE_VERIFICATION_WEBHOOK_SECRET. Development access is restricted to approved adult testers.',
        configured: false,
      });
      return;
    }

    const referenceId = `ver_${crypto.randomUUID()}`;
    const record = await repo.createAgeVerification({
      userId: auth.userId,
      provider: config.ageVerificationProvider,
      providerReferenceId: referenceId,
      assuranceLevel: 'id_liveness',
      status: 'pending',
      metadata: {
        confirmedAdultDeclaration: true,
        acceptedPrivacyNotice: true,
      },
    });

    await repo.writeAuditLog({
      actorId: auth.userId,
      actorRole: auth.profile.role,
      action: 'verification.started',
      targetType: 'age_verification',
      targetId: record.id,
      metadata: { provider: config.ageVerificationProvider },
    });

    res.status(201).json({
      verificationId: record.id,
      referenceId: record.providerReferenceId,
      provider: record.provider,
      status: record.status,
      verificationUrl: config.ageVerificationStartUrl
        ? `${config.ageVerificationStartUrl}?ref=${encodeURIComponent(referenceId)}`
        : null,
    });
  });

  // Signed webhook from trusted age-assurance provider (NEVER raw identity docs stored)
  router.post('/webhook', async (req, res) => {
    if (!config.ageVerificationWebhookSecret) {
      res.status(503).json({ error: 'Age verification webhook secret is not configured.' });
      return;
    }

    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const sigHeader = String(req.headers['x-verification-signature'] ?? '');
    const expectedSig = hmacSha256Hex(config.ageVerificationWebhookSecret, rawBody);

    if (!timingSafeEqualHex(expectedSig, sigHeader)) {
      res.status(401).json({ error: 'Invalid verification webhook signature' });
      return;
    }

    const parsed = verificationWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification webhook payload' });
      return;
    }

    const { providerEventId, referenceId, userId, outcome, assuranceLevel } = parsed.data;
    const dedup = await repo.recordWebhookEvent({
      provider: 'age_verification',
      eventId: providerEventId,
      eventType: `verification.${outcome}`,
      payloadHash: sha256Hex(rawBody),
    });

    if (dedup.alreadyProcessed) {
      res.json({ received: true, deduplicated: true });
      return;
    }

    const updated = await repo.completeAgeVerification({
      userId,
      providerReferenceId: referenceId,
      outcome,
      assuranceLevel,
    });

    if (!updated) {
      res.status(404).json({ error: 'Verification reference not found' });
      return;
    }

    await repo.writeAuditLog({
      actorId: null,
      actorRole: 'provider_webhook',
      action: `verification.${outcome}`,
      targetType: 'user',
      targetId: userId,
      metadata: { assuranceLevel, provider: updated.provider },
    });

    res.json({ received: true, status: updated.status });
  });

  return router;
}

