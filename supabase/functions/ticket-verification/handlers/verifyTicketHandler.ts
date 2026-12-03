/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.2: Ticket Verification, Atomic Consumption & Revocation Handlers
 */

import {
  KeyRegistry,
  ScannerAuthority,
  TicketVerificationRepository
} from '../types';
import {
  UnconfiguredKeyRegistry,
  verifySignedTicketCredential
} from '../crypto/credentialCrypto';
import {
  UnconfiguredScannerAuthority,
  UnconfiguredTicketVerificationRepository
} from '../services/ticketVerificationRepository';

export interface TicketVerificationContext {
  scannerAuthority?: ScannerAuthority;
  keyRegistry?: KeyRegistry;
  repository?: TicketVerificationRepository;
  trustedIssuers?: readonly string[];
  nowSeconds?: number;
}

export async function handleVerifyAndConsumeTicket(
  body: { credentialToken?: unknown; expectedDepartureId?: unknown; consume?: unknown },
  authHeader: string | null,
  context: TicketVerificationContext = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const scannerAuthority = context.scannerAuthority ?? new UnconfiguredScannerAuthority();
  if (!scannerAuthority.isConfigured()) {
    return {
      status: 503,
      body: {
        success: false,
        errorCode: 'NOT_CONFIGURED',
        message: 'Ticket verification scanner authority is not configured.'
      }
    };
  }

  // Strictly verify scanner authority from auth header; never trust body flags like isTrustedScanner
  const auth = await scannerAuthority.verifyScannerAuthorization(authHeader);
  if (!auth.authorized || !auth.authorityId || !auth.allowedAudience) {
    return {
      status: 403,
      body: {
        success: false,
        errorCode: auth.errorCode ?? 'UNAUTHORIZED_VERIFIER',
        message: auth.errorMessage ?? 'Unauthorized ticket scanner or verifier.'
      }
    };
  }

  const keyRegistry = context.keyRegistry ?? new UnconfiguredKeyRegistry();
  const repository = context.repository ?? new UnconfiguredTicketVerificationRepository();
  if (!keyRegistry.isConfigured() || !repository.isConfigured()) {
    return {
      status: 503,
      body: {
        success: false,
        errorCode: 'NOT_CONFIGURED',
        message: 'Verification key registry or ticket repository is not configured.'
      }
    };
  }

  if (typeof body.credentialToken !== 'string' || typeof body.expectedDepartureId !== 'string') {
    return {
      status: 400,
      body: {
        success: false,
        errorCode: 'INVALID_REQUEST',
        message: 'credentialToken and expectedDepartureId are required.'
      }
    };
  }

  const cryptoRes = await verifySignedTicketCredential({
    token: body.credentialToken,
    keyRegistry,
    trustedIssuers: context.trustedIssuers ?? [],
    expectedAudience: auth.allowedAudience,
    nowSeconds: context.nowSeconds
  });

  if (!cryptoRes.valid || !cryptoRes.claims || !cryptoRes.credentialDigest) {
    return {
      status: 401,
      body: {
        success: false,
        errorCode: cryptoRes.errorCode ?? 'INVALID_SIGNATURE',
        message: cryptoRes.errorMessage ?? 'Credential verification failed.'
      }
    };
  }

  if (cryptoRes.claims.dep !== body.expectedDepartureId) {
    return {
      status: 409,
      body: {
        success: false,
        errorCode: 'SCOPE_MISMATCH',
        message: 'Ticket credential departure does not match requested departure.'
      }
    };
  }

  if (body.consume === false) {
    return {
      status: 200,
      body: {
        success: true,
        outcome: 'verified_only',
        ticketId: cryptoRes.claims.sub,
        departureId: cryptoRes.claims.dep,
        credentialVersion: cryptoRes.claims.ver
      }
    };
  }

  const consumeRes = await repository.consumeTicket({
    ticketId: cryptoRes.claims.sub,
    verifierAuthority: auth.authorityId,
    expectedDepartureId: body.expectedDepartureId,
    expectedCredentialDigest: cryptoRes.credentialDigest,
    expectedCredentialVersion: cryptoRes.claims.ver
  });

  if (!consumeRes.success) {
    const status =
      consumeRes.errorCode === 'TICKET_NOT_FOUND'
        ? 404
        : consumeRes.errorCode === 'ALREADY_USED' ||
          consumeRes.errorCode === 'TICKET_REVOKED' ||
          consumeRes.errorCode === 'TICKET_EXPIRED' ||
          consumeRes.errorCode === 'CREDENTIAL_MISMATCH' ||
          consumeRes.errorCode === 'SCOPE_MISMATCH'
        ? 409
        : 400;
    return {
      status,
      body: {
        success: false,
        outcome: consumeRes.outcome ?? 'rejected',
        errorCode: consumeRes.errorCode,
        message: consumeRes.errorMessage
      }
    };
  }

  return {
    status: 200,
    body: {
      success: true,
      outcome: consumeRes.outcome,
      ticketId: consumeRes.ticketId,
      status: consumeRes.status,
      consumedAt: consumeRes.consumedAt
    }
  };
}

export async function handleRevokeTicket(
  body: { ticketId?: unknown; reason?: unknown },
  authHeader: string | null,
  context: TicketVerificationContext = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const scannerAuthority = context.scannerAuthority ?? new UnconfiguredScannerAuthority();
  if (!scannerAuthority.isConfigured()) {
    return {
      status: 503,
      body: {
        success: false,
        errorCode: 'NOT_CONFIGURED',
        message: 'Ticket revocation authority is not configured.'
      }
    };
  }

  const auth = await scannerAuthority.verifyScannerAuthorization(authHeader);
  if (!auth.authorized || !auth.authorityId) {
    return {
      status: 403,
      body: {
        success: false,
        errorCode: auth.errorCode ?? 'UNAUTHORIZED_VERIFIER',
        message: auth.errorMessage ?? 'Unauthorized ticket revocation request.'
      }
    };
  }

  const repository = context.repository ?? new UnconfiguredTicketVerificationRepository();
  if (!repository.isConfigured()) {
    return {
      status: 503,
      body: {
        success: false,
        errorCode: 'NOT_CONFIGURED',
        message: 'Ticket repository is not configured.'
      }
    };
  }

  if (typeof body.ticketId !== 'string' || !body.ticketId.trim()) {
    return {
      status: 400,
      body: {
        success: false,
        errorCode: 'INVALID_REQUEST',
        message: 'Valid ticketId is required for revocation.'
      }
    };
  }

  const reason =
    typeof body.reason === 'string' && body.reason.trim()
      ? body.reason.trim().slice(0, 240)
      : 'Revoked by authorized issuer';

  const revokeRes = await repository.revokeTicket({
    ticketId: body.ticketId.trim(),
    authorityId: auth.authorityId,
    reason
  });

  if (!revokeRes.success) {
    return {
      status: revokeRes.errorCode === 'TICKET_NOT_FOUND' ? 404 : 400,
      body: {
        success: false,
        errorCode: revokeRes.errorCode,
        message: revokeRes.errorMessage
      }
    };
  }

  return {
    status: 200,
    body: {
      success: true,
      alreadyRevoked: revokeRes.alreadyRevoked ?? false,
      ticketId: revokeRes.ticketId,
      status: revokeRes.status,
      revokedAt: revokeRes.revokedAt
    }
  };
}
