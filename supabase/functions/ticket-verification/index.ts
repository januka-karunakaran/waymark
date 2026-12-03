/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.2: Ticket Verification & Revocation Edge Function Entrypoint
 */

import {
  handleRevokeTicket,
  handleVerifyAndConsumeTicket,
  TicketVerificationContext
} from './handlers/verifyTicketHandler';

export const TICKET_VERIFY_HEADERS = {
  'Content-Type': 'application/json'
};

export async function handleTicketVerificationHttpRequest(
  request: {
    method: string;
    headers: Record<string, string | undefined>;
    rawBody?: string;
  },
  contextOverrides?: TicketVerificationContext
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  if (request.method !== 'POST') {
    return {
      status: 405,
      headers: TICKET_VERIFY_HEADERS,
      body: JSON.stringify({
        success: false,
        errorCode: 'INVALID_REQUEST',
        message: 'Only POST requests are accepted.'
      })
    };
  }

  let parsed: { action?: unknown; payload?: Record<string, unknown> };
  try {
    parsed = JSON.parse(request.rawBody ?? '{}');
  } catch {
    return {
      status: 400,
      headers: TICKET_VERIFY_HEADERS,
      body: JSON.stringify({
        success: false,
        errorCode: 'INVALID_REQUEST',
        message: 'Request body must be valid JSON.'
      })
    };
  }

  const authHeader =
    request.headers.authorization ?? request.headers.Authorization ?? null;
  const payload = parsed.payload ?? {};

  if (parsed.action === 'verify_or_consume') {
    const res = await handleVerifyAndConsumeTicket(payload, authHeader, contextOverrides);
    return {
      status: res.status,
      headers: TICKET_VERIFY_HEADERS,
      body: JSON.stringify(res.body)
    };
  }

  if (parsed.action === 'revoke_ticket') {
    const res = await handleRevokeTicket(payload, authHeader, contextOverrides);
    return {
      status: res.status,
      headers: TICKET_VERIFY_HEADERS,
      body: JSON.stringify(res.body)
    };
  }

  return {
    status: 400,
    headers: TICKET_VERIFY_HEADERS,
    body: JSON.stringify({
      success: false,
      errorCode: 'INVALID_REQUEST',
      message: `Unsupported ticket verification action '${String(parsed.action)}'.`
    })
  };
}
