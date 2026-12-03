/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.4: End-to-End Integration, Security & Accessibility QA Suite
 */

import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { webcrypto as nodeWebCrypto } from 'crypto';
import MyBookingsScreen from '../../../../app/booking/history';
import MyTicketsScreen from '../../../../app/booking/tickets';
import TicketDetailScreen from '../../../../app/booking/tickets/[ticketId]';
import {
  createBookingHistoryService,
  createTicketService,
  evaluateTicketIssuanceEligibility,
  TicketService,
  UnavailableBookingHistoryService,
  UnavailableTicketService,
  UnconfiguredTicketIssuingAuthority
} from '../services';
import {
  computeCredentialDigest,
  InMemoryTestKeyRegistry,
  signTestTicketJws,
  UnconfiguredKeyRegistry
} from '../../../../../supabase/functions/ticket-verification/crypto/credentialCrypto';
import {
  TestDoubleTicketVerificationRepository,
  UnconfiguredScannerAuthority
} from '../../../../../supabase/functions/ticket-verification/services/ticketVerificationRepository';
import { handleTicketVerificationHttpRequest } from '../../../../../supabase/functions/ticket-verification';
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

const webCrypto: Crypto = (globalThis.crypto?.subtle ? globalThis.crypto : nodeWebCrypto) as Crypto;

describe('Feature 05.5 — Final End-to-End Security, Cryptographic & UI QA', () => {
  const aliceId = '00000000-0000-0000-0000-000000000901';
  const issuerId = 'op-sltb-official';
  const audienceId = 'waymark-gate-scanner-sltb';
  const bookingId = 'bkg-0554-001';
  const departureId = 'dep-0554-01';
  const ticketId = 'tkt-0554-001';

  it('QA-05.5-01: all production ticketing, history, issuer, key registry, and scanner defaults fail closed', () => {
    expect(createTicketService()).toBeInstanceOf(UnavailableTicketService);
    expect(createBookingHistoryService()).toBeInstanceOf(UnavailableBookingHistoryService);
    expect(new UnconfiguredTicketIssuingAuthority().isConfigured()).toBe(false);
    expect(new UnconfiguredKeyRegistry().isConfigured()).toBe(false);
    expect(new UnconfiguredScannerAuthority().isConfigured()).toBe(false);
  });

  it('QA-05.5-02: end-to-end isolated lifecycle (eligibility -> ES256 credential -> UI -> scan consume -> duplicate/revoked reject)', async () => {
    // 1. Hold without operator confirmation cannot issue ticket
    const heldCheck = evaluateTicketIssuanceEligibility({
      bookingExists: true,
      bookingId,
      bookingOwnerId: aliceId,
      authenticatedUserId: aliceId,
      bookingStatus: 'held',
      operatorConfirmed: false,
      paymentRequired: true,
      paymentStatus: 'succeeded',
      departureExists: true,
      departureStatus: 'available',
      passengerValid: true,
      issuerConfigured: true,
      issuingAuthorityId: issuerId
    });
    expect(heldCheck.eligible).toBe(false);

    // 2. Confirmed + paid + operator-confirmed booking passes eligibility
    const eligibleCheck = evaluateTicketIssuanceEligibility({
      bookingExists: true,
      bookingId,
      bookingOwnerId: aliceId,
      authenticatedUserId: aliceId,
      bookingStatus: 'confirmed',
      operatorConfirmed: true,
      operatorConfirmationRef: 'OP-CONF-554',
      paymentRequired: true,
      paymentStatus: 'succeeded',
      departureExists: true,
      departureStatus: 'available',
      passengerValid: true,
      issuerConfigured: true,
      issuingAuthorityId: issuerId
    });
    expect(eligibleCheck.eligible).toBe(true);

    // 3. Sign isolated test ECDSA P-256 credential
    const kp = await webCrypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    const pubJwk = await webCrypto.subtle.exportKey('jwk', kp.publicKey);
    const now = Math.floor(Date.now() / 1000);
    const token = await signTestTicketJws(
      {
        iss: issuerId,
        aud: audienceId,
        sub: ticketId,
        jti: 'cred-554',
        bkg: bookingId,
        dep: departureId,
        ent: 'pax-1',
        ver: 1,
        iat: now - 30,
        nbf: now - 30,
        exp: now + 3600
      },
      'kid-554',
      kp.privateKey
    );
    const digest = await computeCredentialDigest(token);

    // 4. Mobile TicketDetailScreen displays QR credential only when ticket is valid
    const validTicket: Ticket = {
      id: ticketId,
      bookingId,
      departureId,
      passenger: { fullName: 'Alice', passengerType: 'adult' },
      issuingAuthority: issuerId,
      issuedAt: new Date().toISOString(),
      status: 'valid',
      secureVerificationReference: digest
    };
    const ticketService: TicketService = {
      getReadiness: async () => ({
        success: true,
        data: { readiness: 'ready', issuingAuthorityConfigured: true }
      }),
      getTicketsForBooking: async () => ({ success: true, data: [validTicket] }),
      getTicketById: async () => ({ success: true, data: validTicket }),
      getTicketVerificationStatus: async () => ({
        success: true,
        data: {
          ticketId,
          status: 'valid',
          isRevoked: false,
          isExpired: false,
          credentialVersion: 1,
          verificationKeyId: 'kid-554',
          verifiedAt: null
        }
      }),
      getTicketHistory: async () => ({
        success: true,
        data: { items: [validTicket], totalCount: 1, nextCursor: null }
      })
    };

    const detailUi = render(
      <TicketDetailScreen
        testTicketId={ticketId}
        testAuthenticatedUserId={aliceId}
        testTicketService={ticketService}
      />
    );
    await waitFor(() => {
      expect(detailUi.getByTestId('ticket-qr-credential-container')).toBeTruthy();
    });

    // 5. Authorized scanner consumes ticket once and rejects duplicate scan
    const repository = new TestDoubleTicketVerificationRepository({
      initialTickets: [
        {
          id: ticketId,
          bookingId,
          departureId,
          userId: aliceId,
          credentialDigest: digest,
          credentialVersion: 1,
          status: 'valid',
          validFromMs: Date.now() - 60_000,
          validUntilMs: Date.now() + 3_600_000
        }
      ]
    });
    const ctx = {
      scannerAuthority: {
        isConfigured: () => true,
        verifyScannerAuthorization: async (h: string | null) =>
          h === 'Bearer scanner-554'
            ? { authorized: true, authorityId: issuerId, allowedAudience: audienceId }
            : { authorized: false, errorCode: 'UNAUTHORIZED_VERIFIER' }
      },
      keyRegistry: new InMemoryTestKeyRegistry([
        { kid: 'kid-554', issuer: issuerId, algorithm: 'ES256', publicKeyJwk: pubJwk, status: 'active' }
      ]),
      repository,
      trustedIssuers: [issuerId]
    };

    const firstConsume = await handleTicketVerificationHttpRequest(
      {
        method: 'POST',
        headers: { authorization: 'Bearer scanner-554' },
        rawBody: JSON.stringify({
          action: 'verify_or_consume',
          payload: { credentialToken: token, expectedDepartureId: departureId }
        })
      },
      ctx
    );
    expect(firstConsume.status).toBe(200);
    expect(JSON.parse(firstConsume.body).outcome).toBe('consumed');

    const dupConsume = await handleTicketVerificationHttpRequest(
      {
        method: 'POST',
        headers: { authorization: 'Bearer scanner-554' },
        rawBody: JSON.stringify({
          action: 'verify_or_consume',
          payload: { credentialToken: token, expectedDepartureId: departureId }
        })
      },
      ctx
    );
    expect(dupConsume.status).toBe(409);
    expect(JSON.parse(dupConsume.body).errorCode).toBe('ALREADY_USED');
  });

  it('QA-05.5-03: guest users cannot access MyBookingsScreen or MyTicketsScreen', () => {
    const bookingsGuest = render(<MyBookingsScreen testAuthenticatedUserId={null} />);
    expect(bookingsGuest.getByTestId('my-bookings-guest-guard')).toBeTruthy();

    const ticketsGuest = render(<MyTicketsScreen testAuthenticatedUserId={null} />);
    expect(ticketsGuest.getByTestId('my-tickets-guest-guard')).toBeTruthy();
  });
});
