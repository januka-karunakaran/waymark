/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.1: Fail-Closed Unavailable Ticket Service
 */

import { Ticket } from '../../booking/types/ticketTypes';
import {
  TicketHistoryPage,
  TicketResult,
  TicketServiceReadiness,
  TicketVerificationSummary
} from '../types/ticketFoundationTypes';
import { TicketService } from './TicketService';

export class UnavailableTicketService implements TicketService {
  private readonly unavailableMessage =
    'Digital tickets are not available yet. No authorized issuing authority is configured.';

  async getReadiness(): Promise<TicketResult<TicketServiceReadiness>> {
    return {
      success: true,
      data: {
        readiness: 'not_configured',
        issuingAuthorityConfigured: false,
        reason: this.unavailableMessage
      }
    };
  }

  async getTicketsForBooking(_bookingId: string): Promise<TicketResult<Ticket[]>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.unavailableMessage
      }
    };
  }

  async getTicketById(_ticketId: string): Promise<TicketResult<Ticket>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.unavailableMessage
      }
    };
  }

  async getTicketVerificationStatus(
    _ticketId: string
  ): Promise<TicketResult<TicketVerificationSummary>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.unavailableMessage
      }
    };
  }

  async getTicketHistory(
    _cursor?: string,
    _limit?: number
  ): Promise<TicketResult<TicketHistoryPage>> {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.unavailableMessage
      }
    };
  }
}
