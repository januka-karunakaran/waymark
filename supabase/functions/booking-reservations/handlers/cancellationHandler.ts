/**
 * Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
 * Task 05.3.3: Atomic PostgreSQL-Backed Reservation Cancellation Handler
 *
 * Security & Integrity Guarantees:
 * - Removes in-memory production cancellation mutation path.
 * - Mandates verified JWT user identity (`authenticatedUserId`).
 * - Rejects client-controlled ownership or status fields.
 * - Delegates atomic cancellation & held inventory release to `BookingLifecycleService`.
 * - Fails closed with NOT_CONFIGURED if lifecycle database service is unconfigured.
 */

import {
  BackendApiResponse,
  AuthoritativeBookingRecord
} from '../types';
import { validateCancelPayload } from '../validation/reservationValidation';
import {
  BookingLifecycleService,
  UnconfiguredBookingLifecycleService
} from '../services/bookingLifecycle';

export interface CancellationHandlerContext {
  authenticatedUserId: string;
  lifecycleService?: BookingLifecycleService;
}

export async function handleCancellation(
  rawPayload: unknown,
  context: CancellationHandlerContext
): Promise<BackendApiResponse<AuthoritativeBookingRecord>> {
  if (!context.authenticatedUserId || !context.authenticatedUserId.trim()) {
    return {
      success: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required. Missing verified user identity.'
      }
    };
  }

  const validation = validateCancelPayload(rawPayload);
  if (!validation.isValid || !validation.data) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: validation.error || 'Invalid cancellation request payload.'
      }
    };
  }

  const { bookingId, reason } = validation.data;

  const lifecycleService = context.lifecycleService ?? new UnconfiguredBookingLifecycleService();
  if (!lifecycleService.isConfigured()) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Booking lifecycle database engine is not configured. Cancellation is unavailable.'
      }
    };
  }

  const outcome = await lifecycleService.cancelHeldReservation({
    userId: context.authenticatedUserId,
    bookingId,
    reason
  });

  if (!outcome.success || !outcome.booking) {
    return {
      success: false,
      error: {
        code: outcome.errorCode || 'SERVICE_UNAVAILABLE',
        message: outcome.errorMessage || 'Booking cancellation failed.'
      }
    };
  }

  return {
    success: true,
    data: outcome.booking
  };
}
