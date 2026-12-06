/**
 * Waymark Mobile — Feature 07: Mobile Reliability, Offline Support & Release Readiness
 * Task 07.2: Bounded Backoff Retry, Epoch Abort & Reconnect Loop Guard
 */

export interface RetryableOperationOptions {
  isIdempotent: boolean;
  isOnline: boolean;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  getEpoch?: () => number;
  expectedEpoch?: number;
  sleepFn?: (ms: number) => Promise<void>;
}

export interface RetryOutcome<T> {
  success: boolean;
  data?: T;
  attempts: number;
  abortedDueToAuthChange?: boolean;
  errorCode?: 'OFFLINE_BLOCKED' | 'NON_IDEMPOTENT_BLOCKED' | 'ABORTED' | 'REQUEST_FAILED';
  errorMessage?: string;
}

const NON_RETRYABLE_STATUS_CODES = new Set([400, 401, 403, 404, 409, 422]);

/**
 * Executes an operation with bounded exponential backoff ONLY when:
 * - device is online,
 * - operation is explicitly marked idempotent, and
 * - auth epoch has not changed (prevents stale responses after logout/account switch).
 */
export async function executeWithBoundedBackoff<T>(
  operation: () => Promise<{ ok: true; data: T } | { ok: false; status?: number; message: string }>,
  options: RetryableOperationOptions
): Promise<RetryOutcome<T>> {
  if (!options.isOnline) {
    return {
      success: false,
      attempts: 0,
      errorCode: 'OFFLINE_BLOCKED',
      errorMessage: options.isIdempotent
        ? 'Device is offline; displaying cached read-only summary if available.'
        : 'Offline mutations (booking confirmation, payment, ticket issuance) are disabled.'
    };
  }

  const maxAttempts = options.isIdempotent ? Math.max(1, Math.min(options.maxAttempts ?? 3, 4)) : 1;
  const baseDelayMs = options.baseDelayMs ?? 150;
  const maxDelayMs = options.maxDelayMs ?? 1500;
  const sleep = options.sleepFn ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let attempts = 0;
  let lastError = 'Network request failed.';

  while (attempts < maxAttempts) {
    if (
      options.getEpoch &&
      options.expectedEpoch !== undefined &&
      options.getEpoch() !== options.expectedEpoch
    ) {
      return {
        success: false,
        attempts,
        abortedDueToAuthChange: true,
        errorCode: 'ABORTED',
        errorMessage: 'Request aborted because authentication session changed.'
      };
    }

    attempts += 1;
    try {
      const result = await operation();

      if (
        options.getEpoch &&
        options.expectedEpoch !== undefined &&
        options.getEpoch() !== options.expectedEpoch
      ) {
        return {
          success: false,
          attempts,
          abortedDueToAuthChange: true,
          errorCode: 'ABORTED',
          errorMessage: 'Response discarded because authentication session changed.'
        };
      }

      if (result.ok) {
        return { success: true, data: result.data, attempts };
      }

      lastError = result.message;
      if (result.status && NON_RETRYABLE_STATUS_CODES.has(result.status)) {
        return {
          success: false,
          attempts,
          errorCode: 'REQUEST_FAILED',
          errorMessage: lastError
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Unexpected network error.';
    }

    if (attempts < maxAttempts) {
      const delay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempts - 1));
      await sleep(delay);
    }
  }

  return {
    success: false,
    attempts,
    errorCode: 'REQUEST_FAILED',
    errorMessage: lastError
  };
}

/**
 * Prevents infinite refresh loops on rapid online/offline transitions using
 * single-flight deduplication and a bounded cooldown window.
 */
export class NetworkReconnectCoordinator {
  private lastRefreshMs = 0;
  private inFlight = false;
  private readonly cooldownMs: number;
  private readonly nowProvider: () => number;

  constructor(options?: { cooldownMs?: number; nowProvider?: () => number }) {
    this.cooldownMs = options?.cooldownMs ?? 5000;
    this.nowProvider = options?.nowProvider ?? (() => Date.now());
  }

  async triggerRecoveryRefresh(refreshFn: () => Promise<void>): Promise<{ executed: boolean }> {
    const now = this.nowProvider();
    if (this.inFlight || now - this.lastRefreshMs < this.cooldownMs) {
      return { executed: false };
    }

    this.inFlight = true;
    this.lastRefreshMs = now;
    try {
      await refreshFn();
      return { executed: true };
    } finally {
      this.inFlight = false;
    }
  }
}
