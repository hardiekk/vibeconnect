import { profileUpdateSchema } from '@vibeconnect/shared';
import { Router } from 'express';
import type { AppConfig } from '../../config/env.js';
import type { AppRepository } from '../../db/repository.js';
import { isAccountEligibleForMatching } from '../../middleware/auth.js';

export function createProfileRouter(config: AppConfig, repo: AppRepository) {
  const router = Router();

  router.get('/', async (req, res) => {
    const auth = req.auth!;
    const summary = await repo.getActivePremiumSummary(auth.userId);
    const eligibility = isAccountEligibleForMatching(auth.profile, config);

    res.json({
      profile: {
        id: auth.profile.id,
        email: auth.profile.email,
        displayName: auth.profile.displayName,
        role: auth.profile.role,
        accountStatus: auth.profile.accountStatus,
        suspendedUntil: auth.profile.suspendedUntil,
        verificationStatus: auth.profile.verificationStatus,
        acceptedGuidelinesAt: auth.profile.acceptedGuidelinesAt,
        gender: auth.profile.gender,
        country: auth.profile.country,
        preferredLanguage: auth.profile.preferredLanguage,
        interests: auth.profile.interests,
        isDevApprovedTester:
          auth.profile.isDevApprovedTester ||
          config.devApprovedTesterEmails.has(auth.profile.email.toLowerCase()),
      },
      eligibility,
      premium: summary,
    });
  });

  router.patch('/', async (req, res) => {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update payload', issues: parsed.error.issues });
      return;
    }

    const data = parsed.data;
    const updated = await repo.updateProfile(req.auth!.userId, {
      ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
      ...(data.gender !== undefined ? { gender: data.gender } : {}),
      ...(data.country !== undefined ? { country: data.country } : {}),
      ...(data.preferredLanguage !== undefined ? { preferredLanguage: data.preferredLanguage } : {}),
      ...(data.interests !== undefined ? { interests: data.interests } : {}),
      ...(data.acceptedGuidelines === true
        ? { acceptedGuidelinesAt: req.auth!.profile.acceptedGuidelinesAt ?? new Date().toISOString() }
        : {}),
    });

    res.json({ profile: updated });
  });

  return router;
}

