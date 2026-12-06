/**
 * Waymark Mobile — Feature 07: Mobile Reliability, Offline Support & Release Readiness
 * Task 07.3: Safe Non-Sensitive Diagnostic Event Contracts & Redaction
 */

import {
  createCorrelationId,
  OperationalErrorCategory,
  stripSensitiveErrorDetails
} from './ErrorClassifier';

const SENSITIVE_DIAGNOSTIC_KEYS = new Set([
  'password',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'servicerolekey',
  'service_role_key',
  'privatekey',
  'private_key',
  'signingsecret',
  'signing_secret',
  'qrcredential',
  'secureverificationreference',
  'pushtoken',
  'expopushtoken',
  'cardnumber',
  'cvv',
  'cvc',
  'pan',
  'pin',
  'email',
  'phone',
  'passportnumber',
  'healthinfo',
  'preciselocation'
]);

export interface SafeDiagnosticEvent {
  correlationId: string;
  category: OperationalErrorCategory;
  eventName: string;
  timestampIso: string;
  metadata: Record<string, unknown>;
}

export function redactDiagnosticMetadata(input: unknown): unknown {
  if (typeof input === 'string') {
    return stripSensitiveErrorDetails(input);
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactDiagnosticMetadata(item));
  }
  if (typeof input === 'object' && input !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_DIAGNOSTIC_KEYS.has(key.toLowerCase())) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactDiagnosticMetadata(val);
      }
    }
    return out;
  }
  return input;
}

export function buildSafeDiagnosticEvent(options: {
  category: OperationalErrorCategory;
  eventName: string;
  correlationId?: string;
  metadata?: Record<string, unknown>;
}): SafeDiagnosticEvent {
  return {
    correlationId: options.correlationId ?? createCorrelationId(),
    category: options.category,
    eventName: options.eventName.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 64),
    timestampIso: new Date().toISOString(),
    metadata: (redactDiagnosticMetadata(options.metadata ?? {}) as Record<string, unknown>) ?? {}
  };
}

export interface DiagnosticsSink {
  isConfigured(): boolean;
  record(event: SafeDiagnosticEvent): Promise<{ accepted: boolean; reason?: string }>;
}

/**
 * Fail-closed default: third-party monitoring/analytics remain disabled until
 * authorized credentials and privacy review are completed.
 */
export class UnconfiguredDiagnosticsSink implements DiagnosticsSink {
  isConfigured(): boolean {
    return false;
  }

  async record(_event: SafeDiagnosticEvent): Promise<{ accepted: boolean; reason?: string }> {
    return {
      accepted: false,
      reason: 'Remote diagnostics sink is not configured.'
    };
  }
}
