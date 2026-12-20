import { createOrderSchema, verifyPaymentSchema } from '@vibeconnect/shared';
import { Router, type RequestHandler } from 'express';
import type { AppRepository } from '../../db/repository.js';
import { sha256Hex } from '../../utils/crypto.js';
import { BillingService } from './service.js';

export function createBillingRouter(
  repo: AppRepository,
  billing: BillingService,
  requireAuth: RequestHandler
) {
  const router = Router();

  router.get('/plans', async (_req, res) => {
    const plans = await repo.getPlans(false);
    res.json({
      plans,
      razorpayConfigured: billing.isConfigured(),
      isTestMode: billing.isTestMode(),
    });
  });

  router.get('/entitlements', requireAuth, async (req, res) => {
    const userId = req.auth!.userId;
    const [summary, entitlements, payments] = await Promise.all([
      repo.getActivePremiumSummary(userId),
      repo.listUserEntitlements(userId),
      repo.listUserPayments(userId),
    ]);
    res.json({ summary, entitlements, payments });
  });

  router.post('/payments/create-order', requireAuth, async (req, res) => {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid plan selection', issues: parsed.error.issues });
      return;
    }

    if (req.auth!.profile.accountStatus !== 'active') {
      res.status(403).json({ error: 'Suspended or banned accounts cannot purchase plans.' });
      return;
    }

    try {
      const order = await billing.createOrderForPlan(
        req.auth!.userId,
        parsed.data.planCode as 'STARTER' | 'STANDARD' | 'EXTENDED' | 'MONTHLY'
      );
      await repo.writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.profile.role,
        action: 'payment.order_created',
        targetType: 'payment',
        targetId: order.paymentId,
        metadata: { planCode: parsed.data.planCode, amountPaise: order.amountPaise },
      });
      res.status(201).json(order);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Order creation failed';
      if (msg === 'RAZORPAY_UNCONFIGURED') {
        res.status(503).json({
          error:
            'Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in test mode to enable checkout.',
        });
        return;
      }
      res.status(400).json({ error: msg });
    }
  });

  router.post('/payments/verify', requireAuth, async (req, res) => {
    const parsed = verifyPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment verification payload' });
      return;
    }

    try {
      const result = await billing.verifyAndFulfillCheckout({
        userId: req.auth!.userId,
        ...parsed.data,
      });
      await repo.writeAuditLog({
        actorId: req.auth!.userId,
        actorRole: req.auth!.profile.role,
        action: 'payment.verified_and_fulfilled',
        targetType: 'payment',
        targetId: result.payment.id,
        metadata: {
          planCode: result.payment.planCode,
          alreadyFulfilled: result.alreadyFulfilled,
        },
      });
      const summary = await repo.getActivePremiumSummary(req.auth!.userId);
      res.json({
        verified: true,
        alreadyFulfilled: result.alreadyFulfilled,
        entitlement: result.entitlement,
        summary,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification failed';
      if (msg === 'INVALID_SIGNATURE') {
        res.status(400).json({ error: 'Forged or invalid payment signature rejected.' });
        return;
      }
      if (msg === 'ORDER_NOT_FOUND') {
        res.status(404).json({ error: 'Order not found for current user.' });
        return;
      }
      res.status(400).json({ error: 'Payment could not be verified.' });
    }
  });

  router.post('/webhooks/razorpay', async (req, res) => {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const sig = String(req.headers['x-razorpay-signature'] ?? '');

    if (!billing.verifyWebhookSignature(rawBody, sig)) {
      res.status(401).json({ error: 'Invalid Razorpay webhook signature' });
      return;
    }

    const body = req.body as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            currency?: string;
            status?: string;
            error_description?: string;
          };
        };
        refund?: {
          entity?: {
            payment_id?: string;
          };
        };
      };
    };

    const eventType = body.event ?? 'unknown';
    const paymentEntity = body.payload?.payment?.entity;
    const eventId =
      String(req.headers['x-razorpay-event-id'] ?? '') ||
      `${eventType}:${paymentEntity?.id ?? sha256Hex(rawBody).slice(0, 16)}`;

    const dedup = await repo.recordWebhookEvent({
      provider: 'razorpay',
      eventId,
      eventType,
      payloadHash: sha256Hex(rawBody),
    });

    if (dedup.alreadyProcessed) {
      res.json({ received: true, deduplicated: true });
      return;
    }

    if (eventType === 'payment.captured' && paymentEntity?.order_id && paymentEntity.id) {
      if (paymentEntity.status === 'captured') {
        try {
          await repo.fulfillPaymentAtomic({
            razorpayOrderId: paymentEntity.order_id,
            razorpayPaymentId: paymentEntity.id,
            amountPaise: Number(paymentEntity.amount ?? 0),
            currency: String(paymentEntity.currency ?? 'INR'),
            isTestMode: billing.isTestMode(),
          });
        } catch {
          res.status(400).json({ error: 'Order fulfillment validation failed' });
          return;
        }
      }
    } else if (eventType === 'payment.failed' && paymentEntity?.order_id) {
      await repo.markPaymentFailed(
        paymentEntity.order_id,
        paymentEntity.error_description ?? 'Payment failed'
      );
    } else if (eventType === 'refund.processed' && paymentEntity?.order_id) {
      await repo.markPaymentRefunded(paymentEntity.order_id);
    }

    res.json({ received: true });
  });

  return router;
}

