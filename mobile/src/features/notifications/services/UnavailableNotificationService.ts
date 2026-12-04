import type { NotificationService } from './NotificationService';
import type {
  NotificationListQuery,
  NotificationListResult,
  NotificationResult,
} from '../types/notificationTypes';
import type {
  NotificationPreferences,
  NotificationPreferencesUpdateInput,
} from '../types/notificationPreferenceTypes';

export class UnavailableNotificationService implements NotificationService {
  readonly isAvailable = false;

  constructor(
    private readonly reason = 'Notification service is not configured or unavailable.',
  ) {}

  async listNotifications(_query?: NotificationListQuery): Promise<NotificationResult<NotificationListResult>> {
    return {
      ok: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.reason,
      },
    };
  }

  async getUnreadCount(): Promise<NotificationResult<number>> {
    return {
      ok: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.reason,
      },
    };
  }

  async markAsRead(_notificationId: string): Promise<NotificationResult<{ id: string; readAt: string }>> {
    return {
      ok: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.reason,
      },
    };
  }

  async markAllAsRead(): Promise<NotificationResult<{ updatedCount: number }>> {
    return {
      ok: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.reason,
      },
    };
  }

  async getPreferences(): Promise<NotificationResult<NotificationPreferences>> {
    return {
      ok: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.reason,
      },
    };
  }

  async updatePreferences(
    _input: NotificationPreferencesUpdateInput,
  ): Promise<NotificationResult<NotificationPreferences>> {
    return {
      ok: false,
      error: {
        code: 'NOT_CONFIGURED',
        message: this.reason,
      },
    };
  }
}

export function createNotificationService(configuredService?: NotificationService | null): NotificationService {
  if (configuredService && configuredService.isAvailable) {
    return configuredService;
  }
  return new UnavailableNotificationService();
}
