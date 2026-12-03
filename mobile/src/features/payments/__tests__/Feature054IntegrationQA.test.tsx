/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.4: End-to-End Integration, Security & Accessibility QA Suite
 */

import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import SecureCheckoutScreen from '../../../../app/booking/checkout';
import {
  createPaymentService,
  RemotePaymentService,
  UnavailablePaymentService,
  validateCheckoutRequest,
  validateHostedCheckoutUrl
} from '../services';
import { BookingService, BookingResult } from '../../booking/services/BookingService';
import { Booking } from '../../booking/types/bookingTypes';
import { processPaymentHttpRequest } from '../../../../../supabase/functions/booking-payments';
import {
  TestDoublePaymentProvider,
  UnconfiguredPaymentProvider
} from '../../../../../supabase/functions/booking-payments/services/paymentProvider';
import { TestDoublePaymentRepository } from '../../../../../supabase/functions/booking-payments/services/paymentRepository';
import { handlePaymentWebhookHttpRequest } from '../../../../../supabase/functions/payment-webhooks';
import { TestDoubleWebhookVerifier } from '../../../../../supabase/functions/payment-webhooks/verification/PaymentWebhookVerifier';
import { UnconfiguredWebhookVerifier } from '../../../../../supabase/functions/payment-webhooks/verification/UnconfiguredWebhookVerifier';
import { TestDoubleWebhookEventRepository } from '../../../../../supabase/functions/payment-webhooks/services/webhookEventRepository';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    replace: jest.fn(),
    canGoBack: () => true
  }),
  useLocalSearchParams: () => ({})
}));

describe('Feature 05.4 — Final End-to-End Security, Integration & Accessibility QA', () => {
  const aliceId = '00000000-0000-0000-0000-0000000000a1';
  const bobId = '00000000-0000-0000-0000-0000000000b2';
  const heldBookingId = 'f5441111-1111-1111-1111-111111111111';
  const expiredBookingId = 'f5442222-2222-2222-2222-222222222222';
  const cancelledBookingId = 'f5443333-3333-3333-3333-333333333333';

  const mockJwtVerifier = async (authHeader: string | null) => {
    if (authHeader === 'Bearer alice-jwt') return { userId: aliceId };
    if (authHeader === 'Bearer bob-jwt') return { userId: bobId };
    return { userId: null, error: 'Unauthorized' };
  };

  describe('A. Payment Foundation & Production Fail-Closed Defaults', () => {
    it('QA-05.4-01: production createPaymentService() defaults to UnavailablePaymentService', async () => {
      const service = createPaymentService();
      expect(service).toBeInstanceOf(UnavailablePaymentService);
      const readiness = await service.getReadiness();
      expect(readiness.success).toBe(true);
      if (readiness.success) {
        expect(readiness.data.readiness).toBe('not_configured');
        expect(readiness.data.providerCode).toBe('unconfigured');
      }
    });

    it('QA-05.4-02: rejects raw card fields, client-supplied amounts, and unsafe checkout URLs', () => {
      const cardInput = validateCheckoutRequest({
        bookingId: heldBookingId,
        idempotencyKey: 'idem-valid-000001',
        cardNumber: '4111111111111111'
      });
      expect(cardInput.success).toBe(false);
      if (!cardInput.success) {
        expect(cardInput.error.code).toBe('SENSITIVE_INPUT_REJECTED');
      }

      const badUrl = validateHostedCheckoutUrl('http://sandbox.payhere.lk/pay', 'payhere');
      expect(badUrl.success).toBe(false);

      const untrustedHost = validateHostedCheckoutUrl('https://evil.example.com/pay', 'payhere');
      expect(untrustedHost.success).toBe(false);

      const safeUrl = validateHostedCheckoutUrl('https://sandbox.payhere.lk/pay/checkout', 'payhere');
      expect(safeUrl.success).toBe(true);
    });
  });

  describe('B. Checkout Session Security & Idempotency', () => {
    let provider: TestDoublePaymentProvider;
    let repository: TestDoublePaymentRepository;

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
            totalAmountMinorUnits: 420000,
            currency: 'LKR',
            status: 'held',
            holdExpiresAt: '2099-12-31T23:59:59Z'
          },
          {
            id: expiredBookingId,
            userId: aliceId,
            totalAmountMinorUnits: 420000,
            currency: 'LKR',
            status: 'held',
            holdExpiresAt: '2020-01-01T00:00:00Z'
          },
          {
            id: cancelledBookingId,
            userId: aliceId,
            totalAmountMinorUnits: 420000,
            currency: 'LKR',
            status: 'cancelled',
            holdExpiresAt: '2099-12-31T23:59:59Z'
          }
        ]
      });
    });

    it('QA-05.4-03: enforces ownership, expired/cancelled hold rejection, and server-authoritative amount', async () => {
      const ctx = { provider, repository, jwtVerifier: mockJwtVerifier };

      // Bob cannot initiate checkout for Alice's held booking
      const bobRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer bob-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: 'idem-bob-hijack-0001' }
          })
        },
        ctx
      );
      expect(bobRes.status).toBe(404);

      // Expired hold rejected
      const expRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: expiredBookingId, idempotencyKey: 'idem-exp-qa-000001' }
          })
        },
        ctx
      );
      expect(expRes.status).toBe(409);

      // Cancelled hold rejected
      const canRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: cancelledBookingId, idempotencyKey: 'idem-can-qa-000001' }
          })
        },
        ctx
      );
      expect(canRes.status).toBe(409);

      // Client-supplied amount tampering is rejected
      const tamperedRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: {
              bookingId: heldBookingId,
              idempotencyKey: 'idem-alice-tamper-0001',
              amountMinorUnits: 1
            }
          })
        },
        ctx
      );
      expect(tamperedRes.status).toBe(400);

      // Valid held booking uses server booking total (420000 LKR)
      const okRes = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: {
              bookingId: heldBookingId,
              idempotencyKey: 'idem-alice-ok-0001'
            }
          })
        },
        ctx
      );
      expect(okRes.status).toBe(201);
      const parsed = JSON.parse(okRes.body);
      expect(parsed.data.authoritativeAmountMinorUnits).toBe(420000);
      expect(parsed.data.currency).toBe('LKR');
    });

    it('QA-05.4-04: fails closed when backend provider is UnconfiguredPaymentProvider', async () => {
      const res = await processPaymentHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'create_checkout_session',
            payload: { bookingId: heldBookingId, idempotencyKey: 'idem-unconf-0001' }
          })
        },
        {
          provider: new UnconfiguredPaymentProvider(),
          repository,
          jwtVerifier: mockJwtVerifier
        }
      );
      expect(res.status).toBe(503);
      expect(JSON.parse(res.body).error.code).toBe('NOT_CONFIGURED');
    });
  });

  describe('C. End-to-End Webhook Spoofing, Reconciliation & Lifecycle Safety', () => {
    it('QA-05.4-05: rejects client spoofing (signature_verified: true without signature) and enforces fail-closed verifier', async () => {
      const spoofedBody = JSON.stringify({
        providerEventId: 'evt-spoof-001',
        eventType: 'payment.succeeded',
        paymentIntentId: 'pi-spoof-001',
        observedStatus: 'succeeded',
        observedAmountMinorUnits: 420000,
        observedCurrency: 'LKR',
        signature_verified: true,
        environment: 'sandbox',
        eventTimestamp: new Date().toISOString()
      });

      const verifier = new TestDoubleWebhookVerifier({
        expectedSecret: 'qa-secret',
        providerCode: 'payhere',
        expectedEnvironment: 'sandbox'
      });
      const repository = new TestDoubleWebhookEventRepository();

      const spoofRes = await handlePaymentWebhookHttpRequest(
        { method: 'POST', headers: {}, rawBody: spoofedBody },
        { verifier, repository }
      );
      expect(spoofRes.status).toBe(401);

      const unconfRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': `test-sig:qa-secret:${spoofedBody.length}` },
          rawBody: spoofedBody
        },
        { verifier: new UnconfiguredWebhookVerifier(), repository }
      );
      expect(unconfRes.status).toBe(503);
    });
  });

  describe('D. SecureCheckoutScreen Accessibility & Non-Issuance Guarantees', () => {
    const activeBooking: Booking = {
      id: heldBookingId,
      userId: aliceId,
      departureId: 'dep-qa-1',
      passengerCount: 2,
      fareQuoteId: 'q-qa-1',
      confirmedAmountMinorUnits: 420000,
      currency: 'LKR',
      status: 'held',
      idempotencyKey: 'idem-qa-ui-0001',
      expiresAt: '2099-12-31T23:59:59Z',
      createdAt: '2026-12-03T00:00:00Z',
      updatedAt: '2026-12-03T00:00:00Z'
    };

    const mockBookingService: BookingService = {
      getBooking: async (): Promise<BookingResult<Booking>> => ({
        success: true,
        data: activeBooking
      }),
      requestReservation: async () => ({
        success: false,
        error: { code: 'NOT_CONFIGURED', message: 'N/A' }
      }),
      cancelReservation: async () => ({
        success: false,
        error: { code: 'NOT_CONFIGURED', message: 'N/A' }
      }),
      getTickets: async () => ({
        success: false,
        error: { code: 'NOT_CONFIGURED', message: 'N/A' }
      })
    };

    it('QA-05.4-06: exposes accessible disabled state when unavailable and distinguishes verified payment from confirmed ticket', async () => {
      const unavailableScreen = render(
        <SecureCheckoutScreen
          testBookingId={heldBookingId}
          testBookingService={mockBookingService}
          testPaymentService={new UnavailablePaymentService()}
        />
      );

      await waitFor(() => {
        expect(unavailableScreen.getByTestId('checkout-pay-button').props.accessibilityState?.disabled).toBe(true);
      });
      expect(unavailableScreen.queryByText(/Digital Ticket Issued/i)).toBeNull();

      const succeededPaymentService = new RemotePaymentService({
        customInvoker: async (action) => {
          if (action === 'readiness') {
            return {
              success: true,
              data: {
                providerCode: 'payhere',
                readiness: 'ready',
                supportedCurrencies: ['LKR'],
                supportsHostedCheckout: true,
                supportsRefunds: false
              }
            };
          }
          if (action === 'get_payment_status') {
            return {
              success: true,
              data: {
                id: 'pi-qa-001',
                bookingId: heldBookingId,
                userId: aliceId,
                amountMinorUnits: 420000,
                currency: 'LKR',
                providerCode: 'payhere',
                providerSessionId: 'sess-qa-001',
                status: 'succeeded',
                idempotencyKey: 'idem-qa-ui-0002',
                createdAt: '2026-12-03T00:00:00Z',
                updatedAt: '2026-12-03T00:00:00Z'
              }
            };
          }
          return { success: false, error: { code: 'NOT_CONFIGURED', message: 'N/A' } };
        }
      });

      const verifiedScreen = render(
        <SecureCheckoutScreen
          testBookingId={heldBookingId}
          testBookingService={mockBookingService}
          testPaymentService={succeededPaymentService}
          testPaymentIntentId="pi-qa-001"
          testReturnSignal={true}
        />
      );

      await waitFor(() => {
        expect(verifiedScreen.getByText('Payment Verified — Awaiting Operator Confirmation')).toBeTruthy();
      });
      expect(verifiedScreen.queryByText(/Digital Ticket Issued/i)).toBeNull();
    });
  });
});
