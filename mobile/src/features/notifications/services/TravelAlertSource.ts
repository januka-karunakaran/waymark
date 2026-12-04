import type { NotificationResult } from '../types/notificationTypes';

export interface TravelAlertRecord {
  id: string;
  alertId: string;
  sourceAuthority: string;
  routeId: string | null;
  departureId: string | null;
  status: 'active' | 'resolved' | 'cancelled';
  severity: 'info' | 'advisory' | 'disruption' | 'critical';
  headline: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  sourceUpdatedAt: string;
}

export interface TravelAlertSource {
  readonly isConfigured: boolean;
  listActiveAlerts(): Promise<NotificationResult<TravelAlertRecord[]>>;
}

export class UnavailableTravelAlertSource implements TravelAlertSource {
  readonly isConfigured = false;

  async listActiveAlerts(): Promise<NotificationResult<TravelAlertRecord[]>> {
    return {
      ok: true,
      data: [],
    };
  }
}
