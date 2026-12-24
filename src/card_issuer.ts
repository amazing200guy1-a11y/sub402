import { randomBytes } from 'node:crypto';
import { sha256Hex } from './stellar_client.js';

export type CardStatus = 'ACTIVE_SINGLE_USE' | 'BURNED_AFTER_CHARGE' | 'VOIDED_ON_FAILURE';

export interface BurnerCard {
  cardId: string;
  last4: string;
  lockedMerchantId: string;
  exactAmountCents: number;
  currency: 'USD';
  status: CardStatus;
  createdAt: string;
  burnedAt?: string;
}

export interface CheckoutReceipt {
  receiptId: string;
  escrowId: string;
  merchantId: string;
  merchantName: string;
  amountCents: number;
  cardLast4: string;
  cardStatus: CardStatus;
  mode: 'STRIPE_TEST_LIVE' | 'STRIPE_TEST_SANDBOX_SIM';
  stripeReceiptUrl: string;
  receiptHashHex: string;
  settled: boolean;
  failureReason?: string;
}

export interface SubscriptionCatalogItem {
  merchantId: string;
  name: string;
  plan: string;
  amountCents: number;
  billingCycle: string;
  category: string;
}

export const SUBSCRIPTION_CATALOG: SubscriptionCatalogItem[] = [
  {
    merchantId: 'openai_chatgpt_plus',
    name: 'ChatGPT Plus',
    plan: 'Monthly Pro Seat',
    amountCents: 2000,
    billingCycle: '30d (Burned After 1st Charge)',
    category: 'AI Productivity',
  },
  {
    merchantId: 'netflix_standard',
    name: 'Netflix Standard',
    plan: 'HD Streaming',
    amountCents: 1549,
    billingCycle: '30d (Burned After 1st Charge)',
    category: 'Media',
  },
  {
    merchantId: 'uber_one_pass',
    name: 'Uber One Pass',
    plan: 'Monthly Member Pass',
    amountCents: 999,
    billingCycle: '30d (Burned After 1st Charge)',
    category: 'Mobility',
  },
];

/**
 * Mint an exact-amount, merchant-locked single-use virtual burner card.
 */
export function mintBurnerCard(
  merchantId: string,
  exactAmountCents: number
): BurnerCard {
  if (!merchantId.trim()) {
    throw new Error('merchantId is required');
  }
  if (!Number.isInteger(exactAmountCents) || exactAmountCents <= 0) {
    throw new Error('exactAmountCents must be a positive integer');
  }

  const suffix = String(1000 + (randomBytes(2).readUInt16BE(0) % 9000));
  return {
    cardId: `sub402_card_${randomBytes(6).toString('hex')}`,
    last4: suffix,
    lockedMerchantId: merchantId,
    exactAmountCents,
    currency: 'USD',
    status: 'ACTIVE_SINGLE_USE',
    createdAt: new Date().toISOString(),
  };
}

/**
 * Execute a single-use checkout against the locked merchant and burn the card immediately.
 * Rejects merchant mismatches, overcharges, or already-burned cards (fail-closed).
 */
export async function executeBurnerCheckout(params: {
  card: BurnerCard;
  escrowId: string;
  merchantId: string;
  merchantName: string;
  chargeAmountCents: number;
  simulateRogueOvercharge?: boolean;
}): Promise<CheckoutReceipt> {
  const {
    card,
    escrowId,
    merchantId,
    merchantName,
    chargeAmountCents,
    simulateRogueOvercharge = false,
  } = params;

  // Fail-closed guard 1: Card must still be active
  if (card.status !== 'ACTIVE_SINGLE_USE') {
    const failureReason = `Card ${card.cardId} already ${card.status}; recurring/replay charge blocked.`;
    return {
      receiptId: `rcpt_blocked_${randomBytes(4).toString('hex')}`,
      escrowId,
      merchantId,
      merchantName,
      amountCents: chargeAmountCents,
      cardLast4: card.last4,
      cardStatus: card.status,
      mode: 'STRIPE_TEST_SANDBOX_SIM',
      stripeReceiptUrl: '',
      receiptHashHex: '',
      settled: false,
      failureReason,
    };
  }

  // Fail-closed guard 2: Merchant lock
  if (card.lockedMerchantId !== merchantId) {
    card.status = 'VOIDED_ON_FAILURE';
    card.burnedAt = new Date().toISOString();
    return {
      receiptId: `rcpt_void_${randomBytes(4).toString('hex')}`,
      escrowId,
      merchantId,
      merchantName,
      amountCents: chargeAmountCents,
      cardLast4: card.last4,
      cardStatus: card.status,
      mode: 'STRIPE_TEST_SANDBOX_SIM',
      stripeReceiptUrl: '',
      receiptHashHex: '',
      settled: false,
      failureReason: `Merchant mismatch: card locked to ${card.lockedMerchantId}, attempted ${merchantId}.`,
    };
  }

  // Fail-closed guard 3: Exact-amount / rogue overcharge check
  const attemptedCents = simulateRogueOvercharge
    ? chargeAmountCents * 5
    : chargeAmountCents;

  if (attemptedCents !== card.exactAmountCents) {
    card.status = 'VOIDED_ON_FAILURE';
    card.burnedAt = new Date().toISOString();
    return {
      receiptId: `rcpt_void_${randomBytes(4).toString('hex')}`,
      escrowId,
      merchantId,
      merchantName,
      amountCents: attemptedCents,
      cardLast4: card.last4,
      cardStatus: card.status,
      mode: 'STRIPE_TEST_SANDBOX_SIM',
      stripeReceiptUrl: '',
      receiptHashHex: '',
      settled: false,
      failureReason: `Overcharge blocked: card capped at $${(card.exactAmountCents / 100).toFixed(2)}, merchant attempted $${(attemptedCents / 100).toFixed(2)}.`,
    };
  }

  // Optional live Stripe Test-Mode call if STRIPE_SECRET_KEY is configured
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  let mode: CheckoutReceipt['mode'] = 'STRIPE_TEST_SANDBOX_SIM';
  let receiptId = `ch_test_${randomBytes(8).toString('hex')}`;
  let stripeReceiptUrl = `https://dashboard.stripe.com/test/payments/${receiptId}`;

  if (stripeKey && stripeKey.startsWith('sk_test_')) {
    try {
      const body = new URLSearchParams({
        amount: String(attemptedCents),
        currency: 'usd',
        payment_method: 'pm_card_visa',
        confirm: 'true',
        'automatic_payment_methods[enabled]': 'true',
        'automatic_payment_methods[allow_redirects]': 'never',
        description: `Sub402 ${merchantName} (${escrowId})`,
      });
      const res = await fetch('https://api.stripe.com/v1/payment_intents', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
      });
      if (res.ok) {
        const pi = (await res.json()) as { id?: string };
        if (pi.id) {
          mode = 'STRIPE_TEST_LIVE';
          receiptId = pi.id;
          stripeReceiptUrl = `https://dashboard.stripe.com/test/payments/${pi.id}`;
        }
      }
    } catch {
      // Fall back cleanly to deterministic test-mode sandbox receipt
    }
  }

  // Burn card immediately after single authorized charge
  card.status = 'BURNED_AFTER_CHARGE';
  card.burnedAt = new Date().toISOString();

  const receiptPayload = `${escrowId}|${merchantId}|${attemptedCents}|${receiptId}|${card.last4}`;
  const receiptHashHex = sha256Hex(receiptPayload);

  return {
    receiptId,
    escrowId,
    merchantId,
    merchantName,
    amountCents: attemptedCents,
    cardLast4: card.last4,
    cardStatus: card.status,
    mode,
    stripeReceiptUrl,
    receiptHashHex,
    settled: true,
  };
}
