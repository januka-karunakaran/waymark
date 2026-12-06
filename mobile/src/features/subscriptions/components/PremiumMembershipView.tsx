import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { SubscriptionService } from '../services/SubscriptionService';
import {
  PurchaseInFlightGuard,
  type StoreBillingAdapter,
  type StoreProduct,
} from '../services/StoreBillingAdapter';
import type { MembershipEntitlement } from '../types/subscriptionTypes';
import { isEntitlementCurrentlyActive } from '../validation/subscriptionValidation';

export interface PremiumMembershipViewProps {
  isAuthenticated: boolean;
  userId: string | null;
  subscriptionService: SubscriptionService;
  storeBillingAdapter: StoreBillingAdapter;
}

export function PremiumMembershipView({
  isAuthenticated,
  userId,
  subscriptionService,
  storeBillingAdapter,
}: PremiumMembershipViewProps) {
  const [entitlement, setEntitlement] = useState<MembershipEntitlement | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const guardRef = useRef(new PurchaseInFlightGuard());
  const activeUserRef = useRef<string | null>(userId);

  useEffect(() => {
    activeUserRef.current = userId;
    setEntitlement(null);
    setStatusMessage(null);
    setErrorMessage(null);
  }, [userId, isAuthenticated]);

  const loadMembership = useCallback(async () => {
    if (!isAuthenticated || !userId) {
      return;
    }
    const targetUser = userId;
    setLoading(true);
    setErrorMessage(null);

    const [entRes, prodRes] = await Promise.all([
      subscriptionService.getEntitlement(targetUser),
      storeBillingAdapter.loadProducts(['waymark_premium_monthly']),
    ]);

    if (activeUserRef.current !== targetUser) {
      return;
    }

    if (entRes.ok && entRes.data.userId === targetUser) {
      setEntitlement(entRes.data);
    }

    if (prodRes.ok) {
      setProducts(prodRes.data);
    } else {
      setProducts([]);
    }

    setLoading(false);
  }, [isAuthenticated, storeBillingAdapter, subscriptionService, userId]);

  useEffect(() => {
    void loadMembership();
  }, [loadMembership]);

  const handleSubscribe = async (productId: string) => {
    if (!isAuthenticated || !userId) return;
    setErrorMessage(null);
    setStatusMessage(null);

    const res = await guardRef.current.run(() =>
      storeBillingAdapter.purchaseMonthlySubscription(userId, productId),
    );

    if (!res.ok) {
      setErrorMessage(res.error.message);
      return;
    }

    if (res.data.status === 'pending_verification') {
      setStatusMessage('Purchase submitted. Waiting for server-side verification.');
      await loadMembership();
    } else if (res.data.status === 'canceled') {
      setStatusMessage('Purchase was canceled.');
    } else {
      setErrorMessage(res.data.message ?? 'Purchase could not be completed.');
    }
  };

  const handleRestore = async () => {
    if (!isAuthenticated || !userId) return;
    setErrorMessage(null);
    setStatusMessage(null);

    const res = await guardRef.current.run(() => storeBillingAdapter.restorePurchases(userId));
    if (!res.ok) {
      setErrorMessage(res.error.message);
      return;
    }

    setStatusMessage(
      res.data.restoredCount > 0
        ? 'Eligible purchases found. Syncing verified entitlement...'
        : 'No eligible purchases found to restore.',
    );
    await loadMembership();
  };

  if (!isAuthenticated || !userId) {
    return (
      <View style={styles.centered}>
        <Text style={styles.heading} accessibilityRole="header">
          Waymark Premium
        </Text>
        <Text style={styles.bodyText}>
          Sign in to view membership plans and manage your subscription.
        </Text>
      </View>
    );
  }

  const isPremium = isEntitlementCurrentlyActive(entitlement);
  const monthlyProduct = products[0] ?? null;
  const canPurchase = storeBillingAdapter.isNativeBillingAvailable && monthlyProduct !== null;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading} accessibilityRole="header">
        Waymark Premium
      </Text>

      <View style={styles.statusCard}>
        <Text style={styles.sectionTitle}>Current Membership</Text>
        <Text style={styles.statusBadge} accessibilityLabel={`Current tier: ${isPremium ? 'Premium' : 'Free'}`}>
          {isPremium ? 'Waymark Premium (Active)' : 'Waymark Free'}
        </Text>
        {entitlement?.validUntil ? (
          <Text style={styles.metaText}>Valid until: {entitlement.validUntil}</Text>
        ) : null}
      </View>

      <View style={styles.comparisonCard}>
        <Text style={styles.sectionTitle}>Free vs Premium</Text>
        <Text style={styles.bodyText}>
          • Free: Discovery, route search, basic planning, safety alerts, and eligible ticket booking.
        </Text>
        <Text style={styles.bodyText}>
          • Premium: Advanced journey preferences, saved-route organization, and personalized trip planning.
        </Text>
      </View>

      {loading ? <ActivityIndicator accessibilityLabel="Loading membership details" /> : null}

      {monthlyProduct ? (
        <View style={styles.planCard}>
          <Text style={styles.sectionTitle}>{monthlyProduct.title}</Text>
          <Text style={styles.priceText}>{monthlyProduct.localizedPrice} / month</Text>
          <Text style={styles.metaText}>
            Auto-renews monthly until canceled in your App Store or Google Play account settings.
          </Text>
          <Pressable
            onPress={() => handleSubscribe(monthlyProduct.productId)}
            disabled={!canPurchase}
            accessibilityRole="button"
            accessibilityLabel="Subscribe to Waymark Premium Monthly"
            style={[styles.primaryButton, !canPurchase && styles.disabledButton]}
          >
            <Text style={styles.primaryButtonText}>Subscribe Monthly</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.planCard}>
          <Text style={styles.sectionTitle}>Store Billing Unavailable</Text>
          <Text style={styles.metaText}>
            Store products are not configured in this environment. Live purchasing is disabled.
          </Text>
        </View>
      )}

      <Pressable
        onPress={handleRestore}
        accessibilityRole="button"
        accessibilityLabel="Restore Purchases"
        style={styles.secondaryButton}
      >
        <Text style={styles.secondaryButtonText}>Restore Purchases</Text>
      </Pressable>

      {statusMessage ? <Text style={styles.statusMessage}>{statusMessage}</Text> : null}
      {errorMessage ? <Text style={styles.errorMessage}>{errorMessage}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, backgroundColor: '#FFFFFF' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  heading: { fontSize: 22, fontWeight: '700', color: '#0F172A' },
  sectionTitle: { fontSize: 16, fontWeight: '600', color: '#0F172A', marginBottom: 4 },
  statusCard: { padding: 14, borderRadius: 12, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  comparisonCard: { padding: 14, borderRadius: 12, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', gap: 6 },
  planCard: { padding: 14, borderRadius: 12, backgroundColor: '#F0F9FF', borderWidth: 1, borderColor: '#BAE6FD', gap: 8 },
  statusBadge: { fontSize: 15, fontWeight: '700', color: '#0284C7' },
  priceText: { fontSize: 20, fontWeight: '700', color: '#0F172A' },
  bodyText: { fontSize: 14, color: '#334155' },
  metaText: { fontSize: 12, color: '#64748B' },
  primaryButton: { marginTop: 8, paddingVertical: 12, borderRadius: 10, backgroundColor: '#0F172A', alignItems: 'center' },
  disabledButton: { opacity: 0.5 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  secondaryButton: { paddingVertical: 12, borderRadius: 10, backgroundColor: '#E2E8F0', alignItems: 'center' },
  secondaryButtonText: { color: '#0F172A', fontSize: 14, fontWeight: '600' },
  statusMessage: { fontSize: 13, color: '#0284C7' },
  errorMessage: { fontSize: 13, color: '#DC2626' },
});
