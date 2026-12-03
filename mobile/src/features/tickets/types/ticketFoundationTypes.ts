/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.1: Ticket Foundation Types, Readiness & Eligibility Contracts
 *
 * Reuses `Ticket`, `TicketStatus`, `TicketPassenger`, and `PassengerType` from
 * `../../booking/types/ticketTypes` to avoid duplicate domain models.
 */

import { BookingStatus } from '../../booking/types/bookingTypes';
import { Ticket, TicketStatus } from '../../booking/types/ticketTypes';
import { PaymentStatus } from '../../payments/types/paymentTypes';

export type TicketReadinessState = 'not_configured' | 'ready' | 'unavailable';

export type TicketErrorCode =
  | 'NOT_CONFIGURED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'BOOKING_NOT_FOUND'
  | 'BOOKING_NOT_ELIGIBLE'
  | 'OPERATOR_CONFIRMATION_REQUIRED'
  | 'PAYMENT_VERIFICATION_REQUIRED'
  | 'DEPARTURE_INVALID'
  | 'PASSENGER_INVALID'
  | 'DUPLICATE_ISSUANCE'
  | 'TICKET_NOT_FOUND'
  | 'INVALID_ISSUER'
  | 'INVALID_CREDENTIAL_VERSION'
  | 'SENSITIVE_SECRET_DETECTED'
  | 'SERVICE_UNAVAILABLE';

export interface TicketError {
  code: TicketErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type TicketResult<T> =
  | { success: true; data: T }
  | { success: false; error: TicketError };

export interface TicketServiceReadiness {
  readiness: TicketReadinessState;
  issuingAuthorityConfigured: boolean;
  reason?: string;
}

export interface TicketVerificationSummary {
  ticketId: string;
  status: TicketStatus;
  isRevoked: boolean;
  isExpired: boolean;
  credentialVersion: number;
  verificationKeyId: string;
  verifiedAt: string | null;
  reason?: string;
}

export interface TicketHistoryPage {
  items: Ticket[];
  totalCount: number;
  nextCursor: string | null;
}

export interface TicketIssuanceEligibilityInput {
  bookingExists: boolean;
  bookingId: string;
  bookingOwnerId: string;
  authenticatedUserId: string | null;
  bookingStatus: BookingStatus;
  holdExpiresAt?: string | null;
  operatorConfirmed: boolean;
  operatorConfirmationRef?: string | null;
  paymentRequired: boolean;
  paymentStatus?: PaymentStatus | null;
  departureExists: boolean;
  departureStatus?: 'available' | 'cancelled' | 'departed' | 'unavailable';
  passengerValid: boolean;
  issuerConfigured: boolean;
  issuingAuthorityId?: string | null;
  existingTicketForEntitlement?: boolean;
}

export interface TicketIssuanceEligibilityResult {
  eligible: boolean;
  errorCode?: TicketErrorCode;
  reason: string;
}
