import type {
  MembershipEntitlement,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionResult,
} from '../types/subscriptionTypes';

export interface SubscriptionService {
  readonly isAvailable: boolean;
  getEntitlement(userId: string): Promise<SubscriptionResult<MembershipEntitlement>>;
  listSubscriptions(userId: string): Promise<SubscriptionResult<SubscriptionRecord[]>>;
  listPlans(): Promise<SubscriptionResult<SubscriptionPlan[]>>;
}

export class UnavailableSubscriptionService implements SubscriptionService {
  readonly isAvailable = false;

  constructor(
    private readonly reason = 'Subscription service is not configured or unavailable.',
  ) {}

  async getEntitlement(_userId: string): Promise<SubscriptionResult<MembershipEntitlement>> {
    return {
      ok: false,
      error: { code: 'NOT_CONFIGURED', message: this.reason },
    };
  }

  async listSubscriptions(_userId: string): Promise<SubscriptionResult<SubscriptionRecord[]>> {
    return {
      ok: false,
      error: { code: 'NOT_CONFIGURED', message: this.reason },
    };
  }

  async listPlans(): Promise<SubscriptionResult<SubscriptionPlan[]>> {
    return {
      ok: false,
      error: { code: 'NOT_CONFIGURED', message: this.reason },
    };
  }
}

export function createSubscriptionService(configured?: SubscriptionService | null): SubscriptionService {
  if (configured && configured.isAvailable) {
    return configured;
  }
  return new UnavailableSubscriptionService();
}
