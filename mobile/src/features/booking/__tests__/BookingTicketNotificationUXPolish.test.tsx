import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { NotificationInboxView } from '../../notifications/components/NotificationInboxView';
import { createNotificationService } from '../../notifications';
import NotificationsScreen from '../../../../app/notifications/index';
import type { NotificationService } from '../../notifications/services/NotificationService';
import { theme } from '../../../theme';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true)
  })
}));

jest.mock('../../auth', () => ({
  useSafeAuth: () => ({
    isAuthenticated: false,
    user: null
  })
}));

function makeMockNotificationService(overrides?: Partial<NotificationService>): NotificationService {
  const defaultPrefs = {
    userId: 'user-1',
    bookingAlertsEnabled: true,
    ticketUpdatesEnabled: true,
    paymentUpdatesEnabled: true,
    travelAlertsEnabled: true,
    productAnnouncementsEnabled: false,
    pushEnabled: false,
    quietHoursEnabled: false,
    quietHoursStart: null,
    quietHoursEnd: null,
    updatedAt: '2026-12-06T00:00:00Z'
  };

  return {
    isAvailable: true,
    listNotifications: jest.fn(async () => ({
      ok: true as const,
      data: { items: [], nextCursor: null, hasMore: false }
    })),
    getUnreadCount: jest.fn(async () => ({ ok: true as const, data: 0 })),
    markAsRead: jest.fn(async (notificationId: string) => ({
      ok: true as const,
      data: { id: notificationId, readAt: '2026-12-06T00:00:00Z' }
    })),
    markAllAsRead: jest.fn(async () => ({ ok: true as const, data: { updatedCount: 0 } })),
    getPreferences: jest.fn(async () => ({
      ok: true as const,
      data: defaultPrefs
    })),
    updatePreferences: jest.fn(async () => ({
      ok: true as const,
      data: { ...defaultPrefs, bookingAlertsEnabled: false }
    })),
    ...overrides
  };
}

describe('Feature 09.3 — Booking, Ticket & Notification UX Polish', () => {
  it('wires NotificationsScreen to auth state and renders honest guest guard when signed out', () => {
    render(<NotificationsScreen />);
    expect(
      screen.getByText(/Sign in to view your private travel and booking notifications/i)
    ).toBeTruthy();
  });

  it('uses Night Transit dark theme, accessible >= 44dp filter chips, and clear filtered empty state in NotificationInboxView', async () => {
    const service = makeMockNotificationService();
    render(
      <NotificationInboxView
        isAuthenticated={true}
        userId="user-1"
        notificationService={service}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('No notifications yet.')).toBeTruthy();
    });

    const unreadChip = screen.getByLabelText('Filter notifications: Unread');
    const chipStyle = StyleSheet.flatten(unreadChip.props.style);
    expect(chipStyle.minHeight).toBeGreaterThanOrEqual(44);
    expect(chipStyle.backgroundColor).toBe(theme.colors.deckInk);

    fireEvent.press(unreadChip);

    await waitFor(() => {
      expect(screen.getByText('No notifications in Unread.')).toBeTruthy();
    });
  });

  it('announces notification fetch errors with alert role and live region', async () => {
    const service = createNotificationService(null);

    render(
      <NotificationInboxView
        isAuthenticated={true}
        userId="user-1"
        notificationService={service}
      />
    );

    const err = await screen.findByText(/Notification service is not configured or unavailable/i);
    expect(err.props.accessibilityRole).toBe('alert');
    expect(err.props.accessibilityLiveRegion).toBe('polite');
    expect(screen.getByLabelText('Retry loading notifications')).toBeTruthy();
  });
});
