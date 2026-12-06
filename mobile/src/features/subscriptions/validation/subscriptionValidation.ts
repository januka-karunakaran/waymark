import type {
  MembershipEntitlement,
  PremiumBenefitKey,
  SubscriptionLifecycleState,
  SubscriptionPlan,
} from '../types/subscriptionTypes';

const VALID_STATES = new Set<SubscriptionLifecycleState>([
  'INACTIVE',
  'ACTIVE',
  'TRIALING',
  'GRACE_PERIOD',
  'BILLING_RETRY',
  'CANCELED',
  'EXPIRED',
  'REVOKED',
]);

const ENTITLED_STATES = new Set<SubscriptionLifecycleState>([
  'ACTIVE',
  'TRIALING',
  'GRACE_PERIOD',
  'BILLING_RETRY',
  'CANCELED',
]);

export function isValidSubscriptionState(value: unknown): value is SubscriptionLifecycleState {
  return typeof value === 'string' && VALID_STATES.has(value as SubscriptionLifecycleState);
}

/**
 * Evaluates whether a server-verified entitlement is currently active.
 * Canceled subscriptions retain access until `validUntil` expires.
 * Expired, revoked, or inactive subscriptions never grant Premium access.
 */
export function isEntitlementCurrentlyActive(
  entitlement: MembershipEntitlement | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!entitlement || entitlement.tier !== 'premium') {
    return false;
  }
  if (!ENTITLED_STATES.has(entitlement.lifecycleState)) {
    return false;
  }
  if (!entitlement.validUntil) {
    return false;
  }
  const expiresMs = Date.parse(entitlement.validUntil);
  if (!Number.isFinite(expiresMs)) {
    return false;
  }
  return expiresMs > nowMs;
}

export function hasPremiumBenefit(
  entitlement: MembershipEntitlement | null | undefined,
  _benefit: PremiumBenefitKey,
  nowMs: number = Date.now(),
): boolean {
  return isEntitlementCurrentlyActive(entitlement, nowMs);
}

export function isPlanPurchasable(plan: SubscriptionPlan): boolean {
  return plan.isStoreConfigured && Boolean(plan.appleProductId || plan.googleProductId);
}
