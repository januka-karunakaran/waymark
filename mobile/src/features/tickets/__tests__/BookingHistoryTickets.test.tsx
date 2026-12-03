/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.3: Booking History, My Tickets & Secure QR Presentation Tests
 */

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import MyBookingsScreen from '../../../../app/booking/history';
import BookingDetailScreen from '../../../../app/booking/history/[bookingId]';
import MyTicketsScreen from '../../../../app/booking/tickets';
import TicketDetailScreen from '../../../../app/booking/tickets/[ticketId]';
import {
  BookingHistoryEntry,
  BookingHistoryService,
  createBookingHistoryService,
  UnavailableBookingHistoryService,
  validatePaginationBounds
} from '../services/BookingHistoryService';
import { TicketService, UnavailableTicketService } from '../services';
import { Ticket } from '../../booking/types/ticketTypes';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    back: jest.fn(),
    replace: jest.fn(),
    canGoBack: () => true
  }),
  useLocalSearchParams: () => ({})
}));

describe('Feature 05.5.3 — Booking History & My Tickets UI', () => {
  const aliceId = '00000000-0000-0000-0000-000000000801';
  const bobId = '00000000-0000-0000-0000-000000000802';

  const makeHistoryEntry = (
    overrides: Partial<BookingHistoryEntry> = {}
  ): BookingHistoryEntry => ({
    bookingId: 'bkg-hist-001',
    departureId: 'dep-hist-01',
    originName: 'Colombo Fort',
    destinationName: 'Kandy',
    serviceIdentifier: 'EXP-101',
    departureTime: '2026-12-10T08:30:00Z',
    passengerCount: 1,
    confirmedAmountMinorUnits: 150000,
    currency: 'LKR',
    bookingStatus: 'held',
    holdExpiresAt: '2099-12-31T23:59:59Z',
    paymentStatus: 'pending',
    reconciliationOutcome: null,
    ticketCount: 0,
    operatorConfirmed: false,
    createdAt: '2026-12-03T10:00:00Z',
    updatedAt: '2026-12-03T10:00:00Z',
    ...overrides
  });

  const makeTicket = (overrides: Partial<Ticket> = {}): Ticket => ({
    id: 'tkt-ui-001',
    bookingId: 'bkg-hist-001',
    departureId: 'dep-hist-01',
    passenger: { fullName: 'Alice Perera', passengerType: 'adult' },
    issuingAuthority: 'op-sltb-official',
    issuedAt: '2026-12-03T11:00:00Z',
    status: 'valid',
    secureVerificationReference: 'cred-digest-verified-001',
    ...overrides
  });

  describe('1. BookingHistoryService Defaults & Pagination Validation', () => {
    it('TC-05.5.3-01: defaults to UnavailableBookingHistoryService and clamps pagination bounds', async () => {
      const svc = createBookingHistoryService();
      expect(svc).toBeInstanceOf(UnavailableBookingHistoryService);
      const res = await svc.listMyBookings();
      expect(res.success).toBe(false);
      if (!res.success) expect(res.error.code).toBe('NOT_CONFIGURED');

      expect(validatePaginationBounds(undefined)).toBe(20);
      expect(validatePaginationBounds(0)).toBe(20);
      expect(validatePaginationBounds(250)).toBe(50);
      expect(validatePaginationBounds(15)).toBe(15);
    });
  });

  describe('2. My Bookings Screen & Auth/Cache Isolation', () => {
    it('TC-05.5.3-02: denies guest access and renders empty state for authenticated user with no bookings', async () => {
      const guestScreen = render(<MyBookingsScreen testAuthenticatedUserId={null} />);
      expect(guestScreen.getByTestId('my-bookings-guest-guard')).toBeTruthy();

      const emptyService: BookingHistoryService = {
        listMyBookings: async () => ({
          success: true,
          data: { items: [], nextCursor: null, hasMore: false }
        }),
        getBookingDetails: async () => ({
          success: false,
          error: { code: 'BOOKING_NOT_FOUND', message: 'Not found' }
        }),
        getTicketsForBooking: async () => ({ success: true, data: [] }),
        getPaymentSummary: async () => ({ success: true, data: null }),
        clearSessionCache: jest.fn()
      };

      const emptyScreen = render(
        <MyBookingsScreen
          testAuthenticatedUserId={aliceId}
          testHistoryService={emptyService}
        />
      );
      await waitFor(() => {
        expect(emptyScreen.getByTestId('my-bookings-empty-state')).toBeTruthy();
      });
    });

    it('TC-05.5.3-03: renders authorized history, handles error+retry, and clears cache on logout/account switch', async () => {
      let shouldFail = true;
      const clearCacheSpy = jest.fn();
      const service: BookingHistoryService = {
        listMyBookings: async () => {
          if (shouldFail) {
            return {
              success: false,
              error: { code: 'SERVICE_UNAVAILABLE', message: 'Network offline' }
            };
          }
          return {
            success: true,
            data: {
              items: [makeHistoryEntry({ bookingId: 'bkg-alice-1' })],
              nextCursor: null,
              hasMore: false
            }
          };
        },
        getBookingDetails: async () => ({
          success: false,
          error: { code: 'BOOKING_NOT_FOUND', message: 'Not found' }
        }),
        getTicketsForBooking: async () => ({ success: true, data: [] }),
        getPaymentSummary: async () => ({ success: true, data: null }),
        clearSessionCache: clearCacheSpy
      };

      const ui = render(
        <MyBookingsScreen
          testAuthenticatedUserId={aliceId}
          testHistoryService={service}
        />
      );
      await waitFor(() => {
        expect(ui.getByTestId('my-bookings-error-notice')).toBeTruthy();
      });

      shouldFail = false;
      fireEvent.press(ui.getByTestId('my-bookings-retry-button'));
      await waitFor(() => {
        expect(ui.getByTestId('booking-history-card-bkg-alice-1')).toBeTruthy();
      });

      // Logout clears cached user records immediately
      ui.rerender(
        <MyBookingsScreen
          testAuthenticatedUserId={null}
          testHistoryService={service}
        />
      );
      expect(ui.getByTestId('my-bookings-guest-guard')).toBeTruthy();
      expect(ui.queryByTestId('booking-history-card-bkg-alice-1')).toBeNull();
      expect(clearCacheSpy).toHaveBeenCalled();
    });

    it('TC-05.5.3-04: isolates stale in-flight responses when switching accounts', async () => {
      let resolveAlice!: (val: Awaited<ReturnType<BookingHistoryService['listMyBookings']>>) => void;
      const service: BookingHistoryService = {
        listMyBookings: () =>
          new Promise((resolve) => {
            resolveAlice = resolve;
          }),
        getBookingDetails: async () => ({
          success: false,
          error: { code: 'BOOKING_NOT_FOUND', message: 'Not found' }
        }),
        getTicketsForBooking: async () => ({ success: true, data: [] }),
        getPaymentSummary: async () => ({ success: true, data: null }),
        clearSessionCache: jest.fn()
      };

      const ui = render(
        <MyBookingsScreen
          testAuthenticatedUserId={aliceId}
          testHistoryService={service}
        />
      );

      // Switch to Bob before Alice's request resolves
      const bobService: BookingHistoryService = {
        ...service,
        listMyBookings: async () => ({
          success: true,
          data: {
            items: [makeHistoryEntry({ bookingId: 'bkg-bob-1' })],
            nextCursor: null,
            hasMore: false
          }
        })
      };

      ui.rerender(
        <MyBookingsScreen
          testAuthenticatedUserId={bobId}
          testHistoryService={bobService}
        />
      );

      // Resolve Alice's stale promise — must NOT overwrite Bob's view
      resolveAlice({
        success: true,
        data: {
          items: [makeHistoryEntry({ bookingId: 'bkg-alice-stale' })],
          nextCursor: null,
          hasMore: false
        }
      });

      await waitFor(() => {
        expect(ui.queryByTestId('booking-history-card-bkg-alice-stale')).toBeNull();
      });
    });
  });

  describe('3. Booking Details Screen Status Distinctions', () => {
    it('TC-05.5.3-05: distinguishes held reservation from confirmed and shows paid-awaiting-operator notice', async () => {
      const makeDetailService = (entry: BookingHistoryEntry): BookingHistoryService => ({
        listMyBookings: async () => ({
          success: true,
          data: { items: [entry], nextCursor: null, hasMore: false }
        }),
        getBookingDetails: async () => ({ success: true, data: entry }),
        getTicketsForBooking: async () => ({ success: true, data: [] }),
        getPaymentSummary: async () => ({ success: true, data: null }),
        clearSessionCache: jest.fn()
      });

      const heldUi = render(
        <BookingDetailScreen
          testBookingId="bkg-held"
          testAuthenticatedUserId={aliceId}
          testHistoryService={makeDetailService(
            makeHistoryEntry({ bookingStatus: 'held', paymentStatus: 'succeeded', operatorConfirmed: false })
          )}
        />
      );
      await waitFor(() => {
        expect(heldUi.getByTestId('booking-detail-hold-notice')).toBeTruthy();
        expect(heldUi.getByTestId('booking-detail-operator-pending')).toBeTruthy();
      });

      const reconUi = render(
        <BookingDetailScreen
          testBookingId="bkg-recon"
          testAuthenticatedUserId={aliceId}
          testHistoryService={makeDetailService(
            makeHistoryEntry({ bookingStatus: 'expired', paymentStatus: 'reconciliation_required' })
          )}
        />
      );
      await waitFor(() => {
        expect(reconUi.getByTestId('booking-detail-reconciliation-notice')).toBeTruthy();
      });
    });
  });

  describe('4. My Tickets & Ticket Detail QR Presentation Security', () => {
    it('TC-05.5.3-06: shows unavailable notice when TicketService is unconfigured and denies guests', async () => {
      const guestTickets = render(<MyTicketsScreen testAuthenticatedUserId={null} />);
      expect(guestTickets.getByTestId('my-tickets-guest-guard')).toBeTruthy();

      const unavailTickets = render(
        <MyTicketsScreen
          testAuthenticatedUserId={aliceId}
          testTicketService={new UnavailableTicketService()}
        />
      );
      await waitFor(() => {
        expect(unavailTickets.getByTestId('my-tickets-unavailable-notice')).toBeTruthy();
      });
    });

    it('TC-05.5.3-07: displays QR credential only for valid issued ticket and hides QR for used or void tickets', async () => {
      const makeTicketService = (ticket: Ticket): TicketService => ({
        getReadiness: async () => ({
          success: true,
          data: { readiness: 'ready', issuingAuthorityConfigured: true }
        }),
        getTicketsForBooking: async () => ({ success: true, data: [ticket] }),
        getTicketById: async () => ({ success: true, data: ticket }),
        getTicketVerificationStatus: async () => ({
          success: true,
          data: {
            ticketId: ticket.id,
            status: ticket.status,
            isRevoked: ticket.status === 'void',
            isExpired: false,
            credentialVersion: 1,
            verificationKeyId: 'kid-v1',
            verifiedAt: null
          }
        }),
        getTicketHistory: async () => ({
          success: true,
          data: { items: [ticket], totalCount: 1, nextCursor: null }
        })
      });

      const validUi = render(
        <TicketDetailScreen
          testTicketId="tkt-valid"
          testAuthenticatedUserId={aliceId}
          testTicketService={makeTicketService(makeTicket({ status: 'valid' }))}
        />
      );
      await waitFor(() => {
        expect(validUi.getByTestId('ticket-qr-credential-container')).toBeTruthy();
      });

      const usedUi = render(
        <TicketDetailScreen
          testTicketId="tkt-used"
          testAuthenticatedUserId={aliceId}
          testTicketService={makeTicketService(makeTicket({ status: 'used' }))}
        />
      );
      await waitFor(() => {
        expect(usedUi.getByTestId('ticket-qr-disabled-notice')).toBeTruthy();
      });
      expect(usedUi.queryByTestId('ticket-qr-credential-container')).toBeNull();

      const voidUi = render(
        <TicketDetailScreen
          testTicketId="tkt-void"
          testAuthenticatedUserId={aliceId}
          testTicketService={makeTicketService(makeTicket({ status: 'void' }))}
        />
      );
      await waitFor(() => {
        expect(voidUi.getByTestId('ticket-qr-disabled-notice')).toBeTruthy();
      });
      expect(voidUi.queryByTestId('ticket-qr-credential-container')).toBeNull();
    });
  });
});
