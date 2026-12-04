import {
  containsSensitiveNotificationField,
  createNotificationService,
  isValidDeepLinkTarget,
  isValidNotificationCategory,
  isValidNotificationEventSource,
  isValidNotificationTimestamp,
  sanitizeNotificationPayload,
  UnavailableNotificationService,
  validateNotificationPreferencesInput,
} from '../index';

describe('Feature 06.1 — Notification Foundation', () => {
  describe('domain validation', () => {
    it('accepts valid notification categories and rejects invalid ones', () => {
      expect(isValidNotificationCategory('booking_update')).toBe(true);
      expect(isValidNotificationCategory('payment_reconciliation')).toBe(true);
      expect(isValidNotificationCategory('travel_alert')).toBe(true);
      expect(isValidNotificationCategory('forged_admin_alert')).toBe(false);
      expect(isValidNotificationCategory(null)).toBe(false);
    });

    it('accepts valid event sources and rejects client-forged sources', () => {
      expect(isValidNotificationEventSource('booking_service')).toBe(true);
      expect(isValidNotificationEventSource('payment_service')).toBe(true);
      expect(isValidNotificationEventSource('client_device')).toBe(false);
    });

    it('validates ISO timestamps and rejects invalid timestamps', () => {
      expect(isValidNotificationTimestamp('2026-12-04T15:00:00.000Z')).toBe(true);
      expect(isValidNotificationTimestamp('not-a-timestamp')).toBe(false);
      expect(isValidNotificationTimestamp('')).toBe(false);
    });

    it('validates allowlisted deep link targets and rejects arbitrary URLs', () => {
      expect(isValidDeepLinkTarget('booking_details')).toBe(true);
      expect(isValidDeepLinkTarget('ticket_details')).toBe(true);
      expect(isValidDeepLinkTarget('https://evil.example.com/phish')).toBe(false);
    });

    it('detects and strips sensitive fields from notification payloads', () => {
      const unsafe = {
        title: 'Ticket Issued',
        qrPayload: 'secret-qr-data',
        paymentToken: 'tok_live_123',
        cardNumber: '4242',
      };
      expect(containsSensitiveNotificationField(unsafe)).toBe(true);

      const sanitized = sanitizeNotificationPayload(unsafe);
      expect(sanitized).toEqual({ title: 'Ticket Issued' });
      expect(containsSensitiveNotificationField(sanitized as Record<string, unknown>)).toBe(false);
    });

    it('validates notification preferences quiet hours', () => {
      expect(
        validateNotificationPreferencesInput({
          quietHoursEnabled: true,
          quietHoursStart: '22:00',
          quietHoursEnd: '07:00',
        }),
      ).toEqual({ valid: true });

      const invalid = validateNotificationPreferencesInput({
        quietHoursEnabled: true,
        quietHoursStart: '25:99',
        quietHoursEnd: '07:00',
      });
      expect(invalid.valid).toBe(false);
    });
  });

  describe('UnavailableNotificationService', () => {
    it('fails closed and never fabricates unread notifications', async () => {
      const service = createNotificationService(null);
      expect(service).toBeInstanceOf(UnavailableNotificationService);
      expect(service.isAvailable).toBe(false);

      const listRes = await service.listNotifications();
      expect(listRes.ok).toBe(false);
      if (!listRes.ok) {
        expect(listRes.error.code).toBe('NOT_CONFIGURED');
      }

      const countRes = await service.getUnreadCount();
      expect(countRes.ok).toBe(false);

      const readRes = await service.markAsRead('notif-1');
      expect(readRes.ok).toBe(false);

      const prefsRes = await service.getPreferences();
      expect(prefsRes.ok).toBe(false);
    });
  });
});
