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
import { theme } from '../../../theme';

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
      <View style={styles.centered} accessibilityRole="summary">
        <Text
          style={styles.heading}
          accessibilityRole="header"
          allowFontScaling={true}
          maxFontSizeMultiplier={2}
        >
          Waymark Premium
        </Text>
        <Text
          style={styles.bodyText}
          allowFontScaling={true}
          maxFontSizeMultiplier={2}
        >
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
      <Text
        style={styles.heading}
        accessibilityRole="header"
        allowFontScaling={true}
        maxFontSizeMultiplier={2}
      >
        Waymark Premium
      </Text>

      <View style={styles.statusCard}>
        <Text
          style={styles.sectionTitle}
          accessibilityRole="header"
          allowFontScaling={true}
          maxFontSizeMultiplier={2}
        >
          Current Membership
        </Text>
        <Text
          style={styles.statusBadge}
          accessibilityLabel={`Current tier: ${isPremium ? 'Premium' : 'Free'}`}
          allowFontScaling={true}
          maxFontSizeMultiplier={2}
        >
          {isPremium ? 'Waymark Premium (Active)' : 'Waymark Free'}
        </Text>
        {entitlement?.validUntil ? (
          <Text style={styles.metaText} allowFontScaling={true} maxFontSizeMultiplier={2}>
            Valid until: {entitlement.validUntil}
          </Text>
        ) : null}
      </View>

      <View style={styles.comparisonCard}>
        <Text
          style={styles.sectionTitle}
          accessibilityRole="header"
          allowFontScaling={true}
          maxFontSizeMultiplier={2}
        >
          Free vs Premium
        </Text>
        <Text style={styles.bodyText} allowFontScaling={true} maxFontSizeMultiplier={2}>
          • Free: Discovery, route search, basic planning, safety alerts, and eligible ticket booking.
        </Text>
        <Text style={styles.bodyText} allowFontScaling={true} maxFontSizeMultiplier={2}>
          • Premium: Advanced journey preferences, saved-route organization, and personalized trip planning.
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator
          color={theme.colors.beaconGold}
          accessibilityLabel="Loading membership details"
        />
      ) : null}

      {monthlyProduct ? (
        <View style={styles.planCard}>
          <Text
            style={styles.sectionTitle}
            accessibilityRole="header"
            allowFontScaling={true}
            maxFontSizeMultiplier={2}
          >
            {monthlyProduct.title}
          </Text>
          <Text style={styles.priceText} allowFontScaling={true} maxFontSizeMultiplier={2}>
            {monthlyProduct.localizedPrice} / month
          </Text>
          <Text style={styles.metaText} allowFontScaling={true} maxFontSizeMultiplier={2}>
            Auto-renews monthly until canceled in your App Store or Google Play account settings.
          </Text>
          <Pressable
            onPress={() => handleSubscribe(monthlyProduct.productId)}
            disabled={!canPurchase}
            accessibilityRole="button"
            accessibilityLabel="Subscribe to Waymark Premium Monthly"
            accessibilityState={{ disabled: !canPurchase }}
            style={[styles.primaryButton, !canPurchase && styles.disabledButton]}
          >
            <Text style={styles.primaryButtonText} allowFontScaling={true} maxFontSizeMultiplier={2}>
              Subscribe Monthly
            </Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.planCard}>
          <Text
            style={styles.sectionTitle}
            accessibilityRole="header"
            allowFontScaling={true}
            maxFontSizeMultiplier={2}
          >
            Store Billing Unavailable
          </Text>
          <Text style={styles.metaText} allowFontScaling={true} maxFontSizeMultiplier={2}>
            Store products are not configured in this environment. Live purchasing is disabled.
          </Text>
        </View>
      )}

      <Pressable
        onPress={handleRestore}
        accessibilityRole="button"
        accessibilityLabel="Restore Purchases"
        accessibilityHint={
          storeBillingAdapter.isNativeBillingAvailable
            ? 'Checks App Store or Google Play for existing subscriptions'
            : 'Store billing is currently unavailable in this environment'
        }
        style={styles.secondaryButton}
      >
        <Text style={styles.secondaryButtonText} allowFontScaling={true} maxFontSizeMultiplier={2}>
          Restore Purchases
        </Text>
      </Pressable>

      {statusMessage ? (
        <Text
          style={styles.statusMessage}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          allowFontScaling={true}
          maxFontSizeMultiplier={2}
        >
          {statusMessage}
        </Text>
      ) : null}
      {errorMessage ? (
        <Text
          style={styles.errorMessage}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          allowFontScaling={true}
          maxFontSizeMultiplier={2}
        >
          {errorMessage}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 16, gap: 14, backgroundColor: theme.colors.abyssVoid },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: theme.colors.abyssVoid },
  heading: { fontSize: 22, fontWeight: '700', color: theme.colors.textPrimary, marginBottom: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '600', color: theme.colors.textPrimary, marginBottom: 4 },
  statusCard: { padding: 14, borderRadius: 12, backgroundColor: theme.colors.panelInk, borderWidth: 1, borderColor: theme.colors.hudGhostBorder },
  comparisonCard: { padding: 14, borderRadius: 12, backgroundColor: theme.colors.panelInk, borderWidth: 1, borderColor: theme.colors.hudGhostBorder, gap: 6 },
  planCard: { padding: 14, borderRadius: 12, backgroundColor: theme.colors.deckInk, borderWidth: 1, borderColor: theme.colors.luminousEdge, gap: 8 },
  statusBadge: { fontSize: 15, fontWeight: '700', color: theme.colors.beaconGold },
  priceText: { fontSize: 20, fontWeight: '700', color: theme.colors.textPrimary },
  bodyText: { fontSize: 14, color: theme.colors.textSecondary, lineHeight: 20 },
  metaText: { fontSize: 12, color: theme.colors.textMuted, lineHeight: 18 },
  primaryButton: { marginTop: 8, minHeight: 48, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, backgroundColor: theme.colors.beaconGold, alignItems: 'center', justifyContent: 'center' },
  disabledButton: { opacity: 0.5 },
  primaryButtonText: { color: theme.colors.abyssVoid, fontSize: 15, fontWeight: '700' },
  secondaryButton: { minHeight: 48, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, backgroundColor: theme.colors.panelInk, borderWidth: 1, borderColor: theme.colors.hudGhostBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: theme.colors.textPrimary, fontSize: 14, fontWeight: '600' },
  statusMessage: { fontSize: 13, color: theme.colors.trainTeal },
  errorMessage: { fontSize: 13, color: theme.colors.statusCritical },
});
