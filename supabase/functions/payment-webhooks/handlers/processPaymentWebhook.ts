/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.3: Payment Webhook Handler
 */

import { WebhookApiResponse } from '../types';
import { PaymentWebhookVerifier, RawWebhookRequest } from '../verification/PaymentWebhookVerifier';
import { UnconfiguredWebhookVerifier } from '../verification/UnconfiguredWebhookVerifier';
import {
  computeWebhookEventHash,
  MAX_WEBHOOK_PAYLOAD_BYTES,
  validateVerifiedEnvelope
} from '../validation/webhookValidation';
import {
  UnconfiguredWebhookEventRepository,
  WebhookEventRepository
} from '../services/webhookEventRepository';

export interface ProcessWebhookContext {
  verifier?: PaymentWebhookVerifier;
  repository?: WebhookEventRepository;
}

export async function processPaymentWebhook(
  request: RawWebhookRequest,
  context: ProcessWebhookContext = {}
): Promise<{ status: number; body: WebhookApiResponse }> {
  if (request.rawBody.length > MAX_WEBHOOK_PAYLOAD_BYTES) {
    return {
      status: 413,
      body: {
        received: false,
        errorCode: 'INVALID_REQUEST',
        message: 'Webhook payload exceeds maximum allowed size.'
      }
    };
  }

  const verifier = context.verifier ?? new UnconfiguredWebhookVerifier();
  if (!verifier.isConfigured()) {
    return {
      status: 503,
      body: {
        received: false,
        errorCode: 'NOT_CONFIGURED',
        message: 'Payment webhook verifier is not configured.'
      }
    };
  }

  // 1. Verify raw-body cryptographic signature BEFORE trusting payload
  const verifyRes = await verifier.verifyRawWebhook(request);
  if (!verifyRes.isVerified || !verifyRes.envelope) {
    return {
      status: verifyRes.errorCode === 'INVALID_REQUEST' ? 400 : 401,
      body: {
        received: false,
        errorCode: verifyRes.errorCode || 'UNAUTHORIZED',
        message: verifyRes.errorMessage || 'Webhook signature verification failed.'
      }
    };
  }

  // 2. Validate verified envelope schema
  const schemaCheck = validateVerifiedEnvelope(verifyRes.envelope);
  if (!schemaCheck.isValid) {
    return {
      status: 400,
      body: {
        received: false,
        errorCode: 'INVALID_REQUEST',
        message: schemaCheck.error || 'Invalid webhook event schema.'
      }
    };
  }

  const repository = context.repository ?? new UnconfiguredWebhookEventRepository();
  if (!repository.isConfigured()) {
    return {
      status: 503,
      body: {
        received: false,
        errorCode: 'NOT_CONFIGURED',
        message: 'Webhook event persistence is not configured.'
      }
    };
  }

  // 3. Transactionally deduplicate & reconcile
  const eventHash = computeWebhookEventHash(verifyRes.envelope);
  const reconcileRes = await repository.reconcileVerifiedEvent(verifyRes.envelope, eventHash);

  if (!reconcileRes.success) {
    const status =
      reconcileRes.errorCode === 'IDEMPOTENCY_CONFLICT'
        ? 409
        : reconcileRes.errorCode === 'NOT_CONFIGURED'
        ? 503
        : 500;
    return {
      status,
      body: {
        received: false,
        errorCode: reconcileRes.errorCode || 'PROVIDER_UNAVAILABLE',
        message: reconcileRes.errorMessage || 'Webhook reconciliation failed.'
      }
    };
  }

  return {
    status: 200,
    body: {
      received: true,
      isDuplicate: reconcileRes.isDuplicate,
      processingStatus: reconcileRes.processingStatus,
      reconciliationOutcome: reconcileRes.reconciliationOutcome ?? null
    }
  };
}
