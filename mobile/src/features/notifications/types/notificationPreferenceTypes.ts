export interface NotificationPreferences {
  userId: string;
  bookingAlertsEnabled: boolean;
  ticketUpdatesEnabled: boolean;
  paymentUpdatesEnabled: boolean;
  travelAlertsEnabled: boolean;
  productAnnouncementsEnabled: boolean;
  pushEnabled: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  updatedAt: string;
}

export interface NotificationPreferencesUpdateInput {
  bookingAlertsEnabled?: boolean;
  ticketUpdatesEnabled?: boolean;
  paymentUpdatesEnabled?: boolean;
  travelAlertsEnabled?: boolean;
  productAnnouncementsEnabled?: boolean;
  pushEnabled?: boolean;
  quietHoursEnabled?: boolean;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
}

export const DEFAULT_NOTIFICATION_PREFERENCES_INPUT: Required<NotificationPreferencesUpdateInput> = {
  bookingAlertsEnabled: true,
  ticketUpdatesEnabled: true,
  paymentUpdatesEnabled: true,
  travelAlertsEnabled: true,
  productAnnouncementsEnabled: false,
  pushEnabled: false,
  quietHoursEnabled: false,
  quietHoursStart: null,
  quietHoursEnd: null,
};
