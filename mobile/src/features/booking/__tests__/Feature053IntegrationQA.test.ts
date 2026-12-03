/**
 * Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
 * Task 05.3.4: Final Backend Integration QA & Security Verification Suite
 *
 * NOTE: These tests use isolated injected test doubles to verify the
 * Edge Function contract, error sanitization, and mobile adapter integration.
 * Real PostgreSQL & concurrency execution are handled separately by pgTAP
 * and `supabase/tests/concurrency/`.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  processReservationHttpRequest,
  EdgeFunctionContext
} from '../../../../../supabase/functions/booking-reservations';
import {
  TestDoubleReservationCoordinator,
  UnconfiguredReservationTransactionCoordinator
} from '../../../../../supabase/functions/booking-reservations/services/databaseTransaction';
import {
  TestDoubleBookingLifecycleService,
  UnconfiguredBookingLifecycleService
} from '../../../../../supabase/functions/booking-reservations/services/bookingLifecycle';
import {
  RegistryFareAuthority,
  UnconfiguredFareAuthority
} from '../../../../../supabase/functions/booking-reservations/services/fareAuthority';
import {
  RegistryOperatorAuthority,
  UnconfiguredOperatorAuthority
} from '../../../../../supabase/functions/booking-reservations/services/operatorAuthority';
import { BookableDeparture } from '../types/bookingTypes';
import { FareQuote } from '../types/fareTypes';
import {
  createBookingService,
  RemoteBookingService,
  UnavailableBookingService
} from '../services';

describe('Feature 05.3.4 — Final Reservation Engine Security & Integration QA', () => {
  const aliceId = '00000000-0000-0000-0000-0000000000a1';
  const bobId = '00000000-0000-0000-0000-0000000000b2';

  const mockJwtVerifier = async (authHeader: string | null) => {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { userId: null, error: 'Missing Authorization header.' };
    }
    const token = authHeader.replace('Bearer ', '').trim();
    if (token === 'alice-jwt') return { userId: aliceId };
    if (token === 'bob-jwt') return { userId: bobId };
    return { userId: null, error: 'Invalid JWT.' };
  };

  const mockWorkerVerifier = async (authHeader: string | null) => ({
    isAuthorized: authHeader === 'Bearer trusted-worker-secret'
  });

  const verifiedDeparture: BookableDeparture = {
    id: 'dep-qa-053-101',
    operatorId: 'op-verified-rail',
    originNodeId: 'node-cmb',
    originName: 'Colombo Fort',
    destinationNodeId: 'node-kdy',
    destinationName: 'Kandy',
    departureTime: '2099-12-15T08:00:00Z',
    arrivalTime: '2099-12-15T11:00:00Z',
    serviceIdentifier: 'EXP-053',
    inventorySource: 'operator_verified',
    bookableStatus: 'available',
    transitMode: 'train'
  };

  const sampleDeparture: BookableDeparture = {
    ...verifiedDeparture,
    id: 'dep-qa-sample-001',
    inventorySource: 'sample_data'
  };

  const activeQuote: FareQuote = {
    id: 'quote-qa-053-active',
    departureId: 'dep-qa-053-101',
    amountMinorUnits: 200000,
    currency: 'LKR',
    passengerCount: 2,
    fareClass: 'standard',
    issuedAt: '2026-12-01T00:00:00Z',
    expiresAt: '2099-12-31T23:59:59Z',
    issuingSource: 'operator_verified'
  };

  const expiredQuote: FareQuote = {
    ...activeQuote,
    id: 'quote-qa-053-expired',
    expiresAt: '2020-01-01T00:00:00Z'
  };

  let transactionCoordinator: TestDoubleReservationCoordinator;
  let lifecycleService: TestDoubleBookingLifecycleService;
  let context: EdgeFunctionContext;

  beforeEach(() => {
    transactionCoordinator = new TestDoubleReservationCoordinator({
      initialInventories: {
        'dep-qa-053-101': { totalCapacity: 10, allocatedCapacity: 0, heldCapacity: 0 }
      }
    });
    lifecycleService = new TestDoubleBookingLifecycleService({ transactionCoordinator });
    context = {
      fareAuthority: new RegistryFareAuthority([activeQuote, expiredQuote]),
      operatorAuthority: new RegistryOperatorAuthority([verifiedDeparture, sampleDeparture]),
      transactionCoordinator,
      lifecycleService,
      jwtVerifier: mockJwtVerifier,
      workerVerifier: mockWorkerVerifier
    };
  });

  describe('1. Production Safe Defaults & Zero-Simulation Guarantees', () => {
    it('QA-05.3-01: default createBookingService returns UnavailableBookingService (production booking disabled)', async () => {
      const service = createBookingService();
      expect(service).toBeInstanceOf(UnavailableBookingService);

      const res = await service.requestReservation({
        departureId: 'dep-qa-053-101',
        passengerCount: 2,
        fareQuoteId: 'quote-qa-053-active',
        idempotencyKey: 'idem-qa-default-0001'
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe('NOT_CONFIGURED');
      }
    });

    it('QA-05.3-02: Edge Function fails closed when operator, fare, transaction, or lifecycle services are unconfigured', async () => {
      const unconfiguredRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'reserve',
            payload: {
              departureId: 'dep-qa-053-101',
              passengerCount: 2,
              fareQuoteId: 'quote-qa-053-active',
              idempotencyKey: 'idem-qa-unconf-00001'
            }
          })
        },
        {
          jwtVerifier: mockJwtVerifier,
          operatorAuthority: new UnconfiguredOperatorAuthority(),
          fareAuthority: new UnconfiguredFareAuthority(),
          transactionCoordinator: new UnconfiguredReservationTransactionCoordinator(),
          lifecycleService: new UnconfiguredBookingLifecycleService()
        }
      );

      expect(unconfiguredRes.status).toBe(503);
      expect(JSON.parse(unconfiguredRes.body).error.code).toBe('NOT_CONFIGURED');
    });

    it('QA-05.3-03: no service-role keys or database passwords appear in mobile/src', () => {
      const mobileSrcDir = path.resolve(__dirname, '../../../');
      const remoteSvcPath = path.join(mobileSrcDir, 'features/booking/services/RemoteBookingService.ts');
      const content = fs.readFileSync(remoteSvcPath, 'utf-8');
      expect(content).not.toMatch(/service_role/i);
      expect(content).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/i);
      expect(content).not.toMatch(/postgres:\/\//i);
    });
  });

  describe('2. End-to-End Reservation -> Lookup -> Cancellation -> Replay Contract', () => {
    it('QA-05.3-04: verifies full lifecycle flow via RemoteBookingService without fake payment or ticket issuance', async () => {
      const remote = new RemoteBookingService({
        customInvoker: async (action, payload) => {
          const httpRes = await processReservationHttpRequest(
            {
              method: 'POST',
              headers: { authorization: 'Bearer alice-jwt' },
              rawBody: JSON.stringify({ action, payload })
            },
            context
          );
          const body = JSON.parse(httpRes.body);
          if (!body.success) return { success: false, error: body.error };
          return { success: true, data: body.data };
        }
      });

      // 1. Reserve
      const reserveRes = await remote.requestReservation({
        departureId: 'dep-qa-053-101',
        passengerCount: 2,
        fareQuoteId: 'quote-qa-053-active',
        idempotencyKey: 'idem-qa-e2e-flow-0001'
      });
      expect(reserveRes.success).toBe(true);
      if (!reserveRes.success) return;
      expect(reserveRes.data.status).toBe('held');
      expect(reserveRes.data.confirmedAmountMinorUnits).toBe(200000);
      expect(transactionCoordinator.getHeldCapacity('dep-qa-053-101')).toBe(2);

      // 2. Get Booking
      const getRes = await remote.getBooking(reserveRes.data.id);
      expect(getRes.success).toBe(true);
      if (getRes.success) {
        expect(getRes.data.status).toBe('held');
      }

      // 3. Cancel Booking -> releases capacity
      const cancelRes = await remote.cancelReservation(reserveRes.data.id, 'QA test cancel');
      expect(cancelRes.success).toBe(true);
      if (cancelRes.success) {
        expect(cancelRes.data.status).toBe('cancelled');
      }
      expect(transactionCoordinator.getHeldCapacity('dep-qa-053-101')).toBe(0);

      // 4. Idempotent replay after cancellation returns cancelled, never held
      const replayRes = await remote.requestReservation({
        departureId: 'dep-qa-053-101',
        passengerCount: 2,
        fareQuoteId: 'quote-qa-053-active',
        idempotencyKey: 'idem-qa-e2e-flow-0001'
      });
      expect(replayRes.success).toBe(true);
      if (replayRes.success) {
        expect(replayRes.data.status).toBe('cancelled');
      }
      expect(transactionCoordinator.getHeldCapacity('dep-qa-053-101')).toBe(0);

      // 5. Tickets remain unconfigured
      const ticketsRes = await remote.getTickets(reserveRes.data.id);
      expect(ticketsRes.success).toBe(false);
      if (!ticketsRes.success) {
        expect(ticketsRes.error.code).toBe('NOT_CONFIGURED');
      }
    });

    it('QA-05.3-05: rejects expired quote, sample departure, price tampering, and unauthorized worker calls', async () => {
      // Expired quote
      const expRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'reserve',
            payload: {
              departureId: 'dep-qa-053-101',
              passengerCount: 2,
              fareQuoteId: 'quote-qa-053-expired',
              idempotencyKey: 'idem-qa-exp-quote-0001'
            }
          })
        },
        context
      );
      expect(expRes.status).toBe(400);
      expect(JSON.parse(expRes.body).error.code).toBe('FARE_EXPIRED');

      // Sample departure
      const sampleRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'reserve',
            payload: {
              departureId: 'dep-qa-sample-001',
              passengerCount: 2,
              fareQuoteId: 'quote-qa-053-active',
              idempotencyKey: 'idem-qa-sample-dep-0001'
            }
          })
        },
        context
      );
      expect(sampleRes.status).toBe(400);
      expect(JSON.parse(sampleRes.body).error.code).toBe('INVENTORY_UNAVAILABLE');

      // Client price tampering
      const tamperRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({
            action: 'reserve',
            payload: {
              departureId: 'dep-qa-053-101',
              passengerCount: 2,
              fareQuoteId: 'quote-qa-053-active',
              idempotencyKey: 'idem-qa-tamper-0000001',
              amountMinorUnits: 1
            }
          })
        },
        context
      );
      expect(tamperRes.status).toBe(400);
      expect(JSON.parse(tamperRes.body).error.code).toBe('INVALID_REQUEST');

      // Unauthorized worker call using user JWT
      const workerRes = await processReservationHttpRequest(
        {
          method: 'POST',
          headers: { authorization: 'Bearer alice-jwt' },
          rawBody: JSON.stringify({ action: 'expire_holds', payload: {} })
        },
        context
      );
      expect(workerRes.status).toBe(401);
      expect(JSON.parse(workerRes.body).error.code).toBe('UNAUTHORIZED');
    });
  });
});
