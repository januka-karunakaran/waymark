/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.1: Ticket Issuance Eligibility, Authority & Fail-Closed Service Tests
 */

import {
  createTicketService,
  evaluateTicketIssuanceEligibility,
  TicketIssuanceEligibilityInput,
  UnavailableTicketService,
  UnconfiguredTicketIssuingAuthority,
  validateNoClientSigningSecrets
} from '../services';

describe('Feature 05.5.1 — Secure Ticket Domain, Issuance Authority & Eligibility', () => {
  const aliceId = '00000000-0000-0000-0000-000000000601';
  const bobId = '00000000-0000-0000-0000-000000000602';

  const makeEligibleInput = (
    overrides: Partial<TicketIssuanceEligibilityInput> = {}
  ): TicketIssuanceEligibilityInput => ({
    bookingExists: true,
    bookingId: 'book-tkt-001',
    bookingOwnerId: aliceId,
    authenticatedUserId: aliceId,
    bookingStatus: 'confirmed',
    operatorConfirmed: true,
    operatorConfirmationRef: 'OP-CONF-12345',
    paymentRequired: true,
    paymentStatus: 'succeeded',
    departureExists: true,
    departureStatus: 'available',
    passengerValid: true,
    issuerConfigured: true,
    issuingAuthorityId: 'op-sltb-official',
    existingTicketForEntitlement: false,
    ...overrides
  });

  describe('1. Fail-Closed Service & Issuing Authority Defaults', () => {
    it('TC-05.5.1-01: createTicketService() defaults to UnavailableTicketService and exposes no client issueTicket()', async () => {
      const service = createTicketService();
      expect(service).toBeInstanceOf(UnavailableTicketService);
      expect('issueTicket' in service).toBe(false);

      const readiness = await service.getReadiness();
      expect(readiness.success).toBe(true);
      if (readiness.success) {
        expect(readiness.data.readiness).toBe('not_configured');
        expect(readiness.data.issuingAuthorityConfigured).toBe(false);
      }

      const listRes = await service.getTicketsForBooking('book-tkt-001');
      expect(listRes.success).toBe(false);
      if (!listRes.success) expect(listRes.error.code).toBe('NOT_CONFIGURED');

      const byIdRes = await service.getTicketById('tkt-001');
      expect(byIdRes.success).toBe(false);
      if (!byIdRes.success) expect(byIdRes.error.code).toBe('NOT_CONFIGURED');

      const verifyRes = await service.getTicketVerificationStatus('tkt-001');
      expect(verifyRes.success).toBe(false);
      if (!verifyRes.success) expect(verifyRes.error.code).toBe('NOT_CONFIGURED');

      const historyRes = await service.getTicketHistory();
      expect(historyRes.success).toBe(false);
      if (!historyRes.success) expect(historyRes.error.code).toBe('NOT_CONFIGURED');
    });

    it('TC-05.5.1-02: UnconfiguredTicketIssuingAuthority fails closed and never fabricates ticket IDs', async () => {
      const authority = new UnconfiguredTicketIssuingAuthority();
      expect(authority.isConfigured()).toBe(false);
      expect(authority.getAuthorityId()).toBe('unconfigured');

      const res = await authority.authorizeIssuance({
        idempotencyKey: 'idem-tkt-0001-00000001',
        entitlementKey: 'pax-1',
        eligibility: makeEligibleInput()
      });

      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe('NOT_CONFIGURED');
      }
      expect((res as { data?: unknown }).data).toBeUndefined();
    });
  });

  describe('2. Ticket Issuance Eligibility Policy', () => {
    it('TC-05.5.1-03: rejects unauthenticated, missing booking, and cross-user requests', () => {
      const unauth = evaluateTicketIssuanceEligibility(
        makeEligibleInput({ authenticatedUserId: null })
      );
      expect(unauth.eligible).toBe(false);
      expect(unauth.errorCode).toBe('UNAUTHORIZED');

      const missing = evaluateTicketIssuanceEligibility(
        makeEligibleInput({ bookingExists: false })
      );
      expect(missing.eligible).toBe(false);
      expect(missing.errorCode).toBe('BOOKING_NOT_FOUND');

      const otherUser = evaluateTicketIssuanceEligibility(
        makeEligibleInput({ authenticatedUserId: bobId })
      );
      expect(otherUser.eligible).toBe(false);
      expect(otherUser.errorCode).toBe('FORBIDDEN');
    });

    it('TC-05.5.1-04: rejects unconfigured and fake/placeholder issuing authorities', () => {
      const unconfigured = evaluateTicketIssuanceEligibility(
        makeEligibleInput({ issuerConfigured: false })
      );
      expect(unconfigured.eligible).toBe(false);
      expect(unconfigured.errorCode).toBe('NOT_CONFIGURED');

      for (const fakeIssuer of ['', 'unconfigured', 'local-mock', 'client-self-issued']) {
        const res = evaluateTicketIssuanceEligibility(
          makeEligibleInput({ issuingAuthorityId: fakeIssuer })
        );
        expect(res.eligible).toBe(false);
        expect(res.errorCode).toBe('INVALID_ISSUER');
      }
    });

    it('TC-05.5.1-05: rejects held, expired, and cancelled bookings even when payment succeeded', () => {
      for (const status of ['held', 'expired', 'cancelled', 'awaiting_payment'] as const) {
        const res = evaluateTicketIssuanceEligibility(
          makeEligibleInput({ bookingStatus: status, paymentStatus: 'succeeded' })
        );
        expect(res.eligible).toBe(false);
        expect(res.errorCode).toBe('BOOKING_NOT_ELIGIBLE');
      }
    });

    it('TC-05.5.1-06: rejects payment success without operator confirmation and operator confirmation without verified payment', () => {
      const noOperatorConf = evaluateTicketIssuanceEligibility(
        makeEligibleInput({ operatorConfirmed: false, operatorConfirmationRef: null })
      );
      expect(noOperatorConf.eligible).toBe(false);
      expect(noOperatorConf.errorCode).toBe('OPERATOR_CONFIRMATION_REQUIRED');

      for (const badPayment of ['pending', 'processing', 'failed', 'cancelled', 'reconciliation_required', 'refund_pending'] as const) {
        const res = evaluateTicketIssuanceEligibility(
          makeEligibleInput({ paymentRequired: true, paymentStatus: badPayment })
        );
        expect(res.eligible).toBe(false);
        expect(res.errorCode).toBe('PAYMENT_VERIFICATION_REQUIRED');
      }
    });

    it('TC-05.5.1-07: rejects unknown/unavailable departures, invalid passengers, and duplicate entitlements', () => {
      const badDep = evaluateTicketIssuanceEligibility(
        makeEligibleInput({ departureExists: false })
      );
      expect(badDep.eligible).toBe(false);
      expect(badDep.errorCode).toBe('DEPARTURE_INVALID');

      const cancelledDep = evaluateTicketIssuanceEligibility(
        makeEligibleInput({ departureStatus: 'cancelled' })
      );
      expect(cancelledDep.eligible).toBe(false);
      expect(cancelledDep.errorCode).toBe('DEPARTURE_INVALID');

      const badPax = evaluateTicketIssuanceEligibility(
        makeEligibleInput({ passengerValid: false })
      );
      expect(badPax.eligible).toBe(false);
      expect(badPax.errorCode).toBe('PASSENGER_INVALID');

      const duplicate = evaluateTicketIssuanceEligibility(
        makeEligibleInput({ existingTicketForEntitlement: true })
      );
      expect(duplicate.eligible).toBe(false);
      expect(duplicate.errorCode).toBe('DUPLICATE_ISSUANCE');

      const valid = evaluateTicketIssuanceEligibility(makeEligibleInput());
      expect(valid.eligible).toBe(true);
    });
  });

  describe('3. Signing Secret Guard', () => {
    it('TC-05.5.1-08: rejects client payloads containing signing private keys or service-role secrets', () => {
      const bad = validateNoClientSigningSecrets({
        ticketId: 'tkt-1',
        privateKey: '-----BEGIN PRIVATE KEY-----'
      });
      expect(bad.success).toBe(false);
      if (!bad.success) {
        expect(bad.error.code).toBe('SENSITIVE_SECRET_DETECTED');
      }

      const clean = validateNoClientSigningSecrets({
        ticketId: 'tkt-1',
        verificationKeyId: 'key-v1'
      });
      expect(clean.success).toBe(true);
    });
  });
});
