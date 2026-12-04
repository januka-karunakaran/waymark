export type NotificationCategory =
  | 'booking_update'
  | 'reservation_expiry'
  | 'payment_status'
  | 'payment_reconciliation'
  | 'ticket_update'
  | 'travel_alert'
  | 'system_notice';

export type NotificationEventSource =
  | 'booking_service'
  | 'payment_service'
  | 'ticket_service'
  | 'operator_feed'
  | 'system_security';

export type NotificationPriority = 'low' | 'normal' | 'high' | 'critical';

export type NotificationDeliveryStatus =
  | 'pending'
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'failed'
  | 'suppressed';

export type NotificationRelatedEntityType =
  | 'booking'
  | 'payment'
  | 'ticket'
  | 'journey'
  | 'departure'
  | 'none';

export type NotificationDeepLinkTarget =
  | 'booking_details'
  | 'payment_status'
  | 'ticket_details'
  | 'journey_details'
  | 'travel_alerts'
  | 'notifications_inbox'
  | 'notification_preferences'
  | 'none';

export interface UserNotification {
  id: string;
  userId: string;
  eventId: string;
  eventSource: NotificationEventSource;
  category: NotificationCategory;
  priority: NotificationPriority;
  title: string;
  body: string;
  relatedEntityType: NotificationRelatedEntityType;
  relatedEntityId: string | null;
  deepLinkTarget: NotificationDeepLinkTarget;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListQuery {
  category?: NotificationCategory;
  unreadOnly?: boolean;
  limit?: number;
  cursor?: string | null;
}

export interface NotificationListResult {
  items: UserNotification[];
  nextCursor: string | null;
  hasMore: boolean;
}

export type NotificationServiceErrorCode =
  | 'UNAVAILABLE'
  | 'NOT_CONFIGURED'
  | 'UNAUTHORIZED'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

export interface NotificationServiceError {
  code: NotificationServiceErrorCode;
  message: string;
}

export type NotificationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: NotificationServiceError };
