'use client';

import { CheckCircle2, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ServiceReadinessBanner } from '@/components/layout/config-guard';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api';

interface ProfileResponse {
  profile: {
    id: string;
    email: string;
    verificationStatus: string;
    acceptedGuidelinesAt: string | null;
    isDevApprovedTester: boolean;
  };
  eligibility: { eligible: boolean; reason?: string };
}

export default function VerifyPage() {
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [confirmedAdult, setConfirmedAdult] = useState(false);
  const [acceptedGuidelines, setAcceptedGuidelines] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadProfile() {
    try {
      const res = await apiFetch<ProfileResponse>('/api/profile');
      setData(res);
      if (res.profile.acceptedGuidelinesAt) setAcceptedGuidelines(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in to view verification status.');
    }
  }

  useEffect(() => {
    void loadProfile();
  }, []);

  async function handleAcceptGuidelines() {
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ acceptedGuidelines: true }),
      });
      setStatusMsg('Community guidelines and safety moderation disclosure recorded.');
      await loadProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update guidelines consent.');
    } finally {
      setLoading(false);
    }
  }

  async function handleStartVerification() {
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{
        referenceId: string;
        provider: string;
        verificationUrl: string | null;
      }>('/api/verification/start', {
        method: 'POST',
        body: JSON.stringify({
          confirmedAdultDeclaration: true,
          acceptedPrivacyNotice: true,
        }),
      });
      setStatusMsg(
        `Age assurance session started (provider: ${res.provider}, ref: ${res.referenceId}).`
      );
      if (res.verificationUrl) {
        window.open(res.verificationUrl, '_blank', 'noopener,noreferrer');
      }
      await loadProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start age verification.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <ServiceReadinessBanner requireService="ageVerification" />

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Adult Age Assurance & Safety Consent</CardTitle>
            {data && (
              <Badge
                variant={
                  data.profile.verificationStatus === 'verified'
                    ? 'accent'
                    : data.profile.verificationStatus === 'underage'
                      ? 'danger'
                      : 'warning'
                }
              >
                {data.profile.verificationStatus}
              </Badge>
            )}
          </div>
          <CardDescription>
            VibeConnect does not rely on a date-of-birth checkbox alone. Only verified adults (and
            approved adult testers in pre-launch mode) can enter video matching.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {error && <Alert variant="danger">{error}</Alert>}
          {statusMsg && <Alert variant="info">{statusMsg}</Alert>}

          {data && (
            <div className="rounded-lg border border-charcoal-800 bg-charcoal-950 p-4 text-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Account Eligibility</span>
                <span className={data.eligibility.eligible ? 'text-accent font-medium' : 'text-amber-300'}>
                  {data.eligibility.eligible ? 'Eligible for matching' : data.eligibility.reason}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Dev Adult Tester Gate</span>
                <span>{data.profile.isDevApprovedTester ? 'Approved tester' : 'Not on tester allowlist'}</span>
              </div>
            </div>
          )}

          <div className="space-y-3 rounded-lg border border-charcoal-800 bg-charcoal-950 p-4 text-sm">
            <p className="font-medium text-zinc-200">1. Community Guidelines & Moderation Disclosure</p>
            <p className="text-zinc-400">
              Calls are never permanently recorded, and media routes through LiveKit SFU without
              exposing IP addresses. Safety triage and human moderation review are active for abuse
              and suspected underage violations.
            </p>
            <label className="flex items-start gap-2.5 cursor-pointer text-zinc-200">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-teal-500"
                checked={acceptedGuidelines}
                onChange={(e) => setAcceptedGuidelines(e.target.checked)}
              />
              <span>
                I accept the{' '}
                <Link href="/safety" className="text-accent underline">
                  Safety & Privacy Policy
                </Link>{' '}
                and consent to active safety moderation disclosures.
              </span>
            </label>
            <Button
              variant="secondary"
              size="sm"
              disabled={!acceptedGuidelines || loading}
              onClick={handleAcceptGuidelines}
            >
              <CheckCircle2 className="h-4 w-4" />
              Save Guidelines Consent
            </Button>
          </div>

          <div className="space-y-3 rounded-lg border border-charcoal-800 bg-charcoal-950 p-4 text-sm">
            <p className="font-medium text-zinc-200">2. Third-Party Age Assurance</p>
            <p className="text-zinc-400">
              Only the verification outcome and provider reference ID are stored. Raw identity
              documents are never saved on VibeConnect servers.
            </p>
            <label className="flex items-start gap-2.5 cursor-pointer text-zinc-200">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-teal-500"
                checked={confirmedAdult}
                onChange={(e) => setConfirmedAdult(e.target.checked)}
              />
              <span>
                I confirm I am at least 18 years old and consent to third-party age verification.
              </span>
            </label>
            <Button
              disabled={!confirmedAdult || !acceptedGuidelines || loading}
              onClick={handleStartVerification}
            >
              <ShieldAlert className="h-4 w-4" />
              Start Age Verification
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

