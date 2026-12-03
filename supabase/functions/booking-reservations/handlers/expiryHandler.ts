/**
 * Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
 * Task 05.3.3: Trusted Hold Expiration Worker Handler
 *
 * Security:
 * - Strictly requires trusted server/worker authorization (`workerAuthorized: true`).
 * - Public or ordinary authenticated mobile callers are NEVER permitted to trigger
 *   global hold expiration batches.
 * - Fails closed with NOT_CONFIGURED if lifecycle database service is unconfigured.
 */

import { BackendApiResponse, ExpireHoldsResult } from '../types';
import {
  BookingLifecycleService,
  UnconfiguredBookingLifecycleService
} from '../services/bookingLifecycle';

export interface ExpiryHandlerContext {
  workerAuthorized: boolean;
  lifecycleService?: BookingLifecycleService;
}

export async function handleExpireHolds(
  rawPayload: unknown,
  context: ExpiryHandlerContext
): Promise<BackendApiResponse<ExpireHoldsResult>> {
  if (!context.workerAuthorized) {
    return {
      success: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Trusted server worker authorization is required to run hold expiration.'
      }
    };
  }

  let batchLimit = 100;
  if (rawPayload !== undefined && rawPayload !== null) {
    if (typeof rawPayload !== 'object') {
      return {
        success: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'Expiration payload must be a JSON object.'
        }
      };
    }
    const record = rawPayload as Record<string, unknown>;
    if (record.batchLimit !== undefined) {
      if (
        typeof record.batchLimit !== 'number' ||
        !Number.isInteger(record.batchLimit) ||
        record.batchLimit < 1 ||
        record.batchLimit > 500
      ) {
        return {
          success: false,
          error: {
            code: 'INVALID_REQUEST',
            message: 'batchLimit must be an integer between 1 and 500.'
          }
        };
      }
      batchLimit = record.batchLimit;
    }
  }

  const lifecycleService = context.lifecycleService ?? new UnconfiguredBookingLifecycleService();
  if (!lifecycleService.isConfigured()) {
    return {
      success: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Booking lifecycle database engine is not configured. Hold expiration is unavailable.'
      }
    };
  }

  const outcome = await lifecycleService.expireDueHolds({ batchLimit });
  if (!outcome.success || !outcome.result) {
    return {
      success: false,
      error: {
        code: outcome.errorCode || 'SERVICE_UNAVAILABLE',
        message: outcome.errorMessage || 'Hold expiration batch failed.'
      }
    };
  }

  return {
    success: true,
    data: outcome.result
  };
}
