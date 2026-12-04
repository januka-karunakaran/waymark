import type {
  NotificationCategory,
  NotificationDeepLinkTarget,
  NotificationEventSource,
  NotificationPriority,
  NotificationRelatedEntityType,
} from '../types/notificationTypes';
import type { NotificationPreferencesUpdateInput } from '../types/notificationPreferenceTypes';

const VALID_CATEGORIES = new Set<NotificationCategory>([
  'booking_update',
  'reservation_expiry',
  'payment_status',
  'payment_reconciliation',
  'ticket_update',
  'travel_alert',
  'system_notice',
]);

const VALID_EVENT_SOURCES = new Set<NotificationEventSource>([
  'booking_service',
  'payment_service',
  'ticket_service',
  'operator_feed',
  'system_security',
]);

const VALID_PRIORITIES = new Set<NotificationPriority>(['low', 'normal', 'high', 'critical']);

const VALID_ENTITY_TYPES = new Set<NotificationRelatedEntityType>([
  'booking',
  'payment',
  'ticket',
  'journey',
  'departure',
  'none',
]);

const VALID_DEEP_LINK_TARGETS = new Set<NotificationDeepLinkTarget>([
  'booking_details',
  'payment_status',
  'ticket_details',
  'journey_details',
  'travel_alerts',
  'notifications_inbox',
  'notification_preferences',
  'none',
]);

const SENSITIVE_FIELD_PATTERNS = [
  'qrpayload',
  'qrsecret',
  'paymenttoken',
  'cardnumber',
  'cvv',
  'authtoken',
  'signingkey',
  'rawsecret',
  'apikey',
  'password',
];

const HH_MM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidNotificationCategory(value: unknown): value is NotificationCategory {
  return typeof value === 'string' && VALID_CATEGORIES.has(value as NotificationCategory);
}

export function isValidNotificationEventSource(value: unknown): value is NotificationEventSource {
  return typeof value === 'string' && VALID_EVENT_SOURCES.has(value as NotificationEventSource);
}

export function isValidNotificationPriority(value: unknown): value is NotificationPriority {
  return typeof value === 'string' && VALID_PRIORITIES.has(value as NotificationPriority);
}

export function isValidRelatedEntityType(value: unknown): value is NotificationRelatedEntityType {
  return typeof value === 'string' && VALID_ENTITY_TYPES.has(value as NotificationRelatedEntityType);
}

export function isValidDeepLinkTarget(value: unknown): value is NotificationDeepLinkTarget {
  return typeof value === 'string' && VALID_DEEP_LINK_TARGETS.has(value as NotificationDeepLinkTarget);
}

export function isValidNotificationTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

export function containsSensitiveNotificationField(payload: Record<string, unknown>): boolean {
  for (const key of Object.keys(payload)) {
    const normalized = key.toLowerCase().replace(/[_-]/g, '');
    if (SENSITIVE_FIELD_PATTERNS.some((pattern) => normalized.includes(pattern))) {
      return true;
    }
  }
  return false;
}

export function sanitizeNotificationPayload<T extends Record<string, unknown>>(payload: T): Partial<T> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    const normalized = key.toLowerCase().replace(/[_-]/g, '');
    if (!SENSITIVE_FIELD_PATTERNS.some((pattern) => normalized.includes(pattern))) {
      sanitized[key] = value;
    }
  }
  return sanitized as Partial<T>;
}

export function validateNotificationPreferencesInput(
  input: NotificationPreferencesUpdateInput,
): { valid: true } | { valid: false; reason: string } {
  if (input.quietHoursEnabled) {
    if (!input.quietHoursStart || !HH_MM_REGEX.test(input.quietHoursStart)) {
      return { valid: false, reason: 'quietHoursStart must be in HH:MM 24-hour format when quiet hours are enabled.' };
    }
    if (!input.quietHoursEnd || !HH_MM_REGEX.test(input.quietHoursEnd)) {
      return { valid: false, reason: 'quietHoursEnd must be in HH:MM 24-hour format when quiet hours are enabled.' };
    }
  } else {
    if (input.quietHoursStart !== undefined && input.quietHoursStart !== null && !HH_MM_REGEX.test(input.quietHoursStart)) {
      return { valid: false, reason: 'quietHoursStart must be in HH:MM 24-hour format or null.' };
    }
    if (input.quietHoursEnd !== undefined && input.quietHoursEnd !== null && !HH_MM_REGEX.test(input.quietHoursEnd)) {
      return { valid: false, reason: 'quietHoursEnd must be in HH:MM 24-hour format or null.' };
    }
  }

  return { valid: true };
}
