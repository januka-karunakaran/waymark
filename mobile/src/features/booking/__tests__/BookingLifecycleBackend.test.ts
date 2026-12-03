/**
 * Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
 * Task 05.3.3: Cancellation, Hold Expiry & Booking Lifecycle Backend Tests
 *
 * Verifies:
 * 1. Removal of production in-memory cancellation & lookup paths (fails closed with NOT_CONFIGURED).
 * 2. Cancellation validation, ownership enforcement, and forbidden client field rejection.
 * 3. Atomic cancellation transitions (held -> cancelled) & exact once-only inventory release.
 * 4. pending_inventory -> cancelled without releasing non-existent inventory hold.
 * 5. Terminal & confirmed state protections (no double release, no fake refund).
 * 6. Database failure rollback during cancellation (status & inventory preserved).
 * 7. Hold expiration worker authorization (mobile users & unauthenticated callers denied).
 * 8. Hold expiration batching, overdue vs active holds, missing inventory subtransaction safety.
 * 9. Cancellation vs expiration race ordering (no double release).
 * 10. Idempotent reserve replay after cancellation/expiry never resurrects terminal holds.
 * 11. RemoteBookingService getBooking & cancelReservation integration.
 */

import {
  processReservationHttpRequest,
  EdgeFunctionContext
} from '../../../../../supabase/functions/booking-reservations';
import {
  TestDoubleReservationCoordinator
} from '../../../../../supabase/functions/booking-reservations/services/databaseTransaction';
import {
  TestDoubleBookingLifecycleService,
  UnconfiguredBookingLifecycleService
} from '../../../../../supabase/functions/booking-reservations/services/bookingLifecycle';
import {
  RegistryFareAuthority
} from '../../../../../supabase/functions/booking-reservations/services/fareAuthority';
import {
  RegistryOperatorAuthority
} from '../../../../../supabase/functions/booking-reservations/services/operatorAuthority';
import { AuthoritativeBookingRecord } from '../../../../../supabase/functions/booking-reservations/types';
import { BookableDeparture } from '../types/bookingTypes';
import { FareQuote } from '../types/fareTypes';
import { RemoteBookingService } from '../services/RemoteBookingService';

describe('Feature 05.3.3 — Booking Lifecycle, Cancellation & Hold Expiry', () => {
  const aliceUserId = '00000000-0000-0000-0000-0000000000a1';
  const bobUserId = '00000000-0000-0000-0000-0000000000b2';

  const mockJwtVerifier = async (authHeader: string | null) => {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { userId: null, error: 'Missing or malformed Authorization header.' };
    }
    const token = authHeader.replace('Bearer ', '').trim();
    if (token === 'alice-token') return { userId: aliceUserId };
    if (token === 'bob-token') return { userId: bobUserId };
    return { userId: null, error: 'Invalid bearer token.' };
  };

  const mockWorkerVerifier = async (authHeader: string | null) => {
    if (authHeader === 'Bearer trusted-service-role-worker') {
      return { isAuthorized: true };
    }
    return { isAuthorized: false, error: 'Unauthorized worker caller.' };
  };

  const validDeparture: BookableDeparture = {
    id: 'dep-colombo-galle-301',
    operatorId: 'op-express-rail',
    originNodeId: 'node-colombo',
    originName: 'Colombo Fort',
    destinationNodeId: 'node-galle',
    destinationName: 'Galle Terminal',
    departureTime: '2026-12-20T08:00:00Z',
    arrivalTime: '2026-12-20T10:30:00Z',
    serviceIdentifier: 'EXP-301',
    inventorySource: 'operator_verified',
    bookableStatus: 'available',
    transitMode: 'train'
  };

  const validQuote: FareQuote = {
    id: 'quote-lifecycle-301',
    departureId: 'dep-colombo-galle-301',
    amountMinorUnits: 300000,
    currency: 'LKR',
    passengerCount: 3,
    fareClass: 'standard',
    issuedAt: '2026-12-03T00:00:00Z',
    expiresAt: '2099-12-31T23:59:59Z',
    issuingSource: 'operator_verified'
  };

  let fareAuthority: RegistryFareAuthority;
  let operatorAuthority: RegistryOperatorAuthority;
  let transactionCoordinator: TestDoubleReservationCoordinator;
  let lifecycleService: TestDoubleBookingLifecycleService;
  let context: EdgeFunctionContext;

  beforeEach(() => {
    fareAuthority = new RegistryFareAuthority([validQuote]);
    operatorAuthority = new RegistryOperatorAuthority([validDeparture]);
    transactionCoordinator = new TestDoubleReservationCoordinator({
      initialInventories: {
        'dep-colombo-galle-301': { totalCapacity: 20, allocatedCapacity: 0, heldCapacity: 0 }
      }
    });
    lifecycleService = new TestDoubleBookingLifecycleService({
      transactionCoordinator
    });
    context = {
      fareAuthority,
      operatorAuthority,
      transactionCoordinator,
      lifecycleService,
      jwtVerifier: mockJwtVerifier,
      workerVerifier: mockWorkerVerifier
    };
  });

  async function createHeldBookingForAlice(idempotencyKey = 'idem-lifecycle-test-0001'): Promise<AuthoritativeBookingRecord> {
    const res = await processReservationHttpRequest(
      {
        method: 'POST',
        headers: { authorization: 'Bearer alice-token' },
        rawBody: JSON.stringify({
          action: 'reserve',
          payload: {
            departureId: 'dep-colombo-galle-301',
            passengerCount: 3,
            fareQuoteId: 'quote-lifecycle-301',
            idempotencyKey
          }
        })
      },
      context
    );
    expect(res.status).toBe(201);
    return JSON.parse(res.body).data as AuthoritativeBookingRecord;
  }

  // ==========================================================================
  // 1. PRODUCTION FAILSAFE: REMOVAL OF IN-MEMORY CANCELLATION & LOOKUP
  // ==========================================================================
  describe('1. Production Failsafe: Removal of In-Memory Lifecycle Path', () => {
    it('TC-05.3.3-01: cancel fails closed with 503 NOT_CONFIGURED even if legacy bookingStore is passed', async () => {
      const legacyBookingStore = new Map<string, AuthoritativeBookingRecord>();
      legacyBookingStore.set('booking-in-mem-1', {
        id: 'booking-in-mem-1',
        userId: aliceUserId,
        departureId: 'dep-colombo-galle-301',
        passengerCount: 2,
        fareQuoteId: 'quote-lifecycle-301',
        totalAmountMinorUnits: 200000,
        currency: 'LKR',
        status: 'held',
        idempotencyKey: 'idem-legacy-store-1234',
        holdExpiresAt: '2099-12-31T23:59:59Z',
        createdAt: '2026-12-03T00:00:00Z',
        updatedAt: '2026-12-03T00:00:00Z'
      });

      const res = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({
            action: 'cancel',
            payload: { bookingId: 'booking-in-mem-1' }
          })
        },
        {
          jwtVerifier: mockJwtVerifier,
          bookingStore: legacyBookingStore,
          lifecycleService: new UnconfiguredBookingLifecycleService()
        }
      );

      expect(res.status).toBe(503);
      const parsed = JSON.parse(res.body);
      expect(parsed.success).toBe(false);
      expect(parsed.error.code).toBe('NOT_CONFIGURED');
    });

    it('TC-05.3.3-02: get_booking fails closed with 503 NOT_CONFIGURED when lifecycleService is unconfigured', async () => {
      const res = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({
            action: 'get_booking',
            payload: { bookingId: '00000000-0000-0000-0000-000000000123' }
          })
        },
        {
          jwtVerifier: mockJwtVerifier,
          lifecycleService: new UnconfiguredBookingLifecycleService()
        }
      );

      expect(res.status).toBe(503);
      expect(JSON.parse(res.body).error.code).toBe('NOT_CONFIGURED');
    });
  });

  // ==========================================================================
  // 2. CANCELLATION VALIDATION, OWNERSHIP & ATOMIC INVENTORY RELEASE
  // ==========================================================================
  describe('2. Atomic Cancellation & Inventory Release', () => {
    it('TC-05.3.3-03: rejects unauthenticated cancellation and client-supplied userId/status overrides', async () => {
      const unauthRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: {},
          rawBody: JSON.stringify({ action: 'cancel', payload: { bookingId: 'abc-123' } })
        },
        context
      );
      expect(unauthRes.status).toBe(401);

      const spoofRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({
            action: 'cancel',
            payload: {
              bookingId: 'abc-123',
              userId: bobUserId,
              status: 'refunded'
            }
          })
        },
        context
      );
      expect(spoofRes.status).toBe(400);
      expect(JSON.parse(spoofRes.body).error.code).toBe('INVALID_REQUEST');
    });

    it('TC-05.3.3-04: cancels held booking atomically and releases held_capacity exactly once', async () => {
      const booking = await createHeldBookingForAlice();
      expect(transactionCoordinator.getHeldCapacity('dep-colombo-galle-301')).toBe(3);

      const cancelRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({
            action: 'cancel',
            payload: { bookingId: booking.id, reason: 'Schedule changed' }
          })
        },
        context
      );

      expect(cancelRes.status).toBe(200);
      const parsed = JSON.parse(cancelRes.body);
      expect(parsed.success).toBe(true);
      expect(parsed.data.status).toBe('cancelled');
      expect(transactionCoordinator.getHeldCapacity('dep-colombo-galle-301')).toBe(0);

      // Repeat cancellation rejected with 409 and does NOT decrement held_capacity below 0
      const repeatRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({
            action: 'cancel',
            payload: { bookingId: booking.id }
          })
        },
        context
      );
      expect(repeatRes.status).toBe(409);
      expect(JSON.parse(repeatRes.body).error.code).toBe('INVALID_STATE_TRANSITION');
      expect(transactionCoordinator.getHeldCapacity('dep-colombo-galle-301')).toBe(0);
    });

    it('TC-05.3.3-05: cancels pending_inventory without releasing non-existent inventory hold', async () => {
      const pendingBooking: AuthoritativeBookingRecord = {
        id: 'pending-booking-001',
        userId: aliceUserId,
        departureId: 'dep-colombo-galle-301',
        passengerCount: 2,
        fareQuoteId: 'quote-lifecycle-301',
        totalAmountMinorUnits: 200000,
        currency: 'LKR',
        status: 'pending_inventory',
        idempotencyKey: 'idem-pending-00000001',
        holdExpiresAt: null,
        createdAt: '2026-12-03T00:00:00Z',
        updatedAt: '2026-12-03T00:00:00Z'
      };
      const isolatedLifecycle = new TestDoubleBookingLifecycleService({
        initialInventories: {
          'dep-colombo-galle-301': { totalCapacity: 20, allocatedCapacity: 0, heldCapacity: 5 }
        },
        initialBookings: [pendingBooking]
      });

      const res = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({
            action: 'cancel',
            payload: { bookingId: 'pending-booking-001' }
          })
        },
        { ...context, lifecycleService: isolatedLifecycle }
      );

      expect(res.status).toBe(200);
      expect(JSON.parse(res.body).data.status).toBe('cancelled');
      // heldCapacity must remain 5 (unchanged)
      expect(isolatedLifecycle.getInventory('dep-colombo-galle-301')?.heldCapacity).toBe(5);
    });

    it('TC-05.3.3-06: rejects cross-user cancellation and confirmed/ticket_issued cancellation', async () => {
      const booking = await createHeldBookingForAlice();

      // Bob cannot cancel Alice's booking -> 404 BOOKING_NOT_FOUND
      const bobRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer bob-token' },
          rawBody: JSON.stringify({ action: 'cancel', payload: { bookingId: booking.id } })
        },
        context
      );
      expect(bobRes.status).toBe(404);
      expect(JSON.parse(bobRes.body).error.code).toBe('BOOKING_NOT_FOUND');

      // Confirmed booking cannot be cancelled via hold endpoint -> 409 INVALID_STATE_TRANSITION
      const confirmedLifecycle = new TestDoubleBookingLifecycleService({
        initialInventories: {
          'dep-colombo-galle-301': { totalCapacity: 20, allocatedCapacity: 2, heldCapacity: 0 }
        },
        initialBookings: [
          {
            ...booking,
            id: 'confirmed-booking-001',
            status: 'confirmed'
          }
        ]
      });
      const confRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({ action: 'cancel', payload: { bookingId: 'confirmed-booking-001' } })
        },
        { ...context, lifecycleService: confirmedLifecycle }
      );
      expect(confRes.status).toBe(409);
      expect(JSON.parse(confRes.body).error.code).toBe('INVALID_STATE_TRANSITION');
    });

    it('TC-05.3.3-07: database failure during cancellation rolls back cleanly without changing status or inventory', async () => {
      const booking = await createHeldBookingForAlice();
      lifecycleService.setSimulateDbFailure(true);

      const res = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({ action: 'cancel', payload: { bookingId: booking.id } })
        },
        context
      );

      expect(res.status).toBe(500);
      expect(JSON.parse(res.body).error.code).toBe('SERVICE_UNAVAILABLE');
      expect(transactionCoordinator.getHeldCapacity('dep-colombo-galle-301')).toBe(3);
      expect(lifecycleService.getBookingRecord(booking.id)?.status).toBe('held');
    });
  });

  // ==========================================================================
  // 3. HOLD EXPIRATION WORKER & RACE CONDITIONS
  // ==========================================================================
  describe('3. Hold Expiration Worker & Cancellation/Expiry Races', () => {
    it('TC-05.3.3-08: expire_holds denies public and mobile user JWTs (requires trusted worker auth)', async () => {
      const mobileUserRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({ action: 'expire_holds', payload: { batchLimit: 10 } })
        },
        context
      );
      expect(mobileUserRes.status).toBe(401);
      expect(JSON.parse(mobileUserRes.body).error.code).toBe('UNAUTHORIZED');

      // Default context without custom workerVerifier also fails closed
      const defaultCtxRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer trusted-service-role-worker' },
          rawBody: JSON.stringify({ action: 'expire_holds', payload: {} })
        },
        { lifecycleService }
      );
      expect(defaultCtxRes.status).toBe(401);
    });

    it('TC-05.3.3-09: expires overdue holds, leaves active holds untouched, and skips missing inventory safely', async () => {
      let currentNow = new Date('2026-12-03T12:00:00Z').getTime();
      const isolatedLifecycle = new TestDoubleBookingLifecycleService({
        initialInventories: {
          'dep-colombo-galle-301': { totalCapacity: 20, allocatedCapacity: 0, heldCapacity: 5 }
        },
        initialBookings: [
          {
            id: 'overdue-1',
            userId: aliceUserId,
            departureId: 'dep-colombo-galle-301',
            passengerCount: 2,
            fareQuoteId: 'quote-lifecycle-301',
            totalAmountMinorUnits: 200000,
            currency: 'LKR',
            status: 'held',
            idempotencyKey: 'idem-overdue-1-000000',
            holdExpiresAt: '2026-12-03T11:55:00Z', // 5 mins overdue
            createdAt: '2026-12-03T11:40:00Z',
            updatedAt: '2026-12-03T11:40:00Z'
          },
          {
            id: 'active-1',
            userId: bobUserId,
            departureId: 'dep-colombo-galle-301',
            passengerCount: 3,
            fareQuoteId: 'quote-lifecycle-301',
            totalAmountMinorUnits: 300000,
            currency: 'LKR',
            status: 'held',
            idempotencyKey: 'idem-active-1-0000000',
            holdExpiresAt: '2026-12-03T12:10:00Z', // 10 mins remaining
            createdAt: '2026-12-03T11:55:00Z',
            updatedAt: '2026-12-03T11:55:00Z'
          },
          {
            id: 'corrupt-missing-inv',
            userId: aliceUserId,
            departureId: 'dep-missing-999',
            passengerCount: 1,
            fareQuoteId: 'quote-lifecycle-301',
            totalAmountMinorUnits: 100000,
            currency: 'LKR',
            status: 'held',
            idempotencyKey: 'idem-missing-inv-0000',
            holdExpiresAt: '2026-12-03T11:50:00Z',
            createdAt: '2026-12-03T11:35:00Z',
            updatedAt: '2026-12-03T11:35:00Z'
          }
        ],
        nowProvider: () => currentNow
      });

      const workerRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer trusted-service-role-worker' },
          rawBody: JSON.stringify({ action: 'expire_holds', payload: { batchLimit: 50 } })
        },
        { ...context, lifecycleService: isolatedLifecycle }
      );

      expect(workerRes.status).toBe(200);
      const parsed = JSON.parse(workerRes.body);
      expect(parsed.data.expiredCount).toBe(1);
      expect(parsed.data.releasedSeats).toBe(2);
      expect(parsed.data.failedCount).toBe(1);
      expect(parsed.data.expiredBookingIds).toEqual(['overdue-1']);

      // Overdue -> expired, Active -> held, Missing inv -> still held (subtransaction rolled back)
      expect(isolatedLifecycle.getBookingRecord('overdue-1')?.status).toBe('expired');
      expect(isolatedLifecycle.getBookingRecord('active-1')?.status).toBe('held');
      expect(isolatedLifecycle.getBookingRecord('corrupt-missing-inv')?.status).toBe('held');
      expect(isolatedLifecycle.getInventory('dep-colombo-galle-301')?.heldCapacity).toBe(3);

      // Re-running expiry worker immediately processes 0 valid holds
      const repeatWorkerRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer trusted-service-role-worker' },
          rawBody: JSON.stringify({ action: 'expire_holds', payload: { batchLimit: 50 } })
        },
        { ...context, lifecycleService: isolatedLifecycle }
      );
      expect(JSON.parse(repeatWorkerRes.body).data.expiredCount).toBe(0);
      expect(isolatedLifecycle.getInventory('dep-colombo-galle-301')?.heldCapacity).toBe(3);

      // Advance clock past active-1 expiry
      currentNow = new Date('2026-12-03T12:15:00Z').getTime();
      const secondPassRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer trusted-service-role-worker' },
          rawBody: JSON.stringify({ action: 'expire_holds', payload: {} })
        },
        { ...context, lifecycleService: isolatedLifecycle }
      );
      expect(JSON.parse(secondPassRes.body).data.expiredCount).toBe(1);
      expect(isolatedLifecycle.getBookingRecord('active-1')?.status).toBe('expired');
      expect(isolatedLifecycle.getInventory('dep-colombo-galle-301')?.heldCapacity).toBe(0);
    });

    it('TC-05.3.3-10: handles cancellation vs expiry race cleanly with zero double-release', async () => {
      const booking = await createHeldBookingForAlice('idem-race-cancel-first-01');
      // Advance lifecycle clock past hold expiration
      lifecycleService.setNowProvider(() => Date.now() + 30 * 60 * 1000);

      // Scenario A: Cancellation runs first -> releases 3 seats
      const cancelRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({ action: 'cancel', payload: { bookingId: booking.id } })
        },
        context
      );
      expect(cancelRes.status).toBe(200);
      expect(transactionCoordinator.getHeldCapacity('dep-colombo-galle-301')).toBe(0);

      // Expiry worker runs later -> 0 expired, 0 seats released
      const expiryRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer trusted-service-role-worker' },
          rawBody: JSON.stringify({ action: 'expire_holds', payload: {} })
        },
        context
      );
      expect(JSON.parse(expiryRes.body).data.expiredCount).toBe(0);
      expect(transactionCoordinator.getHeldCapacity('dep-colombo-galle-301')).toBe(0);
    });
  });

  // ==========================================================================
  // 4. IDEMPOTENCY AFTER TERMINAL TRANSITIONS & REMOTE SERVICE
  // ==========================================================================
  describe('4. Idempotency After Terminal Transitions & RemoteBookingService', () => {
    it('TC-05.3.3-11: idempotent reserve replay after cancellation or expiry returns terminal status and never resurrects hold', async () => {
      const key = 'idem-terminal-replay-0001';
      const booking = await createHeldBookingForAlice(key);
      expect(transactionCoordinator.getHeldCapacity('dep-colombo-galle-301')).toBe(3);

      // Cancel booking
      const cancelRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({ action: 'cancel', payload: { bookingId: booking.id } })
        },
        context
      );
      expect(cancelRes.status).toBe(200);
      expect(transactionCoordinator.getHeldCapacity('dep-colombo-galle-301')).toBe(0);

      // Replay original reserve request with same idempotencyKey
      const replayRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-token' },
          rawBody: JSON.stringify({
            action: 'reserve',
            payload: {
              departureId: 'dep-colombo-galle-301',
              passengerCount: 3,
              fareQuoteId: 'quote-lifecycle-301',
              idempotencyKey: key
            }
          })
        },
        context
      );

      const replayBody = JSON.parse(replayRes.body);
      expect(replayBody.success).toBe(true);
      expect(replayBody.data.id).toBe(booking.id);
      // MUST reflect 'cancelled', NEVER 'held'
      expect(replayBody.data.status).toBe('cancelled');
      // MUST NOT allocate inventory
      expect(transactionCoordinator.getHeldCapacity('dep-colombo-galle-301')).toBe(0);
    });

    it('TC-05.3.3-12: RemoteBookingService delegates getBooking and cancelReservation and keeps getTickets disabled', async () => {
      const booking = await createHeldBookingForAlice('idem-remote-svc-00001');

      const remoteService = new RemoteBookingService({
        customInvoker: async (action, payload) => {
          const httpRes = await processReservationHttpRequest(
            {
              method: 'POST',
              headers: { authorization: 'Bearer alice-token' },
              rawBody: JSON.stringify({ action, payload })
            },
            context
          );
          const parsed = JSON.parse(httpRes.body);
          if (!parsed.success) {
            return { success: false, error: parsed.error };
          }
          return { success: true, data: parsed.data };
        }
      });

      const lookupRes = await remoteService.getBooking(booking.id);
      expect(lookupRes.success).toBe(true);
      if (lookupRes.success) {
        expect(lookupRes.data.status).toBe('held');
      }

      const cancelRes = await remoteService.cancelReservation(booking.id, 'Mobile cancel');
      expect(cancelRes.success).toBe(true);
      if (cancelRes.success) {
        expect(cancelRes.data.status).toBe('cancelled');
      }

      const ticketsRes = await remoteService.getTickets(booking.id);
      expect(ticketsRes.success).toBe(false);
      if (!ticketsRes.success) {
        expect(ticketsRes.error.code).toBe('NOT_CONFIGURED');
      }
    });
  });
});
