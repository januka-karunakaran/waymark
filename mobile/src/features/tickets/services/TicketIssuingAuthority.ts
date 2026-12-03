/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.1: Server-Only Ticket Issuing Authority Boundary
 */

import { Ticket } from '../../booking/types/ticketTypes';
import { TicketIssuanceEligibilityInput, TicketResult } from '../types/ticketFoundationTypes';

export interface TicketIssuanceAuthorizationRequest {
  idempotencyKey: string;
  entitlementKey: string;
  eligibility: TicketIssuanceEligibilityInput;
}

/**
 * Server-side issuing authority contract.
 * Never exposed to unprivileged mobile clients.
 */
export interface TicketIssuingAuthority {
  isConfigured(): boolean;
  getAuthorityId(): string;
  authorizeIssuance(request: TicketIssuanceAuthorizationRequest): Promise<TicketResult<Ticket>>;
}

/**
 * Fail-closed default issuing authority used until an approved transport
 * operator ticket issuer is configured and deployed.
 */
export class UnconfiguredTicketIssuingAuthority implements TicketIssuingAuthority {
  isConfigured(): boolean {
    return false;
  }

  getAuthorityId(): string {
    return 'unconfigured';
  }

  async authorizeIssuance(
    _request: TicketIssuanceAuthorizationRequest
  ): Promise<TicketResult<Ticket>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Digital ticket issuance is disabled because no authorized operator issuer is configured.'
      }
    };
  }
}
