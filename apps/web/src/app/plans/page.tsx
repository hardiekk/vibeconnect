'use client';

import { Check, ShieldCheck, Sparkles } from 'lucide-react';
import Script from 'next/script';
import { useEffect, useState } from 'react';
import { ServiceReadinessBanner } from '@/components/layout/config-guard';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api';
import { formatPaiseInr } from '@/lib/utils';

interface Plan {
  id: string;
  code: 'FREE' | 'STARTER' | 'STANDARD' | 'EXTENDED' | 'MONTHLY';
  name: string;
  description: string;
  pricePaise: number;
  durationSeconds: number | null;
  validityDays: number | null;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

export default function PlansPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [razorpayConfigured, setRazorpayConfigured] = useState(false);
  const [isTestMode, setIsTestMode] = useState(true);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{
      plans: Plan[];
      razorpayConfigured: boolean;
      isTestMode: boolean;
    }>('/api/plans', { requireAuth: false })
      .then((res) => {
        setPlans(res.plans);
        setRazorpayConfigured(res.razorpayConfigured);
        setIsTestMode(res.isTestMode);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load plans'));
  }, []);

  async function handlePurchase(planCode: Plan['code']) {
    if (planCode === 'FREE') return;
    setError(null);
    setMessage(null);
    setLoadingPlan(planCode);

    try {
      const order = await apiFetch<{
        orderId: string;
        amountPaise: number;
        currency: 'INR';
        keyId: string;
        isTestMode: boolean;
        plan: Plan;
      }>('/api/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({ planCode }),
      });

      if (!window.Razorpay) {
        throw new Error('Razorpay Checkout script failed to load.');
      }

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        name: process.env.NEXT_PUBLIC_APP_NAME || 'VibeConnect',
        description: order.plan.name,
        order_id: order.orderId,
        theme: { color: '#14B8A6' },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            await apiFetch('/api/payments/verify', {
              method: 'POST',
              body: JSON.stringify({
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });
            setMessage(
              `${order.plan.name} verified and activated on your account. Premium time debits only during active connected sessions.`
            );
          } catch (verifyErr) {
            setError(
              verifyErr instanceof Error ? verifyErr.message : 'Payment verification failed.'
            );
          }
        },
      });
      rzp.open();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not initiate checkout.');
    } finally {
      setLoadingPlan(null);
    }
  }

  return (
    <div className="space-y-6">
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Premium Passes</h1>
          <p className="text-sm text-zinc-400">
            One-time INR passes with server-verified balances. No automatic renewal or hidden
            charges.
          </p>
        </div>
        <Badge variant={isTestMode ? 'warning' : 'accent'}>
          {razorpayConfigured
            ? isTestMode
              ? 'Razorpay Test Mode'
              : 'Razorpay Live'
            : 'Razorpay Unconfigured'}
        </Badge>
      </div>

      <ServiceReadinessBanner requireService="razorpay" />
      {error && <Alert variant="danger">{error}</Alert>}
      {message && <Alert variant="info">{message}</Alert>}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan) => (
          <Card
            key={plan.id}
            className={
              plan.code === 'STANDARD' || plan.code === 'MONTHLY'
                ? 'border-accent/50'
                : undefined
            }
          >
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>{plan.name}</CardTitle>
                <Badge variant={plan.code === 'FREE' ? 'neutral' : 'accent'}>
                  {plan.code}
                </Badge>
              </div>
              <div className="pt-2">
                <span className="font-mono text-3xl font-bold text-white">
                  {formatPaiseInr(plan.pricePaise)}
                </span>
                <span className="ml-1.5 text-xs text-zinc-400">
                  {plan.code === 'FREE'
                    ? 'always free'
                    : plan.validityDays
                      ? `/ ${plan.validityDays} days (one-time)`
                      : `/ ${Math.round((plan.durationSeconds ?? 0) / 60)} min`}
                </span>
              </div>
              <CardDescription className="pt-1">{plan.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ul className="space-y-2 text-xs text-zinc-300">
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-accent" />
                  {plan.code === 'FREE'
                    ? 'Random matching with verified adults'
                    : 'Optional language, country, interest & gender filters'}
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-accent" />
                  {plan.code === 'FREE'
                    ? 'Full block, report & SFU privacy protections'
                    : 'Time pauses while waiting in queue'}
                </li>
                {plan.code !== 'FREE' && (
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-accent" />
                    No auto-renewal; return to Free matching anytime
                  </li>
                )}
              </ul>

              {plan.code === 'FREE' ? (
                <Button variant="secondary" className="w-full" disabled>
                  Included by Default
                </Button>
              ) : (
                <Button
                  className="w-full"
                  disabled={!razorpayConfigured || loadingPlan === plan.code}
                  onClick={() => handlePurchase(plan.code)}
                >
                  <Sparkles className="h-4 w-4" />
                  {loadingPlan === plan.code
                    ? 'Creating Order...'
                    : `Buy ${plan.name} (${formatPaiseInr(plan.pricePaise)})`}
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-2 text-xs text-zinc-500">
        <ShieldCheck className="h-4 w-4 text-accent" />
        <span>
          Prices are retrieved and verified server-side in integer paise. Card and UPI credentials
          are never stored by VibeConnect.
        </span>
      </div>
    </div>
  );
}

