/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.3: Dedicated Payment Webhooks Edge Function Entrypoint
 *
 * Note: Webhooks use provider-specific raw-body signature verification
 * (not Supabase user JWTs) and fail closed when unconfigured.
 */

import {
  processPaymentWebhook,
  ProcessWebhookContext
} from './handlers/processPaymentWebhook';

export const WEBHOOK_HEADERS = {
  'Content-Type': 'application/json'
};

export async function handlePaymentWebhookHttpRequest(
  request: {
    method: string;
    headers: Record<string, string | undefined>;
    rawBody?: string;
  },
  contextOverrides?: ProcessWebhookContext
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  if (request.method !== 'POST') {
    return {
      status: 405,
      headers: WEBHOOK_HEADERS,
      body: JSON.stringify({
        received: false,
        errorCode: 'INVALID_REQUEST',
        message: 'Only POST requests are accepted by payment webhooks.'
      })
    };
  }

  const outcome = await processPaymentWebhook(
    {
      rawBody: request.rawBody ?? '',
      headers: request.headers
    },
    contextOverrides
  );

  return {
    status: outcome.status,
    headers: WEBHOOK_HEADERS,
    body: JSON.stringify(outcome.body)
  };
}
