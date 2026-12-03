/**
 * Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
 * Task 05.3.3: Authoritative PostgreSQL-Backed Booking Lookup Handler
 */

import {
  BackendApiResponse,
  AuthoritativeBookingRecord
} from '../types';
import { validateBookingLookupPayload } from '../validation/reservationValidation';
import {
  BookingLifecycleService,
  UnconfiguredBookingLifecycleService
} from '../services/bookingLifecycle';

export interface BookingHandlerContext {
  authenticatedUserId: string;
  lifecycleService?: BookingLifecycleService;
}

export async function handleBookingLookup(
  rawPayload: unknown,
  context: BookingHandlerContext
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

  const validation = validateBookingLookupPayload(rawPayload);
  if (!validation.isValid || !validation.data) {
    return {
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: validation.error || 'Invalid booking lookup payload.'
      }
    };
  }

  const { bookingId } = validation.data;

  const lifecycleService = context.lifecycleService ?? new UnconfiguredBookingLifecycleService();
  if (!lifecycleService.isConfigured()) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Booking lifecycle database engine is not configured. Booking retrieval is unavailable.'
      }
    };
  }

  const outcome = await lifecycleService.getBooking({
    userId: context.authenticatedUserId,
    bookingId
  });

  if (!outcome.success || !outcome.booking) {
    return {
      success: false,
      error: {
        code: outcome.errorCode || 'BOOKING_NOT_FOUND',
        message: outcome.errorMessage || `Booking '${bookingId}' was not found or does not belong to the authenticated user.`
      }
    };
  }

  return {
    success: true,
    data: outcome.booking
  };
}
