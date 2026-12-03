/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.1: Ticketing Service Factory & Exports
 */

import { TicketService } from './TicketService';
import { UnavailableTicketService } from './UnavailableTicketService';

export * from '../types/ticketFoundationTypes';
export * from '../validation/ticketEligibility';
export * from './TicketService';
export * from './UnavailableTicketService';
export * from './TicketIssuingAuthority';
export * from './BookingHistoryService';

/**
 * Production default factory returns UnavailableTicketService until an approved
 * operator issuing authority and server-side ticketing backend are configured.
 */
export function createTicketService(): TicketService {
  return new UnavailableTicketService();
}
