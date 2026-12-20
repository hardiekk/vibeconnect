'use client';

import { ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ServiceReadinessBanner } from '@/components/layout/config-guard';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase';

export default function AuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [needsMfaFactorId, setNeedsMfaFactorId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const configured = isSupabaseBrowserConfigured();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);

    const sb = getSupabaseBrowserClient();
    if (!sb) {
      setError('Supabase Auth is not configured in NEXT_PUBLIC_SUPABASE_URL / ANON_KEY.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        const { error: signUpErr } = await sb.auth.signUp({ email, password });
        if (signUpErr) throw signUpErr;
        setMessage(
          'Account registered. Check your inbox to confirm your email, then complete adult age verification.'
        );
      } else {
        const { error: signInErr } = await sb.auth.signInWithPassword({ email, password });
        if (signInErr) throw signInErr;

        // Check if account has enrolled MFA factors (required for Admin / Moderator AAL2)
        const { data: factors } = await sb.auth.mfa.listFactors();
        const verifiedTotp = factors?.totp?.find((f) => f.status === 'verified');
        if (verifiedTotp) {
          setNeedsMfaFactorId(verifiedTotp.id);
          setMessage('Enter your 6-digit authenticator code to elevate session (AAL2).');
        } else {
          router.push('/verify');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyMfa(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabaseBrowserClient();
    if (!sb || !needsMfaFactorId) return;

    setLoading(true);
    setError(null);
    try {
      const challenge = await sb.auth.mfa.challenge({ factorId: needsMfaFactorId });
      if (challenge.error) throw challenge.error;
      const verify = await sb.auth.mfa.verify({
        factorId: needsMfaFactorId,
        challengeId: challenge.data.id,
        code: mfaCode.trim(),
      });
      if (verify.error) throw verify.error;
      router.push('/verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid MFA code');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <ServiceReadinessBanner requireService="supabase" />

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-accent">
            <ShieldCheck className="h-5 w-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">Supabase Auth</span>
          </div>
          <CardTitle>{mode === 'login' ? 'Sign in to VibeConnect' : 'Create an adult account'}</CardTitle>
          <CardDescription>
            Verified account authentication is required before entering video rooms.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-charcoal-950 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-1.5 text-sm font-medium transition-colors ${
                mode === 'login' ? 'bg-charcoal-800 text-white' : 'text-zinc-400'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-md py-1.5 text-sm font-medium transition-colors ${
                mode === 'register' ? 'bg-charcoal-800 text-white' : 'text-zinc-400'
              }`}
            >
              Register
            </button>
          </div>

          {error && <Alert variant="danger">{error}</Alert>}
          {message && <Alert variant="info">{message}</Alert>}

          {needsMfaFactorId ? (
            <form onSubmit={handleVerifyMfa} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="mfa-code" className="text-xs font-medium text-zinc-300">
                  Authenticator Code (6 digits)
                </label>
                <Input
                  id="mfa-code"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456"
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? 'Verifying MFA...' : 'Verify MFA & Continue'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="auth-email" className="text-xs font-medium text-zinc-300">
                  Email Address
                </label>
                <Input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="auth-password" className="text-xs font-medium text-zinc-300">
                  Password (min 8 characters)
                </label>
                <Input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  minLength={8}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading || !configured}>
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Sign in'
                    : 'Create Account'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

