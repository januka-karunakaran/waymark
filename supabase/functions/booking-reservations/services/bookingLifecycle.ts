/**
 * Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
 * Task 05.3.3: Booking Lifecycle Service (Cancellation, Hold Expiry & Retrieval)
 *
 * Requirements:
 * - Eliminates production in-memory cancellation and lookup paths.
 * - Delegates lifecycle mutations to atomic PostgreSQL procedures in `private` schema.
 * - Fails closed with NOT_CONFIGURED when no database coordinator is wired.
 * - Guarantees exactly-once held inventory release and safe terminal-state behavior.
 */

import { AuthoritativeBookingRecord, ExpireHoldsResult } from '../types';
import { BookingErrorCode } from '../../../../mobile/src/features/booking/services/BookingService';
import {
  MinimalSupabaseRpcClient,
  TestDoubleReservationCoordinator
} from './databaseTransaction';

export interface LifecycleCancelParams {
  userId: string;
  bookingId: string;
  reason?: string;
}

export interface LifecycleCancelOutcome {
  success: boolean;
  booking?: AuthoritativeBookingRecord;
  inventoryReleased?: boolean;
  releasedSeats?: number;
  errorCode?: BookingErrorCode;
  errorMessage?: string;
}

export interface LifecycleExpiryParams {
  batchLimit?: number;
}

export interface LifecycleExpiryOutcome {
  success: boolean;
  result?: ExpireHoldsResult;
  errorCode?: BookingErrorCode;
  errorMessage?: string;
}

export interface LifecycleLookupParams {
  userId: string;
  bookingId: string;
}

export interface LifecycleLookupOutcome {
  success: boolean;
  booking?: AuthoritativeBookingRecord;
  errorCode?: BookingErrorCode;
  errorMessage?: string;
}

export interface BookingLifecycleService {
  isConfigured(): boolean;
  cancelHeldReservation(params: LifecycleCancelParams): Promise<LifecycleCancelOutcome>;
  expireDueHolds(params?: LifecycleExpiryParams): Promise<LifecycleExpiryOutcome>;
  getBooking(params: LifecycleLookupParams): Promise<LifecycleLookupOutcome>;
}

/**
 * Production Safe Fallback Lifecycle Service:
 * Fails closed with NOT_CONFIGURED when PostgreSQL lifecycle RPCs are not wired.
 */
export class UnconfiguredBookingLifecycleService implements BookingLifecycleService {
  isConfigured(): boolean {
    return false;
  }

  async cancelHeldReservation(_params: LifecycleCancelParams): Promise<LifecycleCancelOutcome> {
    return {
      success: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Booking lifecycle database engine is not configured. Cancellation is unavailable.'
    };
  }

  async expireDueHolds(_params?: LifecycleExpiryParams): Promise<LifecycleExpiryOutcome> {
    return {
      success: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Booking lifecycle database engine is not configured. Hold expiration is unavailable.'
    };
  }

  async getBooking(_params: LifecycleLookupParams): Promise<LifecycleLookupOutcome> {
    return {
      success: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'Booking lifecycle database engine is not configured. Booking retrieval is unavailable.'
    };
  }
}

export interface SchemaScopedSupabaseRpcClient extends MinimalSupabaseRpcClient {
  schema?(schemaName: string): MinimalSupabaseRpcClient;
}

/**
 * Production Supabase PostgreSQL Lifecycle Service:
 * Invokes `private.cancel_reservation_hold`, `private.expire_reservation_holds`,
 * and `private.get_booking_for_user` via service_role client.
 */
export class SupabaseRpcBookingLifecycleService implements BookingLifecycleService {
  private serviceClient: SchemaScopedSupabaseRpcClient;

  constructor(serviceClient: SchemaScopedSupabaseRpcClient) {
    this.serviceClient = serviceClient;
  }

  isConfigured(): boolean {
    return Boolean(this.serviceClient);
  }

  private getPrivateClient(): MinimalSupabaseRpcClient {
    if (typeof this.serviceClient.schema === 'function') {
      return this.serviceClient.schema('private');
    }
    return this.serviceClient;
  }

  async cancelHeldReservation(params: LifecycleCancelParams): Promise<LifecycleCancelOutcome> {
    try {
      const { data, error } = await this.getPrivateClient().rpc('cancel_reservation_hold', {
        p_user_id: params.userId,
        p_booking_id: params.bookingId,
        p_reason: params.reason ?? null
      });

      if (error || !data || typeof data !== 'object') {
        return {
          success: false,
          errorCode: 'SERVICE_UNAVAILABLE',
          errorMessage: 'Database cancellation transaction failed.'
        };
      }

      const rpc = data as {
        success: boolean;
        booking?: AuthoritativeBookingRecord;
        inventory_released?: boolean;
        released_seats?: number;
        error_code?: BookingErrorCode;
        error_message?: string;
      };

      if (!rpc.success || !rpc.booking) {
        return {
          success: false,
          errorCode: rpc.error_code || 'SERVICE_UNAVAILABLE',
          errorMessage: rpc.error_message || 'Booking cancellation failed.'
        };
      }

      return {
        success: true,
        booking: rpc.booking,
        inventoryReleased: Boolean(rpc.inventory_released),
        releasedSeats: rpc.released_seats ?? 0
      };
    } catch {
      return {
        success: false,
        errorCode: 'SERVICE_UNAVAILABLE',
        errorMessage: 'Unexpected database error during booking cancellation.'
      };
    }
  }

  async expireDueHolds(params: LifecycleExpiryParams = {}): Promise<LifecycleExpiryOutcome> {
    try {
      const { data, error } = await this.getPrivateClient().rpc('expire_reservation_holds', {
        p_batch_limit: params.batchLimit ?? 100
      });

      if (error || !data || typeof data !== 'object') {
        return {
          success: false,
          errorCode: 'SERVICE_UNAVAILABLE',
          errorMessage: 'Database hold expiration batch failed.'
        };
      }

      const rpc = data as {
        success: boolean;
        expired_count?: number;
        released_seats?: number;
        failed_count?: number;
        expired_booking_ids?: string[];
        processed_at?: string;
        error_code?: BookingErrorCode;
        error_message?: string;
      };

      if (!rpc.success) {
        return {
          success: false,
          errorCode: rpc.error_code || 'SERVICE_UNAVAILABLE',
          errorMessage: rpc.error_message || 'Hold expiration failed.'
        };
      }

      return {
        success: true,
        result: {
          expiredCount: rpc.expired_count ?? 0,
          releasedSeats: rpc.released_seats ?? 0,
          failedCount: rpc.failed_count ?? 0,
          expiredBookingIds: rpc.expired_booking_ids ?? [],
          processedAt: rpc.processed_at ?? new Date().toISOString()
        }
      };
    } catch {
      return {
        success: false,
        errorCode: 'SERVICE_UNAVAILABLE',
        errorMessage: 'Unexpected database error during hold expiration.'
      };
    }
  }

  async getBooking(params: LifecycleLookupParams): Promise<LifecycleLookupOutcome> {
    try {
      const { data, error } = await this.getPrivateClient().rpc('get_booking_for_user', {
        p_user_id: params.userId,
        p_booking_id: params.bookingId
      });

      if (error || !data || typeof data !== 'object') {
        return {
          success: false,
          errorCode: 'SERVICE_UNAVAILABLE',
          errorMessage: 'Database booking retrieval failed.'
        };
      }

      const rpc = data as {
        success: boolean;
        booking?: AuthoritativeBookingRecord;
        error_code?: BookingErrorCode;
        error_message?: string;
      };

      if (!rpc.success || !rpc.booking) {
        return {
          success: false,
          errorCode: rpc.error_code || 'BOOKING_NOT_FOUND',
          errorMessage: rpc.error_message || 'Booking was not found.'
        };
      }

      return {
        success: true,
        booking: rpc.booking
      };
    } catch {
      return {
        success: false,
        errorCode: 'SERVICE_UNAVAILABLE',
        errorMessage: 'Unexpected database error during booking lookup.'
      };
    }
  }
}

/**
 * Isolated Test Double for Lifecycle Operations.
 * Models atomic locking, single-release inventory invariants, expiry batches,
 * and transaction rollback. NEVER used as production authority.
 */
export class TestDoubleBookingLifecycleService implements BookingLifecycleService {
  private inventories: Map<string, { totalCapacity: number; allocatedCapacity: number; heldCapacity: number }>;
  private bookings: Map<string, AuthoritativeBookingRecord>;
  private simulateDbFailure: boolean;
  private nowProvider: () => number;

  constructor(options?: {
    transactionCoordinator?: TestDoubleReservationCoordinator;
    initialInventories?: Record<string, { totalCapacity: number; allocatedCapacity: number; heldCapacity: number }>;
    initialBookings?: AuthoritativeBookingRecord[];
    simulateDbFailure?: boolean;
    nowProvider?: () => number;
  }) {
    if (options?.transactionCoordinator) {
      const state = options.transactionCoordinator.getInternalState();
      this.inventories = state.inventories;
      this.bookings = state.bookings;
    } else {
      this.inventories = new Map();
      if (options?.initialInventories) {
        for (const [depId, inv] of Object.entries(options.initialInventories)) {
          this.inventories.set(depId, { ...inv });
        }
      }
      this.bookings = new Map();
    }

    if (options?.initialBookings) {
      for (const b of options.initialBookings) {
        this.bookings.set(b.id, { ...b });
      }
    }

    this.simulateDbFailure = Boolean(options?.simulateDbFailure);
    this.nowProvider = options?.nowProvider ?? (() => Date.now());
  }

  isConfigured(): boolean {
    return true;
  }

  setSimulateDbFailure(val: boolean): void {
    this.simulateDbFailure = val;
  }

  setNowProvider(fn: () => number): void {
    this.nowProvider = fn;
  }

  getInventory(departureId: string): { totalCapacity: number; allocatedCapacity: number; heldCapacity: number } | undefined {
    const inv = this.inventories.get(departureId);
    return inv ? { ...inv } : undefined;
  }

  getBookingRecord(bookingId: string): AuthoritativeBookingRecord | undefined {
    const b = this.bookings.get(bookingId);
    return b ? { ...b } : undefined;
  }

  async cancelHeldReservation(params: LifecycleCancelParams): Promise<LifecycleCancelOutcome> {
    if (this.simulateDbFailure) {
      return {
        success: false,
        errorCode: 'SERVICE_UNAVAILABLE',
        errorMessage: 'Simulated PostgreSQL transaction failure during cancellation. Rolled back.'
      };
    }

    const booking = this.bookings.get(params.bookingId);
    if (!booking || booking.userId !== params.userId) {
      return {
        success: false,
        errorCode: 'BOOKING_NOT_FOUND',
        errorMessage: `Booking '${params.bookingId}' was not found or does not belong to the authenticated user.`
      };
    }

    if (booking.status !== 'held' && booking.status !== 'pending_inventory') {
      return {
        success: false,
        errorCode: 'INVALID_STATE_TRANSITION',
        errorMessage: `Cannot cancel booking with current status '${booking.status}'. Only active held reservations can be cancelled.`
      };
    }

    let releasedSeats = 0;
    let inventoryReleased = false;

    if (booking.status === 'held') {
      const inv = this.inventories.get(booking.departureId);
      if (!inv) {
        return {
          success: false,
          errorCode: 'SERVICE_UNAVAILABLE',
          errorMessage: 'Inventory record missing for departure; transaction rolled back.'
        };
      }
      if (inv.heldCapacity < booking.passengerCount) {
        return {
          success: false,
          errorCode: 'SERVICE_UNAVAILABLE',
          errorMessage: 'Inventory invariant violation; transaction rolled back.'
        };
      }
      inv.heldCapacity -= booking.passengerCount;
      releasedSeats = booking.passengerCount;
      inventoryReleased = true;
    }

    const updated: AuthoritativeBookingRecord = {
      ...booking,
      status: 'cancelled',
      updatedAt: new Date(this.nowProvider()).toISOString()
    };
    this.bookings.set(booking.id, updated);

    return {
      success: true,
      booking: updated,
      inventoryReleased,
      releasedSeats
    };
  }

  async expireDueHolds(params: LifecycleExpiryParams = {}): Promise<LifecycleExpiryOutcome> {
    if (this.simulateDbFailure) {
      return {
        success: false,
        errorCode: 'SERVICE_UNAVAILABLE',
        errorMessage: 'Simulated PostgreSQL transaction failure during hold expiration. Rolled back.'
      };
    }

    const limit = Math.max(1, Math.min(params.batchLimit ?? 100, 500));
    const nowMs = this.nowProvider();

    const dueBookings = Array.from(this.bookings.values())
      .filter((b) => {
        if (b.status !== 'held' || !b.holdExpiresAt) return false;
        const expMs = new Date(b.holdExpiresAt).getTime();
        return !Number.isNaN(expMs) && expMs <= nowMs;
      })
      .sort((a, b) => new Date(a.holdExpiresAt!).getTime() - new Date(b.holdExpiresAt!).getTime())
      .slice(0, limit);

    let expiredCount = 0;
    let releasedSeats = 0;
    let failedCount = 0;
    const expiredBookingIds: string[] = [];

    for (const booking of dueBookings) {
      const inv = this.inventories.get(booking.departureId);
      if (!inv || inv.heldCapacity < booking.passengerCount) {
        // Subtransaction rollback: do not mark expired if inventory cannot be safely released
        failedCount += 1;
        continue;
      }

      inv.heldCapacity -= booking.passengerCount;
      const updated: AuthoritativeBookingRecord = {
        ...booking,
        status: 'expired',
        updatedAt: new Date(nowMs).toISOString()
      };
      this.bookings.set(booking.id, updated);

      expiredCount += 1;
      releasedSeats += booking.passengerCount;
      expiredBookingIds.push(booking.id);
    }

    return {
      success: true,
      result: {
        expiredCount,
        releasedSeats,
        failedCount,
        expiredBookingIds,
        processedAt: new Date(nowMs).toISOString()
      }
    };
  }

  async getBooking(params: LifecycleLookupParams): Promise<LifecycleLookupOutcome> {
    if (this.simulateDbFailure) {
      return {
        success: false,
        errorCode: 'SERVICE_UNAVAILABLE',
        errorMessage: 'Simulated PostgreSQL error during booking retrieval.'
      };
    }

    const booking = this.bookings.get(params.bookingId);
    if (!booking || booking.userId !== params.userId) {
      return {
        success: false,
        errorCode: 'BOOKING_NOT_FOUND',
        errorMessage: `Booking '${params.bookingId}' was not found or does not belong to the authenticated user.`
      };
    }

    return {
      success: true,
      booking: { ...booking }
    };
  }
}
