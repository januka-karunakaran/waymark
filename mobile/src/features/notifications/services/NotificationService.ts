import type {
  NotificationListQuery,
  NotificationListResult,
  NotificationResult,
} from '../types/notificationTypes';
import type {
  NotificationPreferences,
  NotificationPreferencesUpdateInput,
} from '../types/notificationPreferenceTypes';

export interface NotificationService {
  readonly isAvailable: boolean;
  listNotifications(query?: NotificationListQuery): Promise<NotificationResult<NotificationListResult>>;
  getUnreadCount(): Promise<NotificationResult<number>>;
  markAsRead(notificationId: string): Promise<NotificationResult<{ id: string; readAt: string }>>;
  markAllAsRead(): Promise<NotificationResult<{ updatedCount: number }>>;
  getPreferences(): Promise<NotificationResult<NotificationPreferences>>;
  updatePreferences(
    input: NotificationPreferencesUpdateInput,
  ): Promise<NotificationResult<NotificationPreferences>>;
}
