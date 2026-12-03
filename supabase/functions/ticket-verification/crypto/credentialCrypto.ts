/**
 * Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
 * Task 05.5.2: Standards-Based ECDSA P-256 (ES256) JWS Verification & Test Signer
 *
 * Security rules:
 * - Production verifier uses PublicKeyRegistry only and NEVER holds private keys.
 * - Explicit algorithm allowlist ('ES256' only; rejects 'none', 'HS256', etc.).
 * - Base64url encoding/decoding with standard Web Crypto subtle API.
 */

import {
  AllowedSigningAlgorithm,
  KeyRegistry,
  PublicVerificationKeyRecord,
  SignedTicketClaims,
  SignedTicketHeader,
  TicketVerificationErrorCode
} from '../types';

export const MAX_CREDENTIAL_TOKEN_LENGTH = 4096;
export const DEFAULT_CLOCK_SKEW_SECONDS = 30;
const ALLOWED_ALGORITHMS = new Set<string>(['ES256']);

function getWebCrypto(): Crypto {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto;
  }
  // Node.js fallback for Jest test environments
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('crypto').webcrypto as Crypto;
}

export function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecodeToBytes(segment: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    throw new Error('Invalid base64url characters.');
  }
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

export async function computeCredentialDigest(token: string): Promise<string> {
  const cryptoApi = getWebCrypto();
  const digestBuffer = await cryptoApi.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digestBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Isolated test-only JWS signer using an ephemeral ECDSA P-256 private key.
 * NEVER used in production mobile or Edge Function defaults.
 */
export async function signTestTicketJws(
  claims: SignedTicketClaims,
  kid: string,
  privateKey: CryptoKey
): Promise<string> {
  const cryptoApi = getWebCrypto();
  const header: SignedTicketHeader = { alg: 'ES256', typ: 'JWT', kid };
  const headerB64 = base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(header)));
  const claimsB64 = base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(claims)));
  const signingInput = `${headerB64}.${claimsB64}`;

  const signatureBuffer = await cryptoApi.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(signingInput)
  );
  const sigB64 = base64UrlEncodeBytes(new Uint8Array(signatureBuffer));
  return `${signingInput}.${sigB64}`;
}

export class UnconfiguredKeyRegistry implements KeyRegistry {
  isConfigured(): boolean {
    return false;
  }

  async getVerificationKey(
    _kid: string,
    _issuer: string
  ): Promise<PublicVerificationKeyRecord | null> {
    return null;
  }
}

export class InMemoryTestKeyRegistry implements KeyRegistry {
  private readonly records: Map<string, PublicVerificationKeyRecord>;

  constructor(records: PublicVerificationKeyRecord[]) {
    this.records = new Map(records.map((r) => [`${r.issuer}:${r.kid}`, r]));
  }

  isConfigured(): boolean {
    return true;
  }

  async getVerificationKey(kid: string, issuer: string): Promise<PublicVerificationKeyRecord | null> {
    return this.records.get(`${issuer}:${kid}`) ?? null;
  }
}

export interface VerifyCredentialOptions {
  token: string;
  keyRegistry: KeyRegistry;
  trustedIssuers: readonly string[];
  expectedAudience: string;
  nowSeconds?: number;
  clockSkewSeconds?: number;
}

export interface VerifyCredentialResult {
  valid: boolean;
  claims?: SignedTicketClaims;
  credentialDigest?: string;
  keyId?: string;
  errorCode?: TicketVerificationErrorCode;
  errorMessage?: string;
}

export async function verifySignedTicketCredential(
  options: VerifyCredentialOptions
): Promise<VerifyCredentialResult> {
  if (!options.keyRegistry.isConfigured()) {
    return {
      valid: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Public verification key registry is not configured.'
    };
  }

  if (
    typeof options.token !== 'string' ||
    options.token.length === 0 ||
    options.token.length > MAX_CREDENTIAL_TOKEN_LENGTH
  ) {
    return {
      valid: false,
      errorCode: 'INVALID_REQUEST',
      errorMessage: 'Ticket credential token is missing or exceeds maximum size.'
    };
  }

  const parts = options.token.split('.');
  if (parts.length !== 3) {
    return {
      valid: false,
      errorCode: 'INVALID_SIGNATURE',
      errorMessage: 'Ticket credential must be a 3-part compact JWS.'
    };
  }

  const [headerB64, claimsB64, sigB64] = parts;
  let header: Partial<SignedTicketHeader>;
  let claims: Partial<SignedTicketClaims>;

  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecodeToBytes(headerB64)));
    claims = JSON.parse(new TextDecoder().decode(base64UrlDecodeToBytes(claimsB64)));
  } catch {
    return {
      valid: false,
      errorCode: 'INVALID_SIGNATURE',
      errorMessage: 'Malformed credential header or payload encoding.'
    };
  }

  if (!header.alg || !ALLOWED_ALGORITHMS.has(header.alg)) {
    return {
      valid: false,
      errorCode: 'UNSUPPORTED_ALGORITHM',
      errorMessage: `Signing algorithm '${String(header.alg)}' is not permitted.`
    };
  }

  if (typeof header.kid !== 'string' || !header.kid.trim()) {
    return {
      valid: false,
      errorCode: 'UNKNOWN_KEY_ID',
      errorMessage: 'Credential header is missing key identifier (kid).'
    };
  }

  if (
    typeof claims.iss !== 'string' ||
    !options.trustedIssuers.includes(claims.iss)
  ) {
    return {
      valid: false,
      errorCode: 'UNTRUSTED_ISSUER',
      errorMessage: 'Ticket credential issuer is not trusted.'
    };
  }

  if (claims.aud !== options.expectedAudience) {
    return {
      valid: false,
      errorCode: 'AUDIENCE_MISMATCH',
      errorMessage: 'Ticket credential audience does not match verifier scope.'
    };
  }

  const keyRecord = await options.keyRegistry.getVerificationKey(header.kid, claims.iss);
  if (!keyRecord) {
    return {
      valid: false,
      errorCode: 'UNKNOWN_KEY_ID',
      errorMessage: `Verification key '${header.kid}' was not found for issuer.`
    };
  }

  if (keyRecord.status === 'compromised') {
    return {
      valid: false,
      errorCode: 'COMPROMISED_KEY',
      errorMessage: 'Verification key has been marked compromised.'
    };
  }

  if (keyRecord.algorithm !== (header.alg as AllowedSigningAlgorithm)) {
    return {
      valid: false,
      errorCode: 'UNSUPPORTED_ALGORITHM',
      errorMessage: 'Credential algorithm does not match registered key algorithm.'
    };
  }

  try {
    const cryptoApi = getWebCrypto();
    const publicKey = await cryptoApi.subtle.importKey(
      'jwk',
      keyRecord.publicKeyJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlDecodeToBytes(sigB64);
    const isSigValid = await cryptoApi.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer,
      new TextEncoder().encode(`${headerB64}.${claimsB64}`)
    );
    if (!isSigValid) {
      return {
        valid: false,
        errorCode: 'INVALID_SIGNATURE',
        errorMessage: 'Cryptographic signature verification failed.'
      };
    }
  } catch {
    return {
      valid: false,
      errorCode: 'INVALID_SIGNATURE',
      errorMessage: 'Cryptographic signature verification error.'
    };
  }

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const skew = options.clockSkewSeconds ?? DEFAULT_CLOCK_SKEW_SECONDS;

  if (typeof claims.nbf !== 'number' || now + skew < claims.nbf) {
    return {
      valid: false,
      errorCode: 'CREDENTIAL_NOT_YET_VALID',
      errorMessage: 'Ticket credential is not valid yet.'
    };
  }

  if (typeof claims.exp !== 'number' || now - skew >= claims.exp) {
    return {
      valid: false,
      errorCode: 'CREDENTIAL_EXPIRED',
      errorMessage: 'Ticket credential has expired.'
    };
  }

  if (
    typeof claims.sub !== 'string' ||
    typeof claims.jti !== 'string' ||
    typeof claims.bkg !== 'string' ||
    typeof claims.dep !== 'string' ||
    typeof claims.ent !== 'string' ||
    typeof claims.ver !== 'number' ||
    claims.ver < 1
  ) {
    return {
      valid: false,
      errorCode: 'INVALID_REQUEST',
      errorMessage: 'Ticket credential is missing required entitlement claims.'
    };
  }

  const credentialDigest = await computeCredentialDigest(options.token);

  return {
    valid: true,
    claims: claims as SignedTicketClaims,
    credentialDigest,
    keyId: header.kid
  };
}
