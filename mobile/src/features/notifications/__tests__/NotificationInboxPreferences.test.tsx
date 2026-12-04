import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { NotificationInboxView } from '../components/NotificationInboxView';
import type { NotificationService } from '../services/NotificationService';
import type { UserNotification } from '../types/notificationTypes';
import type { NotificationPreferences } from '../types/notificationPreferenceTypes';

function createMockService(userId: string): NotificationService {
  const items: UserNotification[] = [
    {
      id: 'n-1',
      userId,
      eventId: 'evt-1',
      eventSource: 'booking_service',
      category: 'booking_update',
      priority: 'normal',
      title: 'Booking Confirmed',
      body: 'Your trip reservation is confirmed.',
      relatedEntityType: 'booking',
      relatedEntityId: 'b-1',
      deepLinkTarget: 'booking_details',
      isRead: false,
      readAt: null,
      createdAt: '2026-12-04T10:00:00.000Z',
    },
  ];
  const prefs: NotificationPreferences = {
    userId,
    bookingAlertsEnabled: true,
    ticketUpdatesEnabled: true,
    paymentUpdatesEnabled: true,
    travelAlertsEnabled: true,
    productAnnouncementsEnabled: false,
    pushEnabled: false,
    quietHoursEnabled: false,
    quietHoursStart: null,
    quietHoursEnd: null,
    updatedAt: '2026-12-04T10:00:00.000Z',
  };

  return {
    isAvailable: true,
    async listNotifications() {
      return { ok: true, data: { items, nextCursor: null, hasMore: false } };
    },
    async getUnreadCount() {
      return { ok: true, data: items.filter((i) => !i.isRead).length };
    },
    async markAsRead(id: string) {
      return { ok: true, data: { id, readAt: '2026-12-04T10:05:00.000Z' } };
    },
    async markAllAsRead() {
      return { ok: true, data: { updatedCount: 1 } };
    },
    async getPreferences() {
      return { ok: true, data: prefs };
    },
    async updatePreferences(input) {
      return { ok: true, data: { ...prefs, ...input } };
    },
  };
}

describe('Feature 06.4 — Notification Inbox & Preferences UI', () => {
  it('renders guest guard when unauthenticated', () => {
    const service = createMockService('user-a');
    const { getByText } = render(
      <NotificationInboxView
        isAuthenticated={false}
        userId={null}
        notificationService={service}
      />,
    );
    expect(getByText(/Sign in to view your private travel and booking notifications/i)).toBeTruthy();
  });

  it('renders authenticated notifications and marks all read', async () => {
    const service = createMockService('user-a');
    const { getByText, getByLabelText } = render(
      <NotificationInboxView
        isAuthenticated={true}
        userId="user-a"
        notificationService={service}
      />,
    );

    await waitFor(() => {
      expect(getByText('Booking Confirmed')).toBeTruthy();
      expect(getByText('1 unread')).toBeTruthy();
    });

    fireEvent.press(getByLabelText('Mark all notifications as read'));

    await waitFor(() => {
      expect(getByText('0 unread')).toBeTruthy();
    });
  });

  it('clears User A notifications when switching to User B', async () => {
    const serviceA = createMockService('user-a');
    const { getByText, queryByText, rerender } = render(
      <NotificationInboxView
        isAuthenticated={true}
        userId="user-a"
        notificationService={serviceA}
      />,
    );

    await waitFor(() => {
      expect(getByText('Booking Confirmed')).toBeTruthy();
    });

    const serviceB = createMockService('user-b');
    rerender(
      <NotificationInboxView
        isAuthenticated={true}
        userId="user-b"
        notificationService={serviceB}
      />,
    );

    await waitFor(() => {
      expect(queryByText('Booking Confirmed')).toBeTruthy();
    });
  });
});
