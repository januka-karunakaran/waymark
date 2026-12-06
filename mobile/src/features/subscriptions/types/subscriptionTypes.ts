export type SubscriptionTier = 'free' | 'premium';

export type SubscriptionLifecycleState =
  | 'INACTIVE'
  | 'ACTIVE'
  | 'TRIALING'
  | 'GRACE_PERIOD'
  | 'BILLING_RETRY'
  | 'CANCELED'
  | 'EXPIRED'
  | 'REVOKED';

export type SubscriptionProvider =
  | 'apple_app_store'
  | 'google_play'
  | 'revenuecat'
  | 'unconfigured';

export type PremiumBenefitKey =
  | 'advanced_journey_preferences'
  | 'saved_route_organization'
  | 'premium_journey_reminders'
  | 'personalized_trip_planning';

export interface SubscriptionPlan {
  id: string;
  code: string;
  name: string;
  tier: SubscriptionTier;
  billingInterval: 'monthly';
  /** Provisional business planning price only; never used as a verified store charge. */
  planningPriceLkr: number | null;
  appleProductId: string | null;
  googleProductId: string | null;
  benefits: PremiumBenefitKey[];
  isStoreConfigured: boolean;
}

export interface MembershipEntitlement {
  userId: string;
  tier: SubscriptionTier;
  lifecycleState: SubscriptionLifecycleState;
  validUntil: string | null;
  sourceSubscriptionId: string | null;
  billingDomain: 'digital_membership';
  updatedAt: string;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  planCode: string;
  provider: SubscriptionProvider;
  providerTransactionId: string;
  lifecycleState: SubscriptionLifecycleState;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
  expiresAt: string | null;
  autoRenewEnabled: boolean;
  updatedAt: string;
}

export type SubscriptionErrorCode =
  | 'UNAVAILABLE'
  | 'NOT_CONFIGURED'
  | 'UNAUTHORIZED'
  | 'VALIDATION_ERROR'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

export interface SubscriptionServiceError {
  code: SubscriptionErrorCode;
  message: string;
}

export type SubscriptionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: SubscriptionServiceError };
