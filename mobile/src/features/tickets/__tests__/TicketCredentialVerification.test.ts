/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.2: Signed Ticket Credential Verification & Revocation Tests
 */

import {
  computeCredentialDigest,
  InMemoryTestKeyRegistry,
  signTestTicketJws,
  UnconfiguredKeyRegistry
} from '../../../../../supabase/functions/ticket-verification/crypto/credentialCrypto';
import {
  TestDoubleTicketVerificationRepository,
  UnconfiguredScannerAuthority,
  UnconfiguredTicketVerificationRepository
} from '../../../../../supabase/functions/ticket-verification/services/ticketVerificationRepository';
import { handleTicketVerificationHttpRequest } from '../../../../../supabase/functions/ticket-verification';
import {
  ScannerAuthority,
  SignedTicketClaims
} from '../../../../../supabase/functions/ticket-verification/types';

import { webcrypto as nodeWebCrypto } from 'crypto';

// Use Node's native Web Crypto for real ECDSA P-256 key generation in Jest
const webCrypto: Crypto = (globalThis.crypto?.subtle ? globalThis.crypto : nodeWebCrypto) as Crypto;

describe('Feature 05.5.2 — Signed Ticket Credentials, Verification & Revocation', () => {
  const issuerId = 'op-sltb-official';
  const audienceId = 'waymark-gate-scanner-sltb';
  const ticketId = 'tkt-552-1111-1111-111111111111';
  const bookingId = 'bkg-552-1111-1111-111111111111';
  const departureId = 'dep-552-01';
  const userId = '00000000-0000-0000-0000-000000000701';

  let keyPairV1: CryptoKeyPair;
  let keyPairV2: CryptoKeyPair;
  let pubJwkV1: JsonWebKey;
  let pubJwkV2: JsonWebKey;
  let scannerAuthority: ScannerAuthority;

  beforeAll(async () => {
    keyPairV1 = await webCrypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    keyPairV2 = await webCrypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    pubJwkV1 = await webCrypto.subtle.exportKey('jwk', keyPairV1.publicKey);
    pubJwkV2 = await webCrypto.subtle.exportKey('jwk', keyPairV2.publicKey);

    scannerAuthority = {
      isConfigured: () => true,
      verifyScannerAuthorization: async (authHeader) => {
        if (authHeader === 'Bearer scanner-sltb-token') {
          return {
            authorized: true,
            authorityId: issuerId,
            allowedAudience: audienceId
          };
        }
        return {
          authorized: false,
          errorCode: 'UNAUTHORIZED_VERIFIER',
          errorMessage: 'Scanner authorization rejected.'
        };
      }
    };
  });

  const makeClaims = (overrides: Partial<SignedTicketClaims> = {}): SignedTicketClaims => {
    const now = Math.floor(Date.now() / 1000);
    return {
      iss: issuerId,
      aud: audienceId,
      sub: ticketId,
      jti: 'cred-552-001',
      bkg: bookingId,
      dep: departureId,
      ent: 'pax-1',
      ver: 1,
      iat: now - 60,
      nbf: now - 60,
      exp: now + 3600,
      ...overrides
    };
  };

  it('TC-05.5.2-01: fails closed when scanner, key registry, or repository is unconfigured', async () => {
    const token = await signTestTicketJws(makeClaims(), 'kid-v1', keyPairV1.privateKey);
    const res = await handleTicketVerificationHttpRequest({
      method: 'POST',
      headers: { authorization: 'Bearer scanner-sltb-token' },
      rawBody: JSON.stringify({
        action: 'verify_or_consume',
        payload: { credentialToken: token, expectedDepartureId: departureId }
      })
    });
    expect(res.status).toBe(503);
    expect(JSON.parse(res.body).errorCode).toBe('NOT_CONFIGURED');

    expect(new UnconfiguredScannerAuthority().isConfigured()).toBe(false);
    expect(new UnconfiguredKeyRegistry().isConfigured()).toBe(false);
    expect(new UnconfiguredTicketVerificationRepository().isConfigured()).toBe(false);
  });

  it('TC-05.5.2-02: verifies genuine ECDSA P-256 credential, consumes once, and rejects duplicate scan', async () => {
    const claims = makeClaims();
    const token = await signTestTicketJws(claims, 'kid-v1', keyPairV1.privateKey);
    const digest = await computeCredentialDigest(token);

    const keyRegistry = new InMemoryTestKeyRegistry([
      { kid: 'kid-v1', issuer: issuerId, algorithm: 'ES256', publicKeyJwk: pubJwkV1, status: 'active' }
    ]);
    const repository = new TestDoubleTicketVerificationRepository({
      initialTickets: [
        {
          id: ticketId,
          bookingId,
          departureId,
          userId,
          credentialDigest: digest,
          credentialVersion: 1,
          status: 'valid',
          validFromMs: Date.now() - 60_000,
          validUntilMs: Date.now() + 3_600_000
        }
      ]
    });

    const firstScan = await handleTicketVerificationHttpRequest(
      {
        method: 'POST',
        headers: { authorization: 'Bearer scanner-sltb-token' },
        rawBody: JSON.stringify({
          action: 'verify_or_consume',
          payload: { credentialToken: token, expectedDepartureId: departureId }
        })
      },
      { scannerAuthority, keyRegistry, repository, trustedIssuers: [issuerId] }
    );
    expect(firstScan.status).toBe(200);
    expect(JSON.parse(firstScan.body).outcome).toBe('consumed');
    expect(repository.getTicket(ticketId)?.status).toBe('used');

    const secondScan = await handleTicketVerificationHttpRequest(
      {
        method: 'POST',
        headers: { authorization: 'Bearer scanner-sltb-token' },
        rawBody: JSON.stringify({
          action: 'verify_or_consume',
          payload: { credentialToken: token, expectedDepartureId: departureId }
        })
      },
      { scannerAuthority, keyRegistry, repository, trustedIssuers: [issuerId] }
    );
    expect(secondScan.status).toBe(409);
    expect(JSON.parse(secondScan.body).errorCode).toBe('ALREADY_USED');
  });

  it('TC-05.5.2-03: rejects tampered payload, alg=none, unknown kid, compromised key, wrong issuer/audience, and expired/future tokens', async () => {
    const validToken = await signTestTicketJws(makeClaims(), 'kid-v1', keyPairV1.privateKey);
    const [h, c, s] = validToken.split('.');
    const tamperedClaims = Buffer.from(
      JSON.stringify(makeClaims({ dep: 'dep-hijacked' }))
    ).toString('base64url');
    const tamperedToken = `${h}.${tamperedClaims}.${s}`;

    const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT', kid: 'kid-v1' })).toString('base64url');
    const algNoneToken = `${algNoneHeader}.${c}.${s}`;

    const unknownKidToken = await signTestTicketJws(makeClaims(), 'kid-unknown', keyPairV1.privateKey);
    const wrongIssuerToken = await signTestTicketJws(makeClaims({ iss: 'rogue-issuer' }), 'kid-v1', keyPairV1.privateKey);
    const wrongAudToken = await signTestTicketJws(makeClaims({ aud: 'wrong-aud' }), 'kid-v1', keyPairV1.privateKey);
    const expiredToken = await signTestTicketJws(
      makeClaims({ exp: Math.floor(Date.now() / 1000) - 120 }),
      'kid-v1',
      keyPairV1.privateKey
    );
    const futureToken = await signTestTicketJws(
      makeClaims({ nbf: Math.floor(Date.now() / 1000) + 600 }),
      'kid-v1',
      keyPairV1.privateKey
    );

    const keyRegistry = new InMemoryTestKeyRegistry([
      { kid: 'kid-v1', issuer: issuerId, algorithm: 'ES256', publicKeyJwk: pubJwkV1, status: 'active' },
      { kid: 'kid-compromised', issuer: issuerId, algorithm: 'ES256', publicKeyJwk: pubJwkV2, status: 'compromised' }
    ]);
    const compromisedToken = await signTestTicketJws(makeClaims(), 'kid-compromised', keyPairV2.privateKey);

    const repository = new TestDoubleTicketVerificationRepository();
    const ctx = { scannerAuthority, keyRegistry, repository, trustedIssuers: [issuerId] };

    for (const badToken of [
      tamperedToken,
      algNoneToken,
      unknownKidToken,
      wrongIssuerToken,
      wrongAudToken,
      expiredToken,
      futureToken,
      compromisedToken
    ]) {
      const res = await handleTicketVerificationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer scanner-sltb-token' },
          rawBody: JSON.stringify({
            action: 'verify_or_consume',
            payload: { credentialToken: badToken, expectedDepartureId: departureId }
          })
        },
        ctx
      );
      expect(res.status).toBe(401);
    }
  });

  it('TC-05.5.2-04: rejects unauthorized scanner even with spoofed body flag and supports idempotent revocation', async () => {
    const token = await signTestTicketJws(makeClaims(), 'kid-v1', keyPairV1.privateKey);
    const digest = await computeCredentialDigest(token);

    const keyRegistry = new InMemoryTestKeyRegistry([
      { kid: 'kid-v1', issuer: issuerId, algorithm: 'ES256', publicKeyJwk: pubJwkV1, status: 'active' },
      { kid: 'kid-v2', issuer: issuerId, algorithm: 'ES256', publicKeyJwk: pubJwkV2, status: 'active' }
    ]);
    const repository = new TestDoubleTicketVerificationRepository({
      initialTickets: [
        {
          id: ticketId,
          bookingId,
          departureId,
          userId,
          credentialDigest: digest,
          credentialVersion: 1,
          status: 'valid',
          validFromMs: Date.now() - 60_000,
          validUntilMs: Date.now() + 3_600_000
        }
      ]
    });
    const ctx = { scannerAuthority, keyRegistry, repository, trustedIssuers: [issuerId] };

    // Passenger spoofing attempt without valid scanner authorization
    const spoofRes = await handleTicketVerificationHttpRequest(
      {
        method: 'POST',
        headers: { authorization: 'Bearer passenger-jwt' },
        rawBody: JSON.stringify({
          action: 'verify_or_consume',
          payload: {
            credentialToken: token,
            expectedDepartureId: departureId,
            isTrustedScanner: true
          }
        })
      },
      ctx
    );
    expect(spoofRes.status).toBe(403);

    // Authorized revocation
    const revoke1 = await handleTicketVerificationHttpRequest(
      {
        method: 'POST',
        headers: { authorization: 'Bearer scanner-sltb-token' },
        rawBody: JSON.stringify({
          action: 'revoke_ticket',
          payload: { ticketId, reason: 'Operator service cancelled' }
        })
      },
      ctx
    );
    expect(revoke1.status).toBe(200);
    expect(JSON.parse(revoke1.body).status).toBe('void');

    // Repeated revocation is idempotent
    const revoke2 = await handleTicketVerificationHttpRequest(
      {
        method: 'POST',
        headers: { authorization: 'Bearer scanner-sltb-token' },
        rawBody: JSON.stringify({
          action: 'revoke_ticket',
          payload: { ticketId, reason: 'Duplicate revoke' }
        })
      },
      ctx
    );
    expect(revoke2.status).toBe(200);
    expect(JSON.parse(revoke2.body).alreadyRevoked).toBe(true);

    // Scanning revoked ticket is rejected
    const scanRevoked = await handleTicketVerificationHttpRequest(
      {
        method: 'POST',
        headers: { authorization: 'Bearer scanner-sltb-token' },
        rawBody: JSON.stringify({
          action: 'verify_or_consume',
          payload: { credentialToken: token, expectedDepartureId: departureId }
        })
      },
      ctx
    );
    expect(scanRevoked.status).toBe(409);
    expect(JSON.parse(scanRevoked.body).errorCode).toBe('TICKET_REVOKED');
  });
});
