/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.2: Server-Side Checkout Sessions, URL Security & Checkout UI Tests
 */

import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import SecureCheckoutScreen from '../../../../app/booking/checkout';
import {
  RemotePaymentService,
  UnavailablePaymentService,
  validateHostedCheckoutUrl
} from '../services';
import { BookingService, BookingResult } from '../../booking/services/BookingService';
import { Booking } from '../../booking/types/bookingTypes';
import {
  processPaymentHttpRequest,
  PaymentEdgeFunctionContext
} from '../../../../../supabase/functions/booking-payments';
import {
  TestDoublePaymentProvider,
  UnconfiguredPaymentProvider
} from '../../../../../supabase/functions/booking-payments/services/paymentProvider';
import {
  TestDoublePaymentRepository,
  UnconfiguredPaymentRepository
} from '../../../../../supabase/functions/booking-payments/services/paymentRepository';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    replace: jest.fn(),
    canGoBack: () => true
  }),
  useLocalSearchParams: () => ({})
}));

describe('Feature 05.4.2 — Server-Side Checkout Sessions & Secure Checkout UI', () => {
  const aliceId = '00000000-0000-0000-0000-0000000000a1';
  const bobId = '00000000-0000-0000-0000-0000000000b2';
  const heldBookingId = 'cccc1111-1111-1111-1111-111111111111';
  const secondHeldBookingId = 'cccc4444-4444-4444-4444-444444444444';
  const expiredBookingId = 'cccc2222-2222-2222-2222-222222222222';
  const cancelledBookingId = 'cccc3333-3333-3333-3333-333333333333';

  const mockJwtVerifier = async (authHeader: string | null) => {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { userId: null, error: 'Missing Authorization header.' };
    }
    const token = authHeader.replace('Bearer ', '').trim();
    if (token === 'alice-jwt') return { userId: aliceId };
    if (token === 'bob-jwt') return { userId: bobId };
    return { userId: null, error: 'Invalid JWT.' };
  };

  let provider: TestDoublePaymentProvider;
  let repository: TestDoublePaymentRepository;
  let context: PaymentEdgeFunctionContext;

  beforeEach(() => {
    provider = new TestDoublePaymentProvider({
      providerCode: 'payhere',
      supportedCurrencies: ['LKR', 'USD']
    });
    repository = new TestDoublePaymentRepository({
      initialBookings: [
        {
          id: heldBookingId,
          userId: aliceId,
          totalAmountMinorUnits: 350000,
          currency: 'LKR',
          status: 'held',
          holdExpiresAt: '2099-12-31T23:59:59Z'
        },
        {
          id: secondHeldBookingId,
          userId: aliceId,
          totalAmountMinorUnits: 200000,
          currency: 'LKR',
          status: 'held',
          holdExpiresAt: '2099-12-31T23:59:59Z'
        },
        {
          id: expiredBookingId,
          userId: aliceId,
          totalAmountMinorUnits: 175000,
          currency: 'LKR',
          status: 'held',
          holdExpiresAt: '2020-01-01T00:00:00Z'
        },
        {
          id: cancelledBookingId,
          userId: aliceId,
          totalAmountMinorUnits: 175000,
          currency: 'LKR',
          status: 'cancelled',
          holdExpiresAt: '2099-12-31T23:59:59Z'
        }
      ]
    });
    context = {
      provider,
      repository,
      jwtVerifier: mockJwtVerifier
    };
  });

  // ==========================================================================
  // 1. EDGE FUNCTION AUTHENTICATION, OWNERSHIP & HOLD VALIDATION
  // ==========================================================================
  describe('1. Payment Edge Function Authentication, Ownership & Hold Security', () => {
    it('TC-05.4.2-01: rejects unauthenticated and invalid JWT checkout attempts', async () => {
      const noAuth = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: {},
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: 'idem-chk-test-00001' }
          })
        },
        context
      );
      expect(noAuth.status).toBe(401);

      const badJwt = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer bad-token' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: 'idem-chk-test-00001' }
          })
        },
        context
      );
      expect(badJwt.status).toBe(401);
    });

    it('TC-05.4.2-02: rejects other-user booking, expired hold, cancelled booking, and price tampering', async () => {
      // Bob attempts checkout on Alice's booking -> 404 BOOKING_NOT_FOUND
      const bobRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer bob-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: 'idem-chk-bob-000001' }
          })
        },
        context
      );
      expect(bobRes.status).toBe(404);
      expect(JSON.parse(bobRes.body).error.code).toBe('BOOKING_NOT_FOUND');

      // Expired hold -> 409 HOLD_EXPIRED
      const expRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: expiredBookingId, idempotencyKey: 'idem-chk-exp-000001' }
          })
        },
        context
      );
      expect(expRes.status).toBe(409);
      expect(JSON.parse(expRes.body).error.code).toBe('HOLD_EXPIRED');

      // Cancelled booking -> 409 INVALID_STATE_TRANSITION
      const cancRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: cancelledBookingId, idempotencyKey: 'idem-chk-canc-00001' }
          })
        },
        context
      );
      expect(cancRes.status).toBe(409);
      expect(JSON.parse(cancRes.body).error.code).toBe('INVALID_STATE_TRANSITION');

      // Price tampering -> 400 INVALID_REQUEST
      const tamperRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: {
              bookingId: heldBookingId,
              idempotencyKey: 'idem-chk-tamper-0001',
              amountMinorUnits: 1
            }
          })
        },
        context
      );
      expect(tamperRes.status).toBe(400);
      expect(JSON.parse(tamperRes.body).error.code).toBe('INVALID_REQUEST');
    });

    it('TC-05.4.2-03: fails closed with 503 NOT_CONFIGURED when provider or repository is unconfigured', async () => {
      const unconfRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: 'idem-chk-unconf-0001' }
          })
        },
        {
          provider: new UnconfiguredPaymentProvider(),
          repository: new UnconfiguredPaymentRepository(),
          jwtVerifier: mockJwtVerifier
        }
      );
      expect(unconfRes.status).toBe(503);
      expect(JSON.parse(unconfRes.body).error.code).toBe('NOT_CONFIGURED');
    });

    it('TC-05.4.2-04: creates authoritative checkout session, replays idempotently, and rejects conflicting key', async () => {
      const key = 'idem-chk-valid-000001';
      const firstRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: key }
          })
        },
        context
      );
      expect(firstRes.status).toBe(201);
      const firstBody = JSON.parse(firstRes.body);
      expect(firstBody.success).toBe(true);
      expect(firstBody.data.authoritativeAmountMinorUnits).toBe(350000);
      expect(firstBody.data.currency).toBe('LKR');
      expect(firstBody.data.status).toBe('requires_action');
      expect(firstBody.data.checkoutUrl).toMatch(/^https:\/\/sandbox\.payhere\.lk\//);

      // Idempotent replay returns same sessionId
      const replayRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: key }
          })
        },
        context
      );
      expect(replayRes.status).toBe(201);
      expect(JSON.parse(replayRes.body).data.sessionId).toBe(firstBody.data.sessionId);

      // Conflicting payload with same key -> 409 IDEMPOTENCY_CONFLICT
      const conflictRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: secondHeldBookingId, idempotencyKey: key }
          })
        },
        context
      );
      expect(conflictRes.status).toBe(409);
      expect(JSON.parse(conflictRes.body).error.code).toBe('IDEMPOTENCY_CONFLICT');

      // Status lookup enforces ownership
      const bobLookup = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer bob-jwt' },
          rawBody: JSON.stringify({
            action: 'get_payment_status',
            payload: { paymentIntentId: firstBody.data.paymentIntentId }
          })
        },
        context
      );
      expect(bobLookup.status).toBe(404);
    });

    it('TC-05.4.2-05: rejects unsafe provider checkout URLs and provider outages', async () => {
      const badProvider = new TestDoublePaymentProvider({ simulateInvalidResponse: true });
      const badUrlRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: 'idem-chk-badurl-0001' }
          })
        },
        { ...context, provider: badProvider }
      );
      expect(badUrlRes.status).toBe(400);

      provider.setSimulateOutage(true);
      const outageRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: 'idem-chk-outage-0001' }
          })
        },
        context
      );
      expect(outageRes.status).toBe(503);
      expect(JSON.parse(outageRes.body).error.code).toBe('PROVIDER_UNAVAILABLE');
    });
  });

  // ==========================================================================
  // 2. HOSTED CHECKOUT URL ALLOWLIST & REMOTE ADAPTER
  // ==========================================================================
  describe('2. Hosted Checkout URL Security & RemotePaymentService', () => {
    it('TC-05.4.2-06: rejects HTTP, javascript:, embedded credentials, and untrusted domains', () => {
      expect(validateHostedCheckoutUrl('http://sandbox.payhere.lk/pay', 'payhere').success).toBe(false);
      expect(validateHostedCheckoutUrl('javascript:alert(1)', 'payhere').success).toBe(false);
      expect(validateHostedCheckoutUrl('https://user:pass@sandbox.payhere.lk/pay', 'payhere').success).toBe(false);
      expect(validateHostedCheckoutUrl('https://evil-payhere.lk/pay', 'payhere').success).toBe(false);
      expect(validateHostedCheckoutUrl('https://sandbox.payhere.lk/pay/123', 'payhere').success).toBe(true);
    });

    it('TC-05.4.2-07: RemotePaymentService handles timeout safely without open handles', async () => {
      let timerRef: ReturnType<typeof setTimeout> | undefined;
      const remote = new RemotePaymentService({
        timeoutMs: 20,
        customInvoker: () =>
          new Promise((resolve) => {
            timerRef = setTimeout(() => resolve({ success: false, error: { code: 'PROVIDER_UNAVAILABLE', message: 'late' } }), 500);
          })
      });

      const res = await remote.createCheckoutSession({
        bookingId: heldBookingId,
        idempotencyKey: 'idem-chk-timeout-0001'
      });
      if (timerRef) clearTimeout(timerRef);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe('PROVIDER_UNAVAILABLE');
      }
    });
  });

  // ==========================================================================
  // 3. SECURE CHECKOUT MOBILE UI
  // ==========================================================================
  describe('3. SecureCheckoutScreen UI & Return Safety', () => {
    function createMockBookingService(booking: Booking | null): BookingService {
      return {
        getBooking: async (): Promise<BookingResult<Booking>> =>
          booking
            ? { success: true, data: booking }
            : { success: false, error: { code: 'BOOKING_NOT_FOUND', message: 'Booking not found.' } },
        requestReservation: async () => ({
          success: false,
          error: { code: 'NOT_CONFIGURED', message: 'Not used' }
        }),
        cancelReservation: async () => ({
          success: false,
          error: { code: 'NOT_CONFIGURED', message: 'Not used' }
        }),
        getTickets: async () => ({
          success: false,
          error: { code: 'NOT_CONFIGURED', message: 'Not configured' }
        })
      };
    }

    const activeBooking: Booking = {
      id: heldBookingId,
      userId: aliceId,
      departureId: 'dep-001',
      passengerCount: 2,
      fareQuoteId: 'q-001',
      confirmedAmountMinorUnits: 350000,
      currency: 'LKR',
      status: 'held',
      idempotencyKey: 'idem-chk-ui-000001',
      expiresAt: '2099-12-31T23:59:59Z',
      createdAt: '2026-12-03T00:00:00Z',
      updatedAt: '2026-12-03T00:00:00Z'
    };

    it('TC-05.4.2-08: renders missing booking guard when accessed without bookingId', () => {
      const { getByTestId } = render(<SecureCheckoutScreen />);
      expect(getByTestId('checkout-missing-booking-state')).toBeTruthy();
    });

    it('TC-05.4.2-09: renders disabled unavailable state when payment provider is not configured', async () => {
      const { getByTestId, getAllByText } = render(
        <SecureCheckoutScreen
          testBookingId={heldBookingId}
          testBookingService={createMockBookingService(activeBooking)}
          testPaymentService={new UnavailablePaymentService()}
        />
      );

      await waitFor(() => {
        expect(getByTestId('checkout-provider-unavailable-notice')).toBeTruthy();
      });
      expect(getAllByText('Secure payment is not available yet.').length).toBeGreaterThanOrEqual(1);
      expect(getByTestId('checkout-pay-button').props.accessibilityState?.disabled).toBe(true);
    });

    it('TC-05.4.2-10: renders expired hold notice and disables checkout when hold is expired', async () => {
      const expiredBooking: Booking = {
        ...activeBooking,
        status: 'expired',
        expiresAt: '2020-01-01T00:00:00Z'
      };
      const { getByTestId } = render(
        <SecureCheckoutScreen
          testBookingId={heldBookingId}
          testBookingService={createMockBookingService(expiredBooking)}
          testPaymentService={new UnavailablePaymentService()}
        />
      );

      await waitFor(() => {
        expect(getByTestId('checkout-hold-expired-notice')).toBeTruthy();
      });
      expect(getByTestId('checkout-pay-button').props.accessibilityState?.disabled).toBe(true);
    });

    it('TC-05.4.2-11: launches validated HTTPS checkout URL and shows pending status after return', async () => {
      const openedUrls: string[] = [];
      const remotePayment = new RemotePaymentService({
        customInvoker: async (action, payload) => {
          const httpRes = await processPaymentHttpRequest(
            {
              method: 'POST',
              headers: { authorization: 'Bearer alice-jwt' },
              rawBody: JSON.stringify({ action, payload })
            },
            context
          );
          const body = JSON.parse(httpRes.body);
          if (!body.success) return { success: false, error: body.error };
          return { success: true, data: body.data };
        }
      });

      const { getByTestId, queryByTestId } = render(
        <SecureCheckoutScreen
          testBookingId={heldBookingId}
          testBookingService={createMockBookingService(activeBooking)}
          testPaymentService={remotePayment}
          testOpenUrl={async (url) => {
            openedUrls.push(url);
          }}
        />
      );

      await waitFor(() => {
        expect(getByTestId('checkout-pay-button').props.accessibilityState?.disabled).toBe(false);
      });

      fireEvent.press(getByTestId('checkout-pay-button'));

      await waitFor(() => {
        expect(openedUrls.length).toBe(1);
      });
      expect(openedUrls[0]).toMatch(/^https:\/\/sandbox\.payhere\.lk\//);
      expect(getByTestId('checkout-session-pending-card')).toBeTruthy();
      // Never shows raw card inputs
      expect(queryByTestId('card-number-input')).toBeNull();
    });

    it('TC-05.4.2-12: browser return queries server status and never marks succeeded from return signal', async () => {
      const remotePayment = new RemotePaymentService({
        customInvoker: async (action) => {
          if (action === 'readiness') {
            return { success: true, data: provider.getCapability() };
          }
          if (action === 'get_payment_status') {
            return {
              success: true,
              data: {
                id: 'pi-return-001',
                bookingId: heldBookingId,
                userId: aliceId,
                amountMinorUnits: 350000,
                currency: 'LKR',
                providerCode: 'payhere',
                providerSessionId: 'sess_return_001',
                status: 'processing',
                idempotencyKey: 'idem-return-0001',
                createdAt: '2026-12-03T00:00:00Z',
                updatedAt: '2026-12-03T00:00:00Z'
              }
            };
          }
          return { success: false, error: { code: 'NOT_CONFIGURED', message: 'N/A' } };
        }
      });

      const { getByTestId, getByText } = render(
        <SecureCheckoutScreen
          testBookingId={heldBookingId}
          testBookingService={createMockBookingService(activeBooking)}
          testPaymentService={remotePayment}
          testPaymentIntentId="pi-return-001"
          testReturnSignal={true}
        />
      );

      await waitFor(() => {
        expect(getByTestId('checkout-return-status-notice')).toBeTruthy();
      });
      expect(getByText('Payment Pending Verification')).toBeTruthy();
    });
  });
});
