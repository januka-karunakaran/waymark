import {
  resolveSafeNotificationDeepLink,
  UnavailablePushDeviceRegistrationService,
  UnconfiguredPushDeliveryAdapter,
} from '../index';

describe('Feature 06.3 — Secure Push Delivery & Deep Link Safety', () => {
  it('fails closed when push delivery provider is unconfigured', async () => {
    const adapter = new UnconfiguredPushDeliveryAdapter();
    expect(adapter.isConfigured).toBe(false);

    const res = await adapter.sendPush('ExponentPushToken[test]', {
      notificationId: 'notif-1',
      title: 'Booking Update',
      body: 'Your booking status changed.',
      deepLinkTarget: 'booking_details',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('NOT_CONFIGURED');
    }
  });

  it('fails closed when device registration is unconfigured', async () => {
    const reg = new UnavailablePushDeviceRegistrationService();
    expect(reg.isConfigured).toBe(false);

    const res = await reg.registerDevice({
      installationId: 'inst-1',
      pushToken: 'ExponentPushToken[test]',
      platform: 'android',
    });
    expect(res.ok).toBe(false);
  });

  it('requires authentication before resolving private deep links and rejects arbitrary URLs', () => {
    expect(resolveSafeNotificationDeepLink('ticket_details', false)).toBe('/(auth)/login');
    expect(resolveSafeNotificationDeepLink('ticket_details', true)).toBe('/booking/tickets');
    expect(resolveSafeNotificationDeepLink('https://evil.example.com', true)).toBe('/notifications');
  });
});
