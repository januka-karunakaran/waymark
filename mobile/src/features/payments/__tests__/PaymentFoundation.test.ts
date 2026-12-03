/**
 * Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
 * Task 05.4.1: Payment Foundation, Validation, Security & Schema Tests
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  createPaymentService,
  CURRENCY_EXPONENTS,
  getCurrencyExponent,
  MAX_PAYMENT_MINOR_UNITS,
  sanitizePaymentError,
  UnavailablePaymentService,
  validateCheckoutRequest,
  validateCurrencyCode,
  validateMinorUnitAmount,
  validateProviderSessionReference
} from '../services';

describe('Feature 05.4.1 — Payment Gateway Architecture & Secure Foundation', () => {
  const rootDir = path.resolve(__dirname, '../../../../../');
  const paymentMigrationPath = path.join(
    rootDir,
    'supabase/migrations/20261203180000_waymark_payment_foundation.sql'
  );
  const paymentPgTapPath = path.join(
    rootDir,
    'supabase/tests/feature_05_4_payment_security.test.sql'
  );

  describe('1. UnavailablePaymentService & Safe Factory Defaults', () => {
    it('TC-05.4.1-01: createPaymentService returns UnavailablePaymentService by default', async () => {
      const service = createPaymentService();
      expect(service).toBeInstanceOf(UnavailablePaymentService);

      const readiness = await service.getReadiness();
      expect(readiness.success).toBe(true);
      if (readiness.success) {
        expect(readiness.data.providerCode).toBe('unconfigured');
        expect(readiness.data.readiness).toBe('not_configured');
        expect(readiness.data.supportedCurrencies).toEqual([]);
        expect(readiness.data.supportsHostedCheckout).toBe(false);
        expect(readiness.data.supportsRefunds).toBe(false);
      }
    });

    it('TC-05.4.1-02: UnavailablePaymentService fails closed on checkout, status, cancel, and refund without fake data', async () => {
      const service = new UnavailablePaymentService();

      const checkoutRes = await service.createCheckoutSession({
        bookingId: 'booking-12345678',
        idempotencyKey: 'idem-pay-test-0000001'
      });
      expect(checkoutRes.success).toBe(false);
      if (!checkoutRes.success) {
        expect(checkoutRes.error.code).toBe('NOT_CONFIGURED');
      }

      const statusRes = await service.getPaymentStatus('pay-intent-12345678');
      expect(statusRes.success).toBe(false);
      if (!statusRes.success) {
        expect(statusRes.error.code).toBe('NOT_CONFIGURED');
      }

      const cancelRes = await service.cancelCheckoutSession('sess-12345678');
      expect(cancelRes.success).toBe(false);
      if (!cancelRes.success) {
        expect(cancelRes.error.code).toBe('NOT_CONFIGURED');
      }

      const refundRes = await service.getRefundStatus('pay-intent-12345678');
      expect(refundRes.success).toBe(false);
      if (!refundRes.success) {
        expect(refundRes.error.code).toBe('NOT_CONFIGURED');
      }
    });
  });

  describe('2. Money, Currency Exponent & Amount Bounds Validation', () => {
    it('TC-05.4.1-03: enforces ISO 4217 currency exponents (JPY = 0, LKR/USD = 2)', () => {
      expect(CURRENCY_EXPONENTS.JPY).toBe(0);
      expect(getCurrencyExponent('JPY')).toBe(0);
      expect(getCurrencyExponent('LKR')).toBe(2);
      expect(getCurrencyExponent('USD')).toBe(2);
    });

    it('TC-05.4.1-04: rejects invalid, negative, zero, float, and oversized amounts', () => {
      expect(validateMinorUnitAmount(0, 'LKR').success).toBe(false);
      expect(validateMinorUnitAmount(-500, 'LKR').success).toBe(false);
      expect(validateMinorUnitAmount(12.5, 'USD').success).toBe(false);
      expect(validateMinorUnitAmount(MAX_PAYMENT_MINOR_UNITS + 1, 'USD').success).toBe(false);

      const validRes = validateMinorUnitAmount(250000, 'LKR', ['LKR', 'USD']);
      expect(validRes.success).toBe(true);
    });

    it('TC-05.4.1-05: rejects unsupported currencies and provider-unsupported currencies', () => {
      const badCurrency = validateCurrencyCode('BTC');
      expect(badCurrency.success).toBe(false);
      if (!badCurrency.success) {
        expect(badCurrency.error.code).toBe('UNSUPPORTED_CURRENCY');
      }

      const providerMismatch = validateMinorUnitAmount(1000, 'LKR', ['USD', 'EUR']);
      expect(providerMismatch.success).toBe(false);
      if (!providerMismatch.success) {
        expect(providerMismatch.error.code).toBe('UNSUPPORTED_CURRENCY');
      }
    });
  });

  describe('3. Checkout Input Validation, Tampering & Sensitive Credential Rejection', () => {
    it('TC-05.4.1-06: rejects client price tampering, forged payment status, and forged userId', () => {
      const priceTamper = validateCheckoutRequest({
        bookingId: 'booking-12345678',
        idempotencyKey: 'idem-pay-valid-key-0001',
        amountMinorUnits: 1
      });
      expect(priceTamper.success).toBe(false);
      if (!priceTamper.success) {
        expect(priceTamper.error.code).toBe('INVALID_REQUEST');
      }

      const statusSpoof = validateCheckoutRequest({
        bookingId: 'booking-12345678',
        idempotencyKey: 'idem-pay-valid-key-0001',
        status: 'succeeded'
      });
      expect(statusSpoof.success).toBe(false);

      const userSpoof = validateCheckoutRequest({
        bookingId: 'booking-12345678',
        idempotencyKey: 'idem-pay-valid-key-0001',
        userId: '00000000-0000-0000-0000-000000000099'
      });
      expect(userSpoof.success).toBe(false);
    });

    it('TC-05.4.1-07: rejects raw card credentials (PAN, CVV, PIN) with SENSITIVE_INPUT_REJECTED', () => {
      for (const field of ['cardNumber', 'pan', 'cvv', 'cvc', 'pin', 'trackData']) {
        const res = validateCheckoutRequest({
          bookingId: 'booking-12345678',
          idempotencyKey: 'idem-pay-valid-key-0001',
          [field]: '4111111111111111'
        });
        expect(res.success).toBe(false);
        if (!res.success) {
          expect(res.error.code).toBe('SENSITIVE_INPUT_REJECTED');
        }
      }
    });

    it('TC-05.4.1-08: rejects invalid bookingId, invalid idempotencyKey, and invalid provider session refs', () => {
      expect(
        validateCheckoutRequest({
          bookingId: 'bad',
          idempotencyKey: 'idem-pay-valid-key-0001'
        }).success
      ).toBe(false);

      expect(
        validateCheckoutRequest({
          bookingId: 'booking-12345678',
          idempotencyKey: 'short'
        }).success
      ).toBe(false);

      expect(validateProviderSessionReference('sess_123', 'unconfigured').success).toBe(false);
      expect(validateProviderSessionReference('<script>', 'payhere').success).toBe(false);
      expect(validateProviderSessionReference('sess_valid_001', 'payhere').success).toBe(true);
    });

    it('TC-05.4.1-09: accepts valid minimal CheckoutSessionRequest and sanitizes errors', () => {
      const valid = validateCheckoutRequest({
        bookingId: 'booking-12345678',
        idempotencyKey: 'idem-pay-valid-key-0001'
      });
      expect(valid.success).toBe(true);

      const sanitized = sanitizePaymentError('PROVIDER_UNAVAILABLE', 'Payment provider is unavailable.');
      expect(sanitized.code).toBe('PROVIDER_UNAVAILABLE');
      expect(sanitized.details).toBeUndefined();
    });
  });

  describe('4. Payment Database Migration & RLS Static Security Audit', () => {
    it('TC-05.4.1-10: verifies payment foundation migration enforces RLS, zero card columns, and server-only webhook tables', () => {
      expect(fs.existsSync(paymentMigrationPath)).toBe(true);
      expect(fs.existsSync(paymentPgTapPath)).toBe(true);

      const sql = fs.readFileSync(paymentMigrationPath, 'utf-8');
      expect(sql).toMatch(/alter table public\.payment_intents enable row level security;/i);
      expect(sql).toMatch(/alter table public\.payment_webhook_events enable row level security;/i);
      expect(sql).toMatch(/alter table public\.payment_reconciliations enable row level security;/i);
      expect(sql).toMatch(/revoke all on public\.payment_intents from public, anon, authenticated;/i);
      expect(sql).toMatch(/grant select on public\.payment_intents to authenticated;/i);
      expect(sql).toMatch(/revoke all on public\.payment_webhook_events from public, anon, authenticated;/i);
      expect(sql).toMatch(/revoke all on public\.payment_reconciliations from public, anon, authenticated;/i);
      expect(sql).not.toMatch(/grant insert on public\.payment_intents/i);
      expect(sql).not.toMatch(/grant update on public\.payment_intents/i);
      const sqlWithoutComments = sql.replace(/--.*$/gm, '');
      expect(sqlWithoutComments).not.toMatch(/card_number|cvv|cvc|track_data/i);

      const pgTapSql = fs.readFileSync(paymentPgTapPath, 'utf-8');
      expect(pgTapSql).toMatch(/^begin;/m);
      expect(pgTapSql).toMatch(/select plan\(16\);/i);
      expect(pgTapSql).toMatch(/rollback;$/m);
    });
  });
});
