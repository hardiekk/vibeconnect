'use client';

import { useEffect, useState } from 'react';
import { apiFetch, type HealthResponse } from '@/lib/api';
import { isSupabaseBrowserConfigured } from '@/lib/supabase';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';

export function ServiceReadinessBanner({
  requireService,
}: {
  requireService?: 'supabase' | 'livekit' | 'razorpay' | 'ageVerification';
}) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<HealthResponse>('/api/health', { requireAuth: false })
      .then((res) => setHealth(res))
      .catch(() => setApiError('Backend API is unreachable. Start @vibeconnect/api on port 4000.'));
  }, []);

  const supabaseBrowserOk = isSupabaseBrowserConfigured();

  if (apiError) {
    return (
      <Alert variant="warning" title="Backend API Unavailable">
        {apiError}
      </Alert>
    );
  }

  if (!health) return null;

  const r = health.readiness;
  const missing: string[] = [];
  if (!supabaseBrowserOk || !r.supabaseAuth) missing.push('Supabase Auth');
  if (!r.database) missing.push('PostgreSQL DATABASE_URL');
  if (!r.livekit) missing.push('LiveKit Cloud');
  if (!r.razorpay) missing.push('Razorpay Test Keys');
  if (!r.ageVerification) missing.push('Age Verification Provider');

  if (requireService) {
    const map: Record<string, boolean> = {
      supabase: supabaseBrowserOk && r.supabaseAuth,
      livekit: r.livekit,
      razorpay: r.razorpay,
      ageVerification: r.ageVerification,
    };
    if (!map[requireService]) {
      return (
        <Alert variant="warning" title="Service Configuration Required">
          <p>
            The <strong>{requireService}</strong> integration is not configured in environment
            variables. Dependent features are intentionally disabled until valid credentials are
            supplied (see <code>.env.example</code> and <code>docs/SETUP_AND_DEPLOYMENT.md</code>).
          </p>
        </Alert>
      );
    }
    return null;
  }

  if (missing.length === 0) return null;

  return (
    <Alert variant="info" title="Environment Configuration Status">
      <p className="mb-2">
        External integrations without credentials remain disabled (no simulated functionality):
      </p>
      <div className="flex flex-wrap gap-1.5">
        {missing.map((m) => (
          <Badge key={m} variant="warning">
            {m}: unconfigured
          </Badge>
        ))}
      </div>
    </Alert>
  );
}

