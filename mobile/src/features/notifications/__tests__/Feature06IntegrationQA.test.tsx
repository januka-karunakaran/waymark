import {
  createNotificationService,
  resolveSafeNotificationDeepLink,
  sanitizeNotificationPayload,
  UnavailablePushDeviceRegistrationService,
  UnavailableTravelAlertSource,
  UnconfiguredPushDeliveryAdapter,
} from '../index';

describe('Feature 06.5 — Final Integration & Security QA', () => {
  it('keeps all unconfigured notification, push, and travel-alert providers fail-closed', async () => {
    const notifService = createNotificationService(null);
    const pushAdapter = new UnconfiguredPushDeliveryAdapter();
    const deviceReg = new UnavailablePushDeviceRegistrationService();
    const travelAlerts = new UnavailableTravelAlertSource();

    expect(notifService.isAvailable).toBe(false);
    expect(pushAdapter.isConfigured).toBe(false);
    expect(deviceReg.isConfigured).toBe(false);
    expect(travelAlerts.isConfigured).toBe(false);

    const alertsRes = await travelAlerts.listActiveAlerts();
    expect(alertsRes.ok).toBe(true);
    if (alertsRes.ok) {
      expect(alertsRes.data).toEqual([]);
    }
  });

  it('enforces auth-gated deep links and strips sensitive credentials from payloads', () => {
    expect(resolveSafeNotificationDeepLink('booking_details', false)).toBe('/(auth)/login');
    expect(resolveSafeNotificationDeepLink('booking_details', true)).toBe('/booking/history');

    const cleaned = sanitizeNotificationPayload({
      title: 'Payment Update',
      qrSecret: 'should-be-removed',
      authToken: 'should-be-removed',
    });
    expect(cleaned).toEqual({ title: 'Payment Update' });
  });
});
