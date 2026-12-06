/**
 * Waymark Mobile — Feature 07: Mobile Reliability, Offline Support & Release Readiness
 * Task 07.2: Offline Cache Policy, Partition Isolation & Network Recovery Tests
 */

import {
  CACHE_POLICIES,
  PartitionedOfflineCache
} from '../services/OfflineCachePolicy';
import {
  executeWithBoundedBackoff,
  NetworkReconnectCoordinator
} from '../services/NetworkRecovery';

describe('Feature 07.2 — Offline Support, Cache Policies & Network Recovery', () => {
  it('TC-07.2-01: marks cached public catalog data as non-live and tracks staleness after TTL', () => {
    let now = 1_000_000;
    const cache = new PartitionedOfflineCache(() => now);

    const setRes = cache.set({
      userId: null,
      resourceKey: 'routes-summary',
      policyClass: 'public_catalog',
      value: [{ id: 'route-1', name: 'Colombo -> Kandy' }]
    });
    expect(setRes.stored).toBe(true);

    const fresh = cache.get({
      userId: null,
      resourceKey: 'routes-summary',
      policyClass: 'public_catalog'
    });
    expect(fresh?.isStale).toBe(false);
    expect(fresh?.isLiveAvailability).toBe(false);

    now += CACHE_POLICIES.public_catalog.maxAgeMs + 1000;
    const stale = cache.get({
      userId: null,
      resourceKey: 'routes-summary',
      policyClass: 'public_catalog'
    });
    expect(stale?.isStale).toBe(true);
    expect(stale?.isLiveAvailability).toBe(false);
  });

  it('TC-07.2-02: prohibits transactional caching and rejects sensitive QR credentials or tokens in cache', () => {
    const cache = new PartitionedOfflineCache();

    const txStore = cache.set({
      userId: 'user-a',
      resourceKey: 'booking-confirm',
      policyClass: 'transactional_never_cache',
      value: { status: 'confirmed' }
    });
    expect(txStore.stored).toBe(false);

    const qrStore = cache.set({
      userId: 'user-a',
      resourceKey: 'ticket-1',
      policyClass: 'user_private_read',
      value: { ticketId: 't1', qrCredential: 'secret-jws-token' }
    });
    expect(qrStore.stored).toBe(false);

    const refStore = cache.set({
      userId: 'user-a',
      resourceKey: 'ticket-2',
      policyClass: 'user_private_read',
      value: { ticketId: 't2', secureVerificationReference: 'digest-123' }
    });
    expect(refStore.stored).toBe(false);
  });

  it('TC-07.2-03: partitions user-private cache by userId and clears cleanly on logout/switch', () => {
    const cache = new PartitionedOfflineCache();

    cache.set({
      userId: 'alice',
      resourceKey: 'inbox',
      policyClass: 'user_private_read',
      value: [{ id: 'n1' }]
    });
    cache.set({
      userId: 'bob',
      resourceKey: 'inbox',
      policyClass: 'user_private_read',
      value: [{ id: 'n2' }]
    });

    expect(
      cache.get({ userId: 'bob', resourceKey: 'inbox', policyClass: 'user_private_read' })?.value
    ).toEqual([{ id: 'n2' }]);
    expect(
      cache.get({ userId: null, resourceKey: 'inbox', policyClass: 'user_private_read' })
    ).toBeNull();

    cache.clearUserPartition('alice');
    expect(
      cache.get({ userId: 'alice', resourceKey: 'inbox', policyClass: 'user_private_read' })
    ).toBeNull();
    expect(
      cache.get({ userId: 'bob', resourceKey: 'inbox', policyClass: 'user_private_read' })
    ).not.toBeNull();
  });

  it('TC-07.2-04: retries safe idempotent reads with bounded backoff, blocks offline mutations, and aborts on epoch change', async () => {
    const offlineMutation = await executeWithBoundedBackoff(
      async () => ({ ok: true, data: 'should-not-run' }),
      { isIdempotent: false, isOnline: false }
    );
    expect(offlineMutation.success).toBe(false);
    expect(offlineMutation.errorCode).toBe('OFFLINE_BLOCKED');
    expect(offlineMutation.attempts).toBe(0);

    let calls = 0;
    const recoveredRead = await executeWithBoundedBackoff(
      async () => {
        calls += 1;
        if (calls < 3) return { ok: false, status: 503, message: 'Transient 503' };
        return { ok: true, data: 'ok' };
      },
      { isIdempotent: true, isOnline: true, maxAttempts: 3, sleepFn: async () => {} }
    );
    expect(recoveredRead.success).toBe(true);
    expect(recoveredRead.attempts).toBe(3);

    // 409 Conflict must NOT be retried
    let conflictCalls = 0;
    const conflictRes = await executeWithBoundedBackoff(
      async () => {
        conflictCalls += 1;
        return { ok: false, status: 409, message: 'Idempotency conflict' };
      },
      { isIdempotent: true, isOnline: true, maxAttempts: 3, sleepFn: async () => {} }
    );
    expect(conflictRes.success).toBe(false);
    expect(conflictCalls).toBe(1);

    // Auth epoch change aborts in-flight response
    let epoch = 1;
    const abortedRes = await executeWithBoundedBackoff(
      async () => {
        epoch = 2; // User logged out mid-flight
        return { ok: true, data: 'stale-user-data' };
      },
      {
        isIdempotent: true,
        isOnline: true,
        getEpoch: () => epoch,
        expectedEpoch: 1,
        sleepFn: async () => {}
      }
    );
    expect(abortedRes.success).toBe(false);
    expect(abortedRes.abortedDueToAuthChange).toBe(true);
  });

  it('TC-07.2-05: prevents infinite refresh loops on rapid network reconnects', async () => {
    let now = 10_000;
    const coordinator = new NetworkReconnectCoordinator({
      cooldownMs: 5000,
      nowProvider: () => now
    });
    let refreshCount = 0;

    const first = await coordinator.triggerRecoveryRefresh(async () => {
      refreshCount += 1;
    });
    expect(first.executed).toBe(true);

    // Rapid reconnect within cooldown is suppressed
    now += 1000;
    const second = await coordinator.triggerRecoveryRefresh(async () => {
      refreshCount += 1;
    });
    expect(second.executed).toBe(false);
    expect(refreshCount).toBe(1);

    // After cooldown expires, recovery refresh is allowed again
    now += 5000;
    const third = await coordinator.triggerRecoveryRefresh(async () => {
      refreshCount += 1;
    });
    expect(third.executed).toBe(true);
    expect(refreshCount).toBe(2);
  });
});
