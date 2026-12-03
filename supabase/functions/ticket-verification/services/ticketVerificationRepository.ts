/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.2: Ticket Verification & Revocation Repository
 */

import {
  ConsumeTicketInput,
  ConsumeTicketResult,
  RevokeTicketInput,
  RevokeTicketResult,
  ScannerAuthority,
  TicketVerificationRepository
} from '../types';

export class UnconfiguredScannerAuthority implements ScannerAuthority {
  isConfigured(): boolean {
    return false;
  }

  async verifyScannerAuthorization(_authHeader: string | null): Promise<{
    authorized: boolean;
    authorityId?: string;
    allowedAudience?: string;
    errorCode?: string;
    errorMessage?: string;
  }> {
    return {
      authorized: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'No authorized operator scanner authority is configured.'
    };
  }
}

export class UnconfiguredTicketVerificationRepository implements TicketVerificationRepository {
  isConfigured(): boolean {
    return false;
  }

  async consumeTicket(_input: ConsumeTicketInput): Promise<ConsumeTicketResult> {
    return {
      success: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Ticket verification database repository is not configured.'
    };
  }

  async revokeTicket(_input: RevokeTicketInput): Promise<RevokeTicketResult> {
    return {
      success: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Ticket revocation database repository is not configured.'
    };
  }
}

export interface PersistedTestTicket {
  id: string;
  bookingId: string;
  departureId: string;
  userId: string;
  credentialDigest: string;
  credentialVersion: number;
  status: 'valid' | 'used' | 'cancelled' | 'refunded' | 'void';
  validFromMs: number;
  validUntilMs: number;
  revokedAt?: string | null;
  consumedAt?: string | null;
}

/**
 * Isolated test double for Edge Function verification & revocation unit tests.
 * NEVER used in production.
 */
export class TestDoubleTicketVerificationRepository implements TicketVerificationRepository {
  private readonly tickets: Map<string, PersistedTestTicket>;
  private readonly nowProvider: () => number;

  constructor(options?: { initialTickets?: PersistedTestTicket[]; nowProvider?: () => number }) {
    this.tickets = new Map((options?.initialTickets ?? []).map((t) => [t.id, { ...t }]));
    this.nowProvider = options?.nowProvider ?? (() => Date.now());
  }

  isConfigured(): boolean {
    return true;
  }

  getTicket(ticketId: string): PersistedTestTicket | undefined {
    const t = this.tickets.get(ticketId);
    return t ? { ...t } : undefined;
  }

  async consumeTicket(input: ConsumeTicketInput): Promise<ConsumeTicketResult> {
    const ticket = this.tickets.get(input.ticketId);
    if (!ticket) {
      return {
        success: false,
        outcome: 'rejected',
        errorCode: 'TICKET_NOT_FOUND',
        errorMessage: 'Persisted ticket record was not found.'
      };
    }

    if (ticket.departureId !== input.expectedDepartureId) {
      return {
        success: false,
        outcome: 'rejected',
        errorCode: 'SCOPE_MISMATCH',
        errorMessage: 'Ticket departure does not match scanner departure scope.'
      };
    }

    if (
      ticket.credentialDigest !== input.expectedCredentialDigest ||
      ticket.credentialVersion !== input.expectedCredentialVersion
    ) {
      return {
        success: false,
        outcome: 'rejected',
        errorCode: 'CREDENTIAL_MISMATCH',
        errorMessage: 'Credential digest or version does not match persisted ticket.'
      };
    }

    if (ticket.status === 'used') {
      return {
        success: false,
        outcome: 'duplicate_scan',
        errorCode: 'ALREADY_USED',
        errorMessage: 'Single-use ticket has already been consumed.'
      };
    }

    if (ticket.status !== 'valid' || ticket.revokedAt) {
      return {
        success: false,
        outcome: 'rejected',
        errorCode: 'TICKET_REVOKED',
        errorMessage: `Ticket is not valid for boarding (status: ${ticket.status}).`
      };
    }

    const nowMs = this.nowProvider();
    if (nowMs < ticket.validFromMs) {
      return {
        success: false,
        outcome: 'rejected',
        errorCode: 'CREDENTIAL_NOT_YET_VALID',
        errorMessage: 'Ticket validity window has not started.'
      };
    }
    if (nowMs > ticket.validUntilMs) {
      return {
        success: false,
        outcome: 'rejected',
        errorCode: 'TICKET_EXPIRED',
        errorMessage: 'Ticket validity window has expired.'
      };
    }

    const consumedAt = new Date(nowMs).toISOString();
    ticket.status = 'used';
    ticket.consumedAt = consumedAt;

    return {
      success: true,
      outcome: 'consumed',
      ticketId: ticket.id,
      status: ticket.status,
      consumedAt
    };
  }

  async revokeTicket(input: RevokeTicketInput): Promise<RevokeTicketResult> {
    const ticket = this.tickets.get(input.ticketId);
    if (!ticket) {
      return {
        success: false,
        errorCode: 'TICKET_NOT_FOUND',
        errorMessage: 'Ticket was not found.'
      };
    }

    if (ticket.status === 'void' || ticket.status === 'cancelled' || ticket.status === 'refunded') {
      return {
        success: true,
        alreadyRevoked: true,
        ticketId: ticket.id,
        status: ticket.status,
        revokedAt: ticket.revokedAt ?? undefined
      };
    }

    const revokedAt = new Date(this.nowProvider()).toISOString();
    ticket.status = 'void';
    ticket.revokedAt = revokedAt;

    return {
      success: true,
      alreadyRevoked: false,
      ticketId: ticket.id,
      status: 'void',
      revokedAt
    };
  }
}
