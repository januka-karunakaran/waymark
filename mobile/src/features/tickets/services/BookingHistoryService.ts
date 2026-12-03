/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.3: Authenticated Booking History Service & Stale-Request/Cache Isolation
 */

import { CurrencyCode } from '../../booking/types/fareTypes';
import { BookingStatus } from '../../booking/types/bookingTypes';
import { Ticket } from '../../booking/types/ticketTypes';
import { PaymentStatus } from '../../payments/types/paymentTypes';
import { TicketResult } from '../types/ticketFoundationTypes';

export interface BookingHistoryEntry {
  bookingId: string;
  departureId: string;
  originName: string;
  destinationName: string;
  serviceIdentifier: string;
  departureTime: string;
  passengerCount: number;
  confirmedAmountMinorUnits: number;
  currency: CurrencyCode;
  bookingStatus: BookingStatus;
  holdExpiresAt: string | null;
  paymentStatus: PaymentStatus | null;
  reconciliationOutcome: string | null;
  ticketCount: number;
  operatorConfirmed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BookingHistoryPage {
  items: BookingHistoryEntry[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface BookingPaymentSummary {
  status: PaymentStatus;
  amountMinorUnits: number;
  currency: CurrencyCode;
  reconciliationOutcome: string | null;
}

export interface BookingHistoryService {
  listMyBookings(options?: {
    cursor?: string | null;
    limit?: number;
  }): Promise<TicketResult<BookingHistoryPage>>;
  getBookingDetails(bookingId: string): Promise<TicketResult<BookingHistoryEntry>>;
  getTicketsForBooking(bookingId: string): Promise<TicketResult<Ticket[]>>;
  getPaymentSummary(bookingId: string): Promise<TicketResult<BookingPaymentSummary | null>>;
  clearSessionCache(): void;
}

export const MAX_HISTORY_PAGE_SIZE = 50;
export const DEFAULT_HISTORY_PAGE_SIZE = 20;

export function validatePaginationBounds(limit?: number): number {
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1) {
    return DEFAULT_HISTORY_PAGE_SIZE;
  }
  return Math.min(limit, MAX_HISTORY_PAGE_SIZE);
}

/**
 * Fail-closed default booking history service when backend is unconfigured.
 */
export class UnavailableBookingHistoryService implements BookingHistoryService {
  private readonly message =
    'Booking history service is not configured. Live reservations are unavailable.';

  async listMyBookings(): Promise<TicketResult<BookingHistoryPage>> {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: this.message } };
  }

  async getBookingDetails(_bookingId: string): Promise<TicketResult<BookingHistoryEntry>> {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: this.message } };
  }

  async getTicketsForBooking(_bookingId: string): Promise<TicketResult<Ticket[]>> {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: this.message } };
  }

  async getPaymentSummary(_bookingId: string): Promise<TicketResult<BookingPaymentSummary | null>> {
    return { success: false, error: { code: 'NOT_CONFIGURED', message: this.message } };
  }

  clearSessionCache(): void {
    // No-op
  }
}

export function createBookingHistoryService(): BookingHistoryService {
  return new UnavailableBookingHistoryService();
}
