/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.3: Webhook Schema & Event Hash Validation
 */

import { SUPPORTED_CURRENCIES } from '../../../../mobile/src/features/payments/validation/paymentValidation';
import { ObservedProviderPaymentStatus, VerifiedWebhookEnvelope } from '../types';

export const MAX_WEBHOOK_PAYLOAD_BYTES = 64 * 1024;
const VALID_OBSERVED_STATUSES: readonly ObservedProviderPaymentStatus[] = [
  'pending',
  'processing',
  'succeeded',
  'failed',
  'cancelled'
];
const SUPPORTED_EVENT_TYPES = [
  'payment.pending',
  'payment.processing',
  'payment.succeeded',
  'payment.failed',
  'payment.cancelled'
];

export function validateVerifiedEnvelope(
  envelope: VerifiedWebhookEnvelope
): { isValid: boolean; error?: string } {
  if (!envelope.providerEventId || !envelope.providerEventId.trim()) {
    return { isValid: false, error: 'Missing providerEventId.' };
  }

  if (!SUPPORTED_EVENT_TYPES.includes(envelope.eventType)) {
    return { isValid: false, error: `Unsupported webhook event type '${envelope.eventType}'.` };
  }

  if (!VALID_OBSERVED_STATUSES.includes(envelope.observedStatus)) {
    return { isValid: false, error: `Unsupported payment status '${envelope.observedStatus}'.` };
  }

  if (!envelope.paymentIntentId && !envelope.providerSessionId) {
    return { isValid: false, error: 'Either paymentIntentId or providerSessionId is required.' };
  }

  if (
    !Number.isSafeInteger(envelope.observedAmountMinorUnits) ||
    envelope.observedAmountMinorUnits < 0
  ) {
    return { isValid: false, error: 'Observed amount must be a non-negative safe integer.' };
  }

  if (!SUPPORTED_CURRENCIES.includes(envelope.observedCurrency)) {
    return { isValid: false, error: `Unsupported currency '${envelope.observedCurrency}'.` };
  }

  return { isValid: true };
}

export function computeWebhookEventHash(envelope: VerifiedWebhookEnvelope): string {
  const canonical = `${envelope.providerCode}:${envelope.providerEventId}:${envelope.eventType}:${envelope.observedStatus}:${envelope.observedAmountMinorUnits}:${envelope.observedCurrency}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `evt_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}
