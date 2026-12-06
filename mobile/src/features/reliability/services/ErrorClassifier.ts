/**
 * Waymark Mobile — Feature 07: Mobile Reliability, Offline Support & Release Readiness
 * Task 07.3: Centralized Safe Error Classification & Stack-Trace Sanitization
 */

export type OperationalErrorCategory =
  | 'auth'
  | 'network'
  | 'booking'
  | 'payment'
  | 'ticket'
  | 'notification'
  | 'configuration'
  | 'unexpected';

export interface SafeClassifiedError {
  category: OperationalErrorCategory;
  userMessage: string;
  correlationId: string;
  retryable: boolean;
  isFailClosed: boolean;
}

const DEFAULT_USER_MESSAGES: Record<OperationalErrorCategory, string> = {
  auth: 'Authentication could not be verified. Please sign in again.',
  network: 'Network connection is unavailable. Please check your connection and retry.',
  booking: 'Reservation request could not be completed. Please review availability and try again.',
  payment: 'Payment could not be processed. No new charge was confirmed.',
  ticket: 'Digital ticket information is currently unavailable.',
  notification: 'Notification service is currently unavailable.',
  configuration: 'This feature is not available yet because required service configuration is disabled.',
  unexpected: 'Something went wrong. Please try again.'
};

export function createCorrelationId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `wm-${ts}-${rand}`;
}

export function stripSensitiveErrorDetails(rawMessage: string): string {
  return rawMessage
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[JWT_REDACTED]')
    .replace(/-----BEGIN[\s\S]*?END[^-]*-----/g, '[KEY_REDACTED]')
    .replace(/(?:[A-Za-z]:\\|\/Users\/|\/home\/)[^\s:]+/g, '[PATH_REDACTED]');
}

export function classifySafeError(
  error: unknown,
  category: OperationalErrorCategory,
  options?: { isFailClosed?: boolean; retryable?: boolean }
): SafeClassifiedError {
  const correlationId = createCorrelationId();
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : '';

  const looksLikeInternalTrace =
    /stack|sqlstate|pg_catalog|syntax error|at\s+\w+\s+\(/i.test(raw) ||
    raw.includes('\n');

  const userMessage = looksLikeInternalTrace || !raw.trim()
    ? DEFAULT_USER_MESSAGES[category]
    : stripSensitiveErrorDetails(raw).slice(0, 200);

  return {
    category,
    userMessage,
    correlationId,
    retryable: options?.retryable ?? category === 'network',
    isFailClosed: options?.isFailClosed ?? category === 'configuration'
  };
}
