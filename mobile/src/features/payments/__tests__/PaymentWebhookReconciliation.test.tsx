/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.3: Verified Payment Webhooks, Reconciliation & Payment Lifecycle Tests
 */

import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import SecureCheckoutScreen from '../../../../app/booking/checkout';
import { RemotePaymentService } from '../services';
import { BookingService, BookingResult } from '../../booking/services/BookingService';
import { Booking } from '../../booking/types/bookingTypes';
import { handlePaymentWebhookHttpRequest } from '../../../../../supabase/functions/payment-webhooks';
import { TestDoubleWebhookVerifier } from '../../../../../supabase/functions/payment-webhooks/verification/PaymentWebhookVerifier';
import { UnconfiguredWebhookVerifier } from '../../../../../supabase/functions/payment-webhooks/verification/UnconfiguredWebhookVerifier';
import {
  TestDoubleWebhookEventRepository,
  UnconfiguredWebhookEventRepository
} from '../../../../../supabase/functions/payment-webhooks/services/webhookEventRepository';
import { UnconfiguredPaymentStatusReconciler } from '../../../../../supabase/functions/payment-webhooks/services/paymentReconciliation';
import { MAX_WEBHOOK_PAYLOAD_BYTES } from '../../../../../supabase/functions/payment-webhooks/validation/webhookValidation';
import { PaymentIntentRecord } from '../types/paymentTypes';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    replace: jest.fn(),
    canGoBack: () => true
  }),
  useLocalSearchParams: () => ({})
}));

describe('Feature 05.4.3 — Verified Payment Webhooks, Reconciliation & Payment Lifecycle', () => {
  const userId = '00000000-0000-0000-0000-0000000000a1';
  const heldBookingId = 'dddd1111-1111-1111-1111-111111111111';
  const expiredBookingId = 'dddd2222-2222-2222-2222-222222222222';
  const cancelledBookingId = 'dddd3333-3333-3333-3333-333333333333';

  const heldIntentId = 'eeee1111-1111-1111-1111-111111111111';
  const expiredIntentId = 'eeee2222-2222-2222-2222-222222222222';
  const cancelledIntentId = 'eeee3333-3333-3333-3333-333333333333';

  const secret = 'test-only-webhook-secret';
  const signBody = (rawBody: string, secretOverride = secret): string =>
    `test-sig:${secretOverride}:${rawBody.length}`;

  const makeWebhookBody = (overrides: Record<string, unknown> = {}): string =>
    JSON.stringify({
      providerEventId: 'evt-payhere-001',
      eventType: 'payment.succeeded',
      paymentIntentId: heldIntentId,
      providerSessionId: 'sess-held-001',
      observedStatus: 'succeeded',
      observedAmountMinorUnits: 350000,
      observedCurrency: 'LKR',
      environment: 'sandbox',
      eventTimestamp: new Date().toISOString(),
      ...overrides
    });

  let verifier: TestDoubleWebhookVerifier;
  let repository: TestDoubleWebhookEventRepository;

  beforeEach(() => {
    verifier = new TestDoubleWebhookVerifier({
      expectedSecret: secret,
      providerCode: 'payhere',
      expectedEnvironment: 'sandbox'
    });

    const baseIntent: Omit<PaymentIntentRecord, 'id' | 'bookingId' | 'providerSessionId'> = {
      userId,
      amountMinorUnits: 350000,
      currency: 'LKR',
      providerCode: 'payhere',
      status: 'pending',
      idempotencyKey: 'idem-0001-0000-0000-000000000001',
      createdAt: '2026-12-03T10:00:00Z',
      updatedAt: '2026-12-03T10:00:00Z'
    };

    repository = new TestDoubleWebhookEventRepository({
      initialBookings: [
        {
          id: heldBookingId,
          userId,
          status: 'held',
          holdExpiresAt: '2099-12-31T23:59:59Z'
        },
        {
          id: expiredBookingId,
          userId,
          status: 'expired',
          holdExpiresAt: '2020-01-01T00:00:00Z'
        },
        {
          id: cancelledBookingId,
          userId,
          status: 'cancelled',
          holdExpiresAt: '2099-12-31T23:59:59Z'
        }
      ],
      initialIntents: [
        {
          ...baseIntent,
          id: heldIntentId,
          bookingId: heldBookingId,
          providerSessionId: 'sess-held-001'
        },
        {
          ...baseIntent,
          id: expiredIntentId,
          bookingId: expiredBookingId,
          providerSessionId: 'sess-expired-001',
          idempotencyKey: 'idem-0002-0000-0000-000000000002'
        },
        {
          ...baseIntent,
          id: cancelledIntentId,
          bookingId: cancelledBookingId,
          providerSessionId: 'sess-cancelled-001',
          idempotencyKey: 'idem-0003-0000-0000-000000000003'
        }
      ]
    });
  });

  describe('Webhook Signature, Replay & Input Verification', () => {
    it('TC-05.4.3-01: rejects missing or invalid webhook signatures before trusting payload', async () => {
      const rawBody = makeWebhookBody();

      const missingRes = await handlePaymentWebhookHttpRequest(
        { method: 'POST', headers: {}, rawBody },
        { verifier, repository }
      );
      expect(missingRes.status).toBe(401);
      expect(JSON.parse(missingRes.body).errorCode).toBe('UNAUTHORIZED');

      const invalidRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': 'test-sig:wrong-secret:10' },
          rawBody
        },
        { verifier, repository }
      );
      expect(invalidRes.status).toBe(401);
      expect(JSON.parse(invalidRes.body).errorCode).toBe('UNAUTHORIZED');
    });

    it('TC-05.4.3-02: rejects tampered raw body when signature does not match modified bytes', async () => {
      const originalBody = makeWebhookBody({ observedAmountMinorUnits: 350000 });
      const tamperedBody = makeWebhookBody({ observedAmountMinorUnits: 1 });

      const res = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(originalBody) },
          rawBody: tamperedBody
        },
        { verifier, repository }
      );

      expect(res.status).toBe(401);
      expect(JSON.parse(res.body).errorCode).toBe('UNAUTHORIZED');
    });

    it('TC-05.4.3-03: fails closed with 503 NOT_CONFIGURED when verifier or repository is unconfigured', async () => {
      const rawBody = makeWebhookBody();
      const res = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(rawBody) },
          rawBody
        },
        {
          verifier: new UnconfiguredWebhookVerifier(),
          repository: new UnconfiguredWebhookEventRepository()
        }
      );

      expect(res.status).toBe(503);
      expect(JSON.parse(res.body).errorCode).toBe('NOT_CONFIGURED');
    });

    it('TC-05.4.3-04: rejects wrong environment and expired timestamps', async () => {
      const wrongEnvBody = makeWebhookBody({ environment: 'production' });
      const wrongEnvRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(wrongEnvBody) },
          rawBody: wrongEnvBody
        },
        { verifier, repository }
      );
      expect(wrongEnvRes.status).toBe(400);

      const staleTimestamp = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const staleBody = makeWebhookBody({ eventTimestamp: staleTimestamp });
      const staleRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(staleBody) },
          rawBody: staleBody
        },
        { verifier, repository }
      );
      expect(staleRes.status).toBe(401);
    });

    it('TC-05.4.3-05: rejects non-POST methods, oversized payloads, and unsupported event types', async () => {
      const getRes = await handlePaymentWebhookHttpRequest(
        { method: 'GET', headers: {}, rawBody: '' },
        { verifier, repository }
      );
      expect(getRes.status).toBe(405);

      const oversizedBody = 'x'.repeat(MAX_WEBHOOK_PAYLOAD_BYTES + 1);
      const oversizedRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(oversizedBody) },
          rawBody: oversizedBody
        },
        { verifier, repository }
      );
      expect(oversizedRes.status).toBe(413);

      const unsupportedBody = makeWebhookBody({ eventType: 'refund.succeeded' });
      const unsupportedRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(unsupportedBody) },
          rawBody: unsupportedBody
        },
        { verifier, repository }
      );
      expect(unsupportedRes.status).toBe(400);
    });
  });

  describe('Transactional Reconciliation, Idempotency & Late-Payment Safety', () => {
    it('TC-05.4.3-06: marks valid webhook payment succeeded on held booking without auto-confirming booking', async () => {
      const rawBody = makeWebhookBody();
      const res = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(rawBody) },
          rawBody
        },
        { verifier, repository }
      );

      expect(res.status).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.received).toBe(true);
      expect(body.processingStatus).toBe('processed');
      expect(body.reconciliationOutcome).toBe('matched_confirmed');
      expect(repository.getIntent(heldIntentId)?.status).toBe('succeeded');
      expect(repository.getBooking(heldBookingId)?.status).toBe('held');
    });

    it('TC-05.4.3-07: ignores exact duplicate webhook replay idempotently and rejects conflicting event IDs', async () => {
      const rawBody = makeWebhookBody({ providerEventId: 'evt-dup-001' });
      const first = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(rawBody) },
          rawBody
        },
        { verifier, repository }
      );
      expect(first.status).toBe(200);

      const duplicate = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(rawBody) },
          rawBody
        },
        { verifier, repository }
      );
      expect(duplicate.status).toBe(200);
      const dupBody = JSON.parse(duplicate.body);
      expect(dupBody.isDuplicate).toBe(true);
      expect(dupBody.processingStatus).toBe('ignored_duplicate');

      const conflictingBody = makeWebhookBody({
        providerEventId: 'evt-dup-001',
        observedAmountMinorUnits: 999999
      });
      const conflict = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(conflictingBody) },
          rawBody: conflictingBody
        },
        { verifier, repository }
      );
      expect(conflict.status).toBe(409);
      expect(JSON.parse(conflict.body).errorCode).toBe('IDEMPOTENCY_CONFLICT');
    });

    it('TC-05.4.3-08: quarantines amount or currency mismatch as reconciliation_required', async () => {
      const mismatchBody = makeWebhookBody({
        providerEventId: 'evt-mismatch-001',
        observedAmountMinorUnits: 120000
      });
      const res = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(mismatchBody) },
          rawBody: mismatchBody
        },
        { verifier, repository }
      );

      expect(res.status).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.processingStatus).toBe('reconciliation_required');
      expect(body.reconciliationOutcome).toBe('amount_mismatch');
      expect(repository.getIntent(heldIntentId)?.status).toBe('reconciliation_required');
    });

    it('TC-05.4.3-09: quarantines unknown payment intent and ignores out-of-order pending regression', async () => {
      const missingBody = makeWebhookBody({
        providerEventId: 'evt-missing-001',
        paymentIntentId: 'ffff9999-9999-9999-9999-999999999999',
        providerSessionId: 'sess-does-not-exist'
      });
      const missingRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(missingBody) },
          rawBody: missingBody
        },
        { verifier, repository }
      );
      expect(missingRes.status).toBe(200);
      expect(JSON.parse(missingRes.body).processingStatus).toBe('reconciliation_required');
      expect(JSON.parse(missingRes.body).reconciliationOutcome).toBe('manual_review_required');

      const successBody = makeWebhookBody({ providerEventId: 'evt-order-1' });
      await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(successBody) },
          rawBody: successBody
        },
        { verifier, repository }
      );

      const stalePendingBody = makeWebhookBody({
        providerEventId: 'evt-order-2',
        eventType: 'payment.pending',
        observedStatus: 'pending'
      });
      const outOfOrderRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(stalePendingBody) },
          rawBody: stalePendingBody
        },
        { verifier, repository }
      );
      expect(outOfOrderRes.status).toBe(200);
      expect(repository.getIntent(heldIntentId)?.status).toBe('succeeded');
    });

    it('TC-05.4.3-10: handles late payment after expired or cancelled hold without resurrecting hold', async () => {
      const expiredBody = makeWebhookBody({
        providerEventId: 'evt-late-expired',
        paymentIntentId: expiredIntentId,
        providerSessionId: 'sess-expired-001'
      });
      const expiredRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(expiredBody) },
          rawBody: expiredBody
        },
        { verifier, repository }
      );
      expect(expiredRes.status).toBe(200);
      expect(JSON.parse(expiredRes.body).reconciliationOutcome).toBe('late_payment_hold_expired');
      expect(repository.getIntent(expiredIntentId)?.status).toBe('reconciliation_required');
      expect(repository.getBooking(expiredBookingId)?.status).toBe('expired');

      const cancelledBody = makeWebhookBody({
        providerEventId: 'evt-late-cancelled',
        paymentIntentId: cancelledIntentId,
        providerSessionId: 'sess-cancelled-001'
      });
      const cancelledRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(cancelledBody) },
          rawBody: cancelledBody
        },
        { verifier, repository }
      );
      expect(cancelledRes.status).toBe(200);
      expect(JSON.parse(cancelledRes.body).reconciliationOutcome).toBe('late_payment_hold_expired');
      expect(repository.getIntent(cancelledIntentId)?.status).toBe('reconciliation_required');
      expect(repository.getBooking(cancelledBookingId)?.status).toBe('cancelled');
    });

    it('TC-05.4.3-11: returns 500 on database error and fails closed on UnconfiguredPaymentStatusReconciler', async () => {
      repository.setSimulateDbFailure(true);
      const rawBody = makeWebhookBody({ providerEventId: 'evt-db-fail' });
      const dbFailRes = await handlePaymentWebhookHttpRequest(
        {
          method: 'POST',
          headers: { 'x-waymark-test-signature': signBody(rawBody) },
          rawBody
        },
        { verifier, repository }
      );
      expect(dbFailRes.status).toBe(500);
      expect(JSON.parse(dbFailRes.body).errorCode).toBe('PROVIDER_UNAVAILABLE');

      const reconciler = new UnconfiguredPaymentStatusReconciler();
      expect(reconciler.isConfigured()).toBe(false);
      const reconResult = await reconciler.fetchAuthoritativeProviderStatus('sess-held-001');
      expect(reconResult.success).toBe(false);
      expect(reconResult.errorCode).toBe('NOT_CONFIGURED');
    });
  });

  describe('Checkout UI Reconciliation Status Display', () => {
    const activeBooking: Booking = {
      id: heldBookingId,
      userId,
      departureId: 'dep-001',
      passengerCount: 1,
      fareQuoteId: 'q-001',
      confirmedAmountMinorUnits: 350000,
      currency: 'LKR',
      status: 'held',
      idempotencyKey: 'book-idem-001',
      expiresAt: '2099-12-31T23:59:59Z',
      createdAt: '2026-12-03T00:00:00Z',
      updatedAt: '2026-12-03T00:00:00Z'
    };

    const createMockBookingService = (): BookingService => ({
      getBooking: async (): Promise<BookingResult<Booking>> => ({
        success: true,
        data: activeBooking
      }),
      requestReservation: async () => ({
        success: false,
        error: { code: 'NOT_CONFIGURED', message: 'Not needed' }
      }),
      cancelReservation: async () => ({
        success: false,
        error: { code: 'NOT_CONFIGURED', message: 'Not needed' }
      }),
      getTickets: async () => ({
        success: false,
        error: { code: 'NOT_CONFIGURED', message: 'Not needed' }
      })
    });

    const createStatusPaymentService = (status: PaymentIntentRecord['status']) =>
      new RemotePaymentService({
        customInvoker: async (action) => {
          if (action === 'readiness') {
            return {
              success: true,
              data: {
                providerCode: 'payhere',
                mode: 'sandbox',
                isConfigured: true,
                supportedCurrencies: ['LKR'],
                supportsWebhooks: true
              }
            };
          }
          if (action === 'get_payment_status') {
            return {
              success: true,
              data: {
                id: heldIntentId,
                bookingId: heldBookingId,
                userId,
                amountMinorUnits: 350000,
                currency: 'LKR',
                providerCode: 'payhere',
                providerSessionId: 'sess-held-001',
                status,
                idempotencyKey: 'idem-ui-0001',
                createdAt: '2026-12-03T00:00:00Z',
                updatedAt: '2026-12-03T00:00:00Z'
              }
            };
          }
          return { success: false, error: { code: 'NOT_CONFIGURED', message: 'N/A' } };
        }
      });

    it('TC-05.4.3-12: renders reconciliation_required and verified-awaiting-operator states on SecureCheckoutScreen', async () => {
      const reconUi = render(
        <SecureCheckoutScreen
          testBookingId={heldBookingId}
          testBookingService={createMockBookingService()}
          testPaymentService={createStatusPaymentService('reconciliation_required')}
          testPaymentIntentId={heldIntentId}
          testReturnSignal={true}
        />
      );
      await waitFor(() => {
        expect(reconUi.getByText('Payment Requires Reconciliation')).toBeTruthy();
      });

      const verifiedUi = render(
        <SecureCheckoutScreen
          testBookingId={heldBookingId}
          testBookingService={createMockBookingService()}
          testPaymentService={createStatusPaymentService('succeeded')}
          testPaymentIntentId={heldIntentId}
          testReturnSignal={true}
        />
      );
      await waitFor(() => {
        expect(verifiedUi.getByText('Payment Verified — Awaiting Operator Confirmation')).toBeTruthy();
      });
    });
  });
});
