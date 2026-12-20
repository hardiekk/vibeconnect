import Razorpay from 'razorpay';
import type { AppConfig } from '../../config/env.js';
import type { AppRepository } from '../../db/repository.js';
import { hmacSha256Hex, timingSafeEqualHex } from '../../utils/crypto.js';

export interface RazorpayGateway {
  createOrder(params: {
    amountPaise: number;
    currency: 'INR';
    receipt: string;
    notes: Record<string, string>;
  }): Promise<{ id: string; amount: number; currency: string }>;
  fetchPayment(paymentId: string): Promise<{
    id: string;
    order_id: string;
    amount: number;
    currency: string;
    status: string;
  }>;
}

export class RealRazorpayGateway implements RazorpayGateway {
  private client: Razorpay;

  constructor(keyId: string, keySecret: string) {
    this.client = new Razorpay({ key_id: keyId, key_secret: keySecret });
  }

  async createOrder(params: {
    amountPaise: number;
    currency: 'INR';
    receipt: string;
    notes: Record<string, string>;
  }) {
    const order = await this.client.orders.create({
      amount: params.amountPaise,
      currency: params.currency,
      receipt: params.receipt,
      notes: params.notes,
    });
    return {
      id: order.id,
      amount: Number(order.amount),
      currency: String(order.currency),
    };
  }

  async fetchPayment(paymentId: string) {
    const p = await this.client.payments.fetch(paymentId);
    return {
      id: String(p.id),
      order_id: String(p.order_id),
      amount: Number(p.amount),
      currency: String(p.currency),
      status: String(p.status),
    };
  }
}

export class BillingService {
  constructor(
    private readonly config: AppConfig,
    private readonly repo: AppRepository,
    private readonly gateway: RazorpayGateway | null
  ) {}

  isConfigured(): boolean {
    return this.config.readiness.razorpay && this.gateway !== null;
  }

  isTestMode(): boolean {
    return this.config.readiness.razorpayMode !== 'live';
  }

  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean {
    if (!this.config.razorpayKeySecret) return false;
    const expected = hmacSha256Hex(this.config.razorpayKeySecret, `${orderId}|${paymentId}`);
    return timingSafeEqualHex(expected, signature);
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
    if (!this.config.razorpayWebhookSecret) return false;
    const expected = hmacSha256Hex(this.config.razorpayWebhookSecret, rawBody);
    return timingSafeEqualHex(expected, signatureHeader);
  }

  async createOrderForPlan(userId: string, planCode: 'STARTER' | 'STANDARD' | 'EXTENDED' | 'MONTHLY') {
    if (!this.isConfigured() || !this.gateway) {
      throw new Error('RAZORPAY_UNCONFIGURED');
    }

    if (this.config.razorpayLiveModeEnabled && this.config.razorpayKeyId.startsWith('rzp_test_')) {
      throw new Error('Live mode cannot be enabled with a Razorpay test key.');
    }

    const plan = await this.repo.getPlanByCode(planCode);
    if (!plan || !plan.isActive || plan.pricePaise <= 0) {
      throw new Error('Selected plan is unavailable.');
    }

    // Strictly use server-stored plan price in paise
    const order = await this.gateway.createOrder({
      amountPaise: plan.pricePaise,
      currency: 'INR',
      receipt: `vc_${plan.code}_${Date.now()}`,
      notes: {
        userId,
        planCode: plan.code,
      },
    });

    if (order.amount !== plan.pricePaise || order.currency !== 'INR') {
      throw new Error('Order amount mismatch from payment provider');
    }

    const payment = await this.repo.createPaymentOrder({
      userId,
      plan,
      razorpayOrderId: order.id,
      isTestMode: this.isTestMode(),
    });

    return {
      orderId: order.id,
      amountPaise: plan.pricePaise,
      currency: 'INR' as const,
      keyId: this.config.razorpayKeyId,
      isTestMode: this.isTestMode(),
      plan,
      paymentId: payment.id,
    };
  }

  async verifyAndFulfillCheckout(params: {
    userId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) {
    if (!this.isConfigured() || !this.gateway) {
      throw new Error('RAZORPAY_UNCONFIGURED');
    }

    const validSig = this.verifyCheckoutSignature(
      params.razorpayOrderId,
      params.razorpayPaymentId,
      params.razorpaySignature
    );
    if (!validSig) {
      throw new Error('INVALID_SIGNATURE');
    }

    const existingOrder = await this.repo.getPaymentByOrderId(params.razorpayOrderId);
    if (!existingOrder || existingOrder.userId !== params.userId) {
      throw new Error('ORDER_NOT_FOUND');
    }

    const providerPayment = await this.gateway.fetchPayment(params.razorpayPaymentId);
    if (
      providerPayment.order_id !== params.razorpayOrderId ||
      providerPayment.amount !== existingOrder.amountPaise ||
      providerPayment.currency !== 'INR' ||
      providerPayment.status !== 'captured'
    ) {
      throw new Error('PAYMENT_NOT_CAPTURED_OR_MISMATCH');
    }

    return this.repo.fulfillPaymentAtomic({
      razorpayOrderId: params.razorpayOrderId,
      razorpayPaymentId: params.razorpayPaymentId,
      amountPaise: providerPayment.amount,
      currency: providerPayment.currency,
      isTestMode: this.isTestMode(),
    });
  }
}

