import { UnavailableTravelAlertSource } from '../index';

describe('Feature 06.2 — Notification Event Pipeline & Travel Alerts', () => {
  it('returns an accurate empty state when no operator travel-alert feed is configured', async () => {
    const source = new UnavailableTravelAlertSource();
    expect(source.isConfigured).toBe(false);

    const result = await source.listActiveAlerts();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual([]);
    }
  });
});
