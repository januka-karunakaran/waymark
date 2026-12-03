/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.1: Read-Only Mobile Ticket Service Contract
 *
 * Security rule: Does NOT expose a client `issueTicket()` method.
 * Ticket issuance is strictly server-side via TicketIssuingAuthority.
 */

import { Ticket } from '../../booking/types/ticketTypes';
import {
  TicketHistoryPage,
  TicketResult,
  TicketServiceReadiness,
  TicketVerificationSummary
} from '../types/ticketFoundationTypes';

export interface TicketService {
  getReadiness(): Promise<TicketResult<TicketServiceReadiness>>;
  getTicketsForBooking(bookingId: string): Promise<TicketResult<Ticket[]>>;
  getTicketById(ticketId: string): Promise<TicketResult<Ticket>>;
  getTicketVerificationStatus(ticketId: string): Promise<TicketResult<TicketVerificationSummary>>;
  getTicketHistory(cursor?: string, limit?: number): Promise<TicketResult<TicketHistoryPage>>;
}
