import type { NotificationDeepLinkTarget, NotificationResult } from '../types/notificationTypes';
import { isValidDeepLinkTarget } from '../validation/notificationValidation';

export type PushPermissionState = 'undetermined' | 'granted' | 'denied' | 'unavailable';

export interface PushDeviceRegistrationInput {
  installationId: string;
  pushToken: string;
  platform: 'ios' | 'android';
}

export interface PushDeliveryPayload {
  notificationId: string;
  title: string;
  body: string;
  deepLinkTarget: NotificationDeepLinkTarget;
}

export interface PushDeliveryReceipt {
  providerMessageId: string;
  status: 'queued' | 'sent';
}

export interface PushDeviceRegistrationService {
  readonly isConfigured: boolean;
  registerDevice(input: PushDeviceRegistrationInput): Promise<NotificationResult<{ registrationId: string }>>;
  revokeDevice(installationId: string): Promise<NotificationResult<{ revokedCount: number }>>;
}

export class UnavailablePushDeviceRegistrationService implements PushDeviceRegistrationService {
  readonly isConfigured = false;

  async registerDevice(
    _input: PushDeviceRegistrationInput,
  ): Promise<NotificationResult<{ registrationId: string }>> {
    return {
      ok: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Push device registration is not configured.',
      },
    };
  }

  async revokeDevice(_installationId: string): Promise<NotificationResult<{ revokedCount: number }>> {
    return {
      ok: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Push device revocation is not configured.',
      },
    };
  }
}

export interface PushDeliveryAdapter {
  readonly isConfigured: boolean;
  sendPush(pushToken: string, payload: PushDeliveryPayload): Promise<NotificationResult<PushDeliveryReceipt>>;
}

export class UnconfiguredPushDeliveryAdapter implements PushDeliveryAdapter {
  readonly isConfigured = false;

  async sendPush(
    _pushToken: string,
    _payload: PushDeliveryPayload,
  ): Promise<NotificationResult<PushDeliveryReceipt>> {
    return {
      ok: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: 'Push delivery provider is not configured.',
      },
    };
  }
}

const ROUTE_MAP: Record<NotificationDeepLinkTarget, string> = {
  booking_details: '/booking/history',
  payment_status: '/booking/history',
  ticket_details: '/booking/tickets',
  journey_details: '/(tabs)/journey',
  travel_alerts: '/notifications',
  notifications_inbox: '/notifications',
  notification_preferences: '/notifications',
  none: '/notifications',
};

export function resolveSafeNotificationDeepLink(
  target: unknown,
  isAuthenticated: boolean,
): string {
  if (!isAuthenticated) {
    return '/(auth)/login';
  }
  if (!isValidDeepLinkTarget(target)) {
    return '/notifications';
  }
  return ROUTE_MAP[target];
}
