/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.1: Centralized Ticket Issuance Eligibility & Secret Guard Policy
 */

import {
  TicketIssuanceEligibilityInput,
  TicketIssuanceEligibilityResult,
  TicketResult
} from '../types/ticketFoundationTypes';

const FORBIDDEN_ISSUER_IDENTIFIERS = new Set([
  'unconfigured',
  'local',
  'local-mock',
  'mock',
  'client-self-issued',
  'fake-issuer',
  'test-only'
]);

const FORBIDDEN_SECRET_KEYS = [
  'privateKey',
  'private_key',
  'signingSecret',
  'signing_secret',
  'hmacSecret',
  'hmac_secret',
  'serviceRoleKey',
  'service_role_key',
  'rawQrSecret'
];

/**
 * Evaluates whether a booking entitlement is eligible for server-side digital ticket issuance.
 * Fail-closed: held bookings, unverified payments, missing operator confirmation,
 * and unconfigured issuers are strictly rejected.
 */
export function evaluateTicketIssuanceEligibility(
  input: TicketIssuanceEligibilityInput
): TicketIssuanceEligibilityResult {
  if (!input.authenticatedUserId || !input.authenticatedUserId.trim()) {
    return {
      eligible: false,
      errorCode: 'UNAUTHORIZED',
      reason: 'Authenticated user is required before evaluating ticket issuance.'
    };
  }

  if (!input.bookingExists || !input.bookingId.trim()) {
    return {
      eligible: false,
      errorCode: 'BOOKING_NOT_FOUND',
      reason: 'Persisted booking record was not found.'
    };
  }

  if (input.bookingOwnerId !== input.authenticatedUserId) {
    return {
      eligible: false,
      errorCode: 'FORBIDDEN',
      reason: 'Authenticated user does not own this booking.'
    };
  }

  if (!input.issuerConfigured) {
    return {
      eligible: false,
      errorCode: 'NOT_CONFIGURED',
      reason: 'No authorized transport operator ticket issuer is configured.'
    };
  }

  const normalizedIssuer = (input.issuingAuthorityId ?? '').trim().toLowerCase();
  if (!normalizedIssuer || FORBIDDEN_ISSUER_IDENTIFIERS.has(normalizedIssuer)) {
    return {
      eligible: false,
      errorCode: 'INVALID_ISSUER',
      reason: 'Issuing authority reference is missing or not an authorized issuer.'
    };
  }

  if (input.bookingStatus !== 'confirmed') {
    return {
      eligible: false,
      errorCode: 'BOOKING_NOT_ELIGIBLE',
      reason: `Booking status '${input.bookingStatus}' is not eligible for ticket issuance; operator-confirmed booking is required.`
    };
  }

  if (!input.operatorConfirmed || !input.operatorConfirmationRef?.trim()) {
    return {
      eligible: false,
      errorCode: 'OPERATOR_CONFIRMATION_REQUIRED',
      reason: 'Genuine operator reservation confirmation is required before ticket issuance.'
    };
  }

  if (input.paymentRequired && input.paymentStatus !== 'succeeded') {
    return {
      eligible: false,
      errorCode: 'PAYMENT_VERIFICATION_REQUIRED',
      reason: `Verified payment ('succeeded') is required; current status is '${input.paymentStatus ?? 'none'}'.`
    };
  }

  if (!input.departureExists || input.departureStatus !== 'available') {
    return {
      eligible: false,
      errorCode: 'DEPARTURE_INVALID',
      reason: 'Departure is missing or no longer valid for ticket issuance.'
    };
  }

  if (!input.passengerValid) {
    return {
      eligible: false,
      errorCode: 'PASSENGER_INVALID',
      reason: 'Valid passenger association is required for ticket issuance.'
    };
  }

  if (input.existingTicketForEntitlement) {
    return {
      eligible: false,
      errorCode: 'DUPLICATE_ISSUANCE',
      reason: 'A ticket has already been issued for this booking entitlement.'
    };
  }

  return {
    eligible: true,
    reason: 'Booking, operator confirmation, payment, and issuer prerequisites satisfied.'
  };
}

/**
 * Ensures client-facing payloads or metadata never carry signing private keys or service secrets.
 */
export function validateNoClientSigningSecrets(payload: Record<string, unknown>): TicketResult<true> {
  for (const key of FORBIDDEN_SECRET_KEYS) {
    if (key in payload && payload[key] !== undefined) {
      return {
        success: false,
        error: {
          code: 'SENSITIVE_SECRET_DETECTED',
          message: `Forbidden signing or service secret field '${key}' detected in client payload.`
        }
      };
    }
  }
  return { success: true, data: true };
}
