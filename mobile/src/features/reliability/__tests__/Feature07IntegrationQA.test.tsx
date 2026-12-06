/**
 * Waymark Mobile — Feature 07: Mobile Reliability, Offline Support & Release Readiness
 * Task 07.5: End-to-End Release Readiness, Reliability & Security Integration QA
 */

import { PartitionedOfflineCache } from '../services/OfflineCachePolicy';
import {
  executeWithBoundedBackoff,
  NetworkReconnectCoordinator
} from '../services/NetworkRecovery';
import { classifySafeError } from '../services/ErrorClassifier';
import {
  buildSafeDiagnosticEvent,
  UnconfiguredDiagnosticsSink
} from '../services/DiagnosticsSanitizer';
import { createPaymentService, UnavailablePaymentService } from '../../payments/services';
import {
  createBookingHistoryService,
  createTicketService,
  UnavailableBookingHistoryService,
  UnavailableTicketService
} from '../../tickets/services';
import {
  createNotificationService,
  UnavailableNotificationService
} from '../../notifications/services';

describe('Feature 07.5 — Release Readiness & Cross-Feature Reliability QA', () => {
  it('QA-07-01: enforces fail-closed defaults across payments, ticketing, booking history, notifications, and diagnostics', () => {
    expect(createPaymentService()).toBeInstanceOf(UnavailablePaymentService);
    expect(createTicketService()).toBeInstanceOf(UnavailableTicketService);
    expect(createBookingHistoryService()).toBeInstanceOf(UnavailableBookingHistoryService);
    expect(createNotificationService()).toBeInstanceOf(UnavailableNotificationService);
    expect(new UnconfiguredDiagnosticsSink().isConfigured()).toBe(false);
  });

  it('QA-07-02: coordinates offline cache isolation, auth-epoch abort, safe error classification, and diagnostic redaction', async () => {
    const now = 5_000_000;
    let authEpoch = 1;
    const cache = new PartitionedOfflineCache(() => now);
    const coordinator = new NetworkReconnectCoordinator({
      cooldownMs: 5000,
      nowProvider: () => now
    });

    // 1. Public catalog cached offline is explicitly non-live
    cache.set({
      userId: null,
      resourceKey: 'catalog-colombo-kandy',
      policyClass: 'public_catalog',
      value: [{ route: 'Colombo -> Kandy' }]
    });
    const publicRead = cache.get({
      userId: null,
      resourceKey: 'catalog-colombo-kandy',
      policyClass: 'public_catalog'
    });
    expect(publicRead?.isLiveAvailability).toBe(false);

    // 2. Private user cache isolated and cleared on logout
    cache.set({
      userId: 'alice',
      resourceKey: 'history-page-1',
      policyClass: 'user_private_read',
      value: [{ bookingId: 'bkg-1' }]
    });
    cache.clearUserPartition('alice');
    expect(
      cache.get({ userId: 'alice', resourceKey: 'history-page-1', policyClass: 'user_private_read' })
    ).toBeNull();

    // 3. Account switch mid-flight aborts stale response
    const aborted = await executeWithBoundedBackoff(
      async () => {
        authEpoch += 1;
        return { ok: true, data: 'stale-payload' };
      },
      {
        isIdempotent: true,
        isOnline: true,
        getEpoch: () => authEpoch,
        expectedEpoch: 1,
        sleepFn: async () => {}
      }
    );
    expect(aborted.abortedDueToAuthChange).toBe(true);

    // 4. Reconnect refresh guarded by cooldown
    const first = await coordinator.triggerRecoveryRefresh(async () => {});
    const second = await coordinator.triggerRecoveryRefresh(async () => {});
    expect(first.executed).toBe(true);
    expect(second.executed).toBe(false);

    // 5. Errors and diagnostics redact sensitive secrets
    const classified = classifySafeError(
      new Error('Failed Bearer secret-jwt-value\nat line 10'),
      'payment'
    );
    expect(classified.userMessage).not.toContain('secret-jwt-value');
    const event = buildSafeDiagnosticEvent({
      category: 'payment',
      eventName: 'checkout.error',
      correlationId: classified.correlationId,
      metadata: { accessToken: 'secret', bookingId: 'bkg-1' }
    });
    expect(event.metadata.accessToken).toBe('[REDACTED]');
    expect(event.metadata.bookingId).toBe('bkg-1');
  });
});
