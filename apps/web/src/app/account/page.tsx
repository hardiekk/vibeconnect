'use client';

import {
  GENDER_OPTIONS,
  SUPPORTED_COUNTRIES,
  SUPPORTED_LANGUAGES,
  type GenderOption,
} from '@vibeconnect/shared';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { formatDuration, formatPaiseInr } from '@/lib/utils';

interface Entitlement {
  id: string;
  planCode: string;
  kind: string;
  remainingSeconds: number | null;
  expiresAt: string | null;
  status: string;
}

interface Payment {
  id: string;
  planCode: string;
  razorpayOrderId: string;
  amountPaise: number;
  status: string;
  isTestMode: boolean;
  createdAt: string;
}

interface Appeal {
  id: string;
  reason: string;
  status: string;
  decisionNote: string | null;
  createdAt: string;
}

export default function AccountPage() {
  const [displayName, setDisplayName] = useState('');
  const [gender, setGender] = useState<GenderOption>('prefer_not_to_say');
  const [country, setCountry] = useState('IN');
  const [preferredLanguage, setPreferredLanguage] = useState('en');
  const [interests, setInterests] = useState('');
  const [accountStatus, setAccountStatus] = useState('active');
  const [verificationStatus, setVerificationStatus] = useState('unverified');

  const [entitlements, setEntitlements] = useState<Entitlement[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [appealReason, setAppealReason] = useState('');

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    try {
      const [pRes, eRes, aRes] = await Promise.all([
        apiFetch<{
          profile: {
            displayName: string;
            gender: GenderOption;
            country: string;
            preferredLanguage: string;
            interests: string[];
            accountStatus: string;
            verificationStatus: string;
          };
        }>('/api/profile'),
        apiFetch<{ entitlements: Entitlement[]; payments: Payment[] }>('/api/entitlements'),
        apiFetch<{ appeals: Appeal[] }>('/api/appeals'),
      ]);

      setDisplayName(pRes.profile.displayName);
      setGender(pRes.profile.gender);
      setCountry(pRes.profile.country);
      setPreferredLanguage(pRes.profile.preferredLanguage);
      setInterests(pRes.profile.interests.join(', '));
      setAccountStatus(pRes.profile.accountStatus);
      setVerificationStatus(pRes.profile.verificationStatus);
      setEntitlements(eRes.entitlements);
      setPayments(eRes.payments);
      setAppeals(aRes.appeals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in to manage your account.');
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          gender,
          country,
          preferredLanguage,
          interests: interests
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 8),
        }),
      });
      setMessage('Profile settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    }
  }

  async function handleSubmitAppeal(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/appeals', {
        method: 'POST',
        body: JSON.stringify({ reason: appealReason }),
      });
      setAppealReason('');
      setMessage('Appeal submitted for human moderation review.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit appeal.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Account & Payment History</h1>
        <p className="text-sm text-zinc-400">
          Manage your matching profile, view active premium passes, and review payment receipts.
        </p>
      </div>

      {error && <Alert variant="danger">{error}</Alert>}
      {message && <Alert variant="info">{message}</Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Profile Preferences</CardTitle>
              <div className="flex gap-2">
                <Badge variant={accountStatus === 'active' ? 'accent' : 'danger'}>
                  {accountStatus}
                </Badge>
                <Badge variant={verificationStatus === 'verified' ? 'accent' : 'warning'}>
                  {verificationStatus}
                </Badge>
              </div>
            </div>
            <CardDescription>Only non-PII matching attributes are shown to partners.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="acc-name" className="text-xs font-medium text-zinc-300">
                  Display Name
                </label>
                <Input
                  id="acc-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  minLength={2}
                  maxLength={32}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label htmlFor="acc-gender" className="text-xs font-medium text-zinc-300">
                    Gender
                  </label>
                  <Select
                    id="acc-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value as GenderOption)}
                  >
                    {GENDER_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="acc-country" className="text-xs font-medium text-zinc-300">
                    Country
                  </label>
                  <Select
                    id="acc-country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                  >
                    {SUPPORTED_COUNTRIES.filter((c) => c !== 'ANY').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="acc-lang" className="text-xs font-medium text-zinc-300">
                    Language
                  </label>
                  <Select
                    id="acc-lang"
                    value={preferredLanguage}
                    onChange={(e) => setPreferredLanguage(e.target.value)}
                  >
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l.toUpperCase()}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="acc-interests" className="text-xs font-medium text-zinc-300">
                  Interests
                </label>
                <Input
                  id="acc-interests"
                  value={interests}
                  onChange={(e) => setInterests(e.target.value)}
                  placeholder="cinema, design, coffee"
                />
              </div>

              <Button type="submit">Save Profile</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Premium Entitlements</CardTitle>
            <CardDescription>Server-managed remaining time and pass validity.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {entitlements.length === 0 ? (
              <p className="text-sm text-zinc-400">No premium passes purchased yet.</p>
            ) : (
              entitlements.map((e) => (
                <div
                  key={e.id}
                  className="flex items-center justify-between rounded-lg border border-charcoal-800 bg-charcoal-950 p-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-white">{e.planCode}</p>
                    <p className="text-xs text-zinc-400">
                      {e.kind === 'monthly_pass'
                        ? `Expires ${e.expiresAt ? new Date(e.expiresAt).toLocaleDateString() : 'N/A'}`
                        : `Remaining: ${formatDuration(e.remainingSeconds)}`}
                    </p>
                  </div>
                  <Badge variant={e.status === 'active' ? 'accent' : 'neutral'}>{e.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Payment History</CardTitle>
          <CardDescription>Verified Razorpay transactions (INR).</CardDescription>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="text-sm text-zinc-400">No payment records found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-charcoal-800 text-xs text-zinc-400">
                  <tr>
                    <th className="py-2 pr-4">Plan</th>
                    <th className="py-2 pr-4">Amount</th>
                    <th className="py-2 pr-4">Order ID</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-charcoal-800/70">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-4 font-medium">{p.planCode}</td>
                      <td className="py-2.5 pr-4 font-mono">{formatPaiseInr(p.amountPaise)}</td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-zinc-400">
                        {p.razorpayOrderId}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge variant={p.status === 'captured' ? 'accent' : 'neutral'}>
                          {p.status}
                          {p.isTestMode ? ' (test)' : ''}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-xs text-zinc-400">
                        {new Date(p.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Moderation Appeals</CardTitle>
          <CardDescription>
            If your account was suspended or banned, submit an appeal for human review.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleSubmitAppeal} className="space-y-3">
            <Textarea
              required
              minLength={10}
              value={appealReason}
              onChange={(e) => setAppealReason(e.target.value)}
              placeholder="Explain why your moderation action should be reviewed..."
            />
            <Button type="submit" variant="secondary">
              Submit Appeal
            </Button>
          </form>
          {appeals.map((a) => (
            <div
              key={a.id}
              className="rounded-lg border border-charcoal-800 bg-charcoal-950 p-3 text-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-400">
                  {new Date(a.createdAt).toLocaleString()}
                </span>
                <Badge variant={a.status === 'approved' ? 'accent' : 'neutral'}>{a.status}</Badge>
              </div>
              <p className="mt-1.5 text-zinc-200">{a.reason}</p>
              {a.decisionNote && (
                <p className="mt-1 text-xs text-zinc-400">Moderator note: {a.decisionNote}</p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

