/**
 * Waymark Mobile — Feature 07: Mobile Reliability, Offline Support & Release Readiness
 * Task 07.3: Security, Error Classification & Diagnostic Redaction Tests
 */

import {
  classifySafeError,
  stripSensitiveErrorDetails
} from '../services/ErrorClassifier';
import {
  buildSafeDiagnosticEvent,
  UnconfiguredDiagnosticsSink
} from '../services/DiagnosticsSanitizer';

describe('Feature 07.3 — Security, Error Classification & Observability', () => {
  it('TC-07.3-01: strips raw SQL/stack traces, file paths, JWTs, and Bearer tokens from UI errors', () => {
    const classifiedSql = classifySafeError(
      new Error('SQLSTATE 42501 at C:\\Users\\Dev\\secret.ts\nstack trace'),
      'booking'
    );
    expect(classifiedSql.userMessage).not.toContain('SQLSTATE');
    expect(classifiedSql.userMessage).not.toContain('C:\\Users');
    expect(classifiedSql.correlationId).toMatch(/^wm-/);

    const stripped = stripSensitiveErrorDetails(
      'Failed with Bearer abc.def.ghi and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig'
    );
    expect(stripped).toContain('Bearer [REDACTED]');
    expect(stripped).toContain('[JWT_REDACTED]');
    expect(stripped).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });

  it('TC-07.3-02: redacts tokens, QR credentials, push tokens, card fields, and PII from diagnostic events', () => {
    const event = buildSafeDiagnosticEvent({
      category: 'ticket',
      eventName: 'ticket.verify_failed',
      metadata: {
        ticketId: 'tkt-1',
        qrCredential: 'secret-jws',
        secureVerificationReference: 'digest-secret',
        expoPushToken: 'ExponentPushToken[secret]',
        accessToken: 'jwt-token',
        serviceRoleKey: 'sb-service-role',
        email: 'alice@example.com',
        cardNumber: '4111111111111111'
      }
    });

    expect(event.metadata.ticketId).toBe('tkt-1');
    expect(event.metadata.qrCredential).toBe('[REDACTED]');
    expect(event.metadata.secureVerificationReference).toBe('[REDACTED]');
    expect(event.metadata.expoPushToken).toBe('[REDACTED]');
    expect(event.metadata.accessToken).toBe('[REDACTED]');
    expect(event.metadata.serviceRoleKey).toBe('[REDACTED]');
    expect(event.metadata.email).toBe('[REDACTED]');
    expect(event.metadata.cardNumber).toBe('[REDACTED]');
  });

  it('TC-07.3-03: keeps third-party remote diagnostics sink fail-closed by default', async () => {
    const sink = new UnconfiguredDiagnosticsSink();
    expect(sink.isConfigured()).toBe(false);
    const res = await sink.record(
      buildSafeDiagnosticEvent({ category: 'network', eventName: 'offline.retry' })
    );
    expect(res.accepted).toBe(false);
  });
});
