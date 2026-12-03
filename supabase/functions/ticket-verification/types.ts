/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.2: Signed Ticket Credential & Verification Types
 */

export type AllowedSigningAlgorithm = 'ES256';

export interface SignedTicketHeader {
  alg: AllowedSigningAlgorithm;
  typ: 'JWT';
  kid: string;
}

export interface SignedTicketClaims {
  iss: string;
  aud: string;
  sub: string; // ticketId
  jti: string; // credentialId
  bkg: string; // bookingId
  dep: string; // departureId
  ent: string; // entitlementKey
  ver: number; // credentialVersion
  iat: number; // epoch seconds
  nbf: number; // epoch seconds
  exp: number; // epoch seconds
}

export type KeyStatus = 'active' | 'retired' | 'compromised';

export interface PublicVerificationKeyRecord {
  kid: string;
  issuer: string;
  algorithm: AllowedSigningAlgorithm;
  publicKeyJwk: JsonWebKey;
  status: KeyStatus;
}

export interface KeyRegistry {
  isConfigured(): boolean;
  getVerificationKey(kid: string, issuer: string): Promise<PublicVerificationKeyRecord | null>;
}

export interface ScannerAuthority {
  isConfigured(): boolean;
  verifyScannerAuthorization(authHeader: string | null): Promise<{
    authorized: boolean;
    authorityId?: string;
    allowedAudience?: string;
    errorCode?: string;
    errorMessage?: string;
  }>;
}

export type TicketVerificationErrorCode =
  | 'NOT_CONFIGURED'
  | 'INVALID_REQUEST'
  | 'UNAUTHORIZED_VERIFIER'
  | 'INVALID_SIGNATURE'
  | 'UNSUPPORTED_ALGORITHM'
  | 'UNKNOWN_KEY_ID'
  | 'COMPROMISED_KEY'
  | 'UNTRUSTED_ISSUER'
  | 'AUDIENCE_MISMATCH'
  | 'CREDENTIAL_EXPIRED'
  | 'CREDENTIAL_NOT_YET_VALID'
  | 'CREDENTIAL_MISMATCH'
  | 'SCOPE_MISMATCH'
  | 'TICKET_NOT_FOUND'
  | 'TICKET_REVOKED'
  | 'TICKET_EXPIRED'
  | 'ALREADY_USED'
  | 'SERVICE_UNAVAILABLE';

export interface ConsumeTicketInput {
  ticketId: string;
  verifierAuthority: string;
  expectedDepartureId: string;
  expectedCredentialDigest: string;
  expectedCredentialVersion: number;
}

export interface ConsumeTicketResult {
  success: boolean;
  outcome?: 'consumed' | 'duplicate_scan' | 'rejected';
  ticketId?: string;
  status?: string;
  consumedAt?: string;
  errorCode?: TicketVerificationErrorCode;
  errorMessage?: string;
}

export interface RevokeTicketInput {
  ticketId: string;
  authorityId: string;
  reason: string;
}

export interface RevokeTicketResult {
  success: boolean;
  alreadyRevoked?: boolean;
  ticketId?: string;
  status?: string;
  revokedAt?: string;
  errorCode?: TicketVerificationErrorCode;
  errorMessage?: string;
}

export interface TicketVerificationRepository {
  isConfigured(): boolean;
  consumeTicket(input: ConsumeTicketInput): Promise<ConsumeTicketResult>;
  revokeTicket(input: RevokeTicketInput): Promise<RevokeTicketResult>;
}
