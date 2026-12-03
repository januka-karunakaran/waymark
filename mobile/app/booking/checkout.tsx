import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertTriangle,
  Clock,
  Lock,
  ShieldCheck
} from 'lucide-react-native';
import {
  BookingEmptyState,
  BookingHeader,
  BookingScreenShell,
  BookingStatusNotice,
  FareDisplay
} from '../../src/features/booking/components';
import { createBookingService, BookingService } from '../../src/features/booking/services';
import { Booking } from '../../src/features/booking/types/bookingTypes';
import { FareQuote } from '../../src/features/booking/types/fareTypes';
import {
  CheckoutSession,
  createPaymentService,
  PaymentIntentRecord,
  PaymentProviderCapability,
  PaymentService,
  validateHostedCheckoutUrl
} from '../../src/features/payments/services';
import { AppButton } from '../../src/components/buttons';
import { AppCard } from '../../src/components/cards';
import { AppText } from '../../src/components/typography';
import { theme } from '../../src/theme';

export interface SecureCheckoutScreenProps {
  testBookingId?: string;
  testBookingService?: BookingService;
  testPaymentService?: PaymentService;
  testPaymentIntentId?: string;
  testReturnSignal?: boolean;
  testOpenUrl?: (url: string) => Promise<void>;
}

export default function SecureCheckoutScreen({
  testBookingId,
  testBookingService,
  testPaymentService,
  testPaymentIntentId,
  testReturnSignal = false,
  testOpenUrl
}: SecureCheckoutScreenProps = {}) {
  const router = useRouter();
  const params = useLocalSearchParams<{ bookingId?: string; paymentIntentId?: string; returned?: string }>();

  const bookingId = testBookingId ?? (typeof params.bookingId === 'string' ? params.bookingId.trim() : '');
  const returnedFlag = testReturnSignal || params.returned === 'true';

  const bookingServiceRef = useRef<BookingService>(testBookingService ?? createBookingService());
  const paymentServiceRef = useRef<PaymentService>(testPaymentService ?? createPaymentService());

  const [isLoading, setIsLoading] = useState(true);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [capability, setCapability] = useState<PaymentProviderCapability | null>(null);
  const [paymentIntent, setPaymentIntent] = useState<PaymentIntentRecord | null>(null);
  const [checkoutSession, setCheckoutSession] = useState<CheckoutSession | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [idempotencyKey] = useState(
    () => `idem-chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadCheckoutState = useCallback(async () => {
    if (!bookingId) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const [bookingRes, readinessRes] = await Promise.all([
        bookingServiceRef.current.getBooking(bookingId),
        paymentServiceRef.current.getReadiness()
      ]);

      if (!isMountedRef.current) return;

      if (!bookingRes.success) {
        setBooking(null);
        setErrorMessage(bookingRes.error.message);
      } else {
        setBooking(bookingRes.data);
      }

      if (readinessRes.success) {
        setCapability(readinessRes.data);
      } else {
        setCapability({
          providerCode: 'unconfigured',
          readiness: 'not_configured',
          supportedCurrencies: [],
          supportsHostedCheckout: false,
          supportsRefunds: false,
          reason: readinessRes.error.message
        });
      }

      const activeIntentId =
        testPaymentIntentId ??
        (typeof params.paymentIntentId === 'string' ? params.paymentIntentId : undefined);

      if (returnedFlag && activeIntentId) {
        const statusRes = await paymentServiceRef.current.getPaymentStatus(activeIntentId);
        if (!isMountedRef.current) return;
        if (statusRes.success) {
          setPaymentIntent(statusRes.data);
        } else {
          setErrorMessage(statusRes.error.message);
        }
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [bookingId, returnedFlag, testPaymentIntentId, params.paymentIntentId]);

  useEffect(() => {
    loadCheckoutState();
  }, [loadCheckoutState]);

  const handleBackToReview = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/booking/review');
    }
  };

  const handleInitiateCheckout = async () => {
    if (!booking || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await paymentServiceRef.current.createCheckoutSession({
        bookingId: booking.id,
        idempotencyKey
      });

      if (!isMountedRef.current) return;

      if (!res.success) {
        setErrorMessage(res.error.message);
        return;
      }

      const urlCheck = validateHostedCheckoutUrl(res.data.checkoutUrl, res.data.providerCode);
      if (!urlCheck.success) {
        setErrorMessage(urlCheck.error.message);
        return;
      }

      setCheckoutSession(res.data);
      if (testOpenUrl) {
        await testOpenUrl(urlCheck.data);
      } else {
        await Linking.openURL(urlCheck.data);
      }
    } catch {
      if (isMountedRef.current) {
        setErrorMessage('Unable to launch hosted checkout. Please verify your connection and retry.');
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  if (!bookingId) {
    return (
      <BookingScreenShell testID="checkout-missing-booking-screen">
        <BookingHeader
          title="Secure Checkout"
          subtitle="Review your booking and complete payment through a trusted provider."
          onBack={handleBackToReview}
          kicker="WAYMARK 2100"
          testID="checkout-header"
        />
        <BookingEmptyState
          icon={AlertTriangle}
          title="No Active Reservation"
          message="Checkout requires an authenticated, held booking reference. Please select and reserve a trip first."
          actionLabel="Back to Review"
          onAction={handleBackToReview}
          testID="checkout-missing-booking-state"
        />
      </BookingScreenShell>
    );
  }

  if (isLoading) {
    return (
      <BookingScreenShell testID="checkout-loading-screen">
        <BookingHeader
          title="Secure Checkout"
          subtitle="Review your booking and complete payment through a trusted provider."
          onBack={handleBackToReview}
          kicker="WAYMARK 2100"
          testID="checkout-header"
        />
        <View style={styles.centerBox} testID="checkout-loading-indicator">
          <ActivityIndicator size="large" color={theme.colors.trainTeal} />
          <AppText variant="caption" color="muted" style={styles.loadingText}>
            Verifying reservation hold and payment provider readiness...
          </AppText>
        </View>
      </BookingScreenShell>
    );
  }

  const isHoldExpired =
    !booking ||
    booking.status === 'expired' ||
    booking.status === 'cancelled' ||
    (Boolean(booking.expiresAt) && new Date(booking.expiresAt!).getTime() <= Date.now());

  const isProviderReady =
    capability?.readiness === 'ready' && capability.supportsHostedCheckout === true;

  const canPay = Boolean(booking) && booking?.status === 'held' && !isHoldExpired && isProviderReady;

  const authoritativeQuote: FareQuote | null = booking
    ? {
        id: booking.fareQuoteId,
        departureId: booking.departureId,
        amountMinorUnits: booking.confirmedAmountMinorUnits ?? 0,
        currency: booking.currency ?? 'LKR',
        passengerCount: booking.passengerCount,
        issuedAt: booking.createdAt,
        expiresAt: booking.expiresAt ?? booking.createdAt,
        issuingSource: 'operator_verified'
      }
    : null;

  return (
    <BookingScreenShell testID="checkout-screen">
      <BookingHeader
        title="Secure Checkout"
        subtitle="Review your booking and complete payment through a trusted provider."
        onBack={handleBackToReview}
        kicker="WAYMARK 2100"
        testID="checkout-header"
      />

      {!isProviderReady && (
        <BookingStatusNotice
          variant="warning"
          title="Secure payment is not available yet."
          message={
            capability?.reason ||
            'No approved payment provider or merchant account is configured. Live checkout is disabled.'
          }
          testID="checkout-provider-unavailable-notice"
        />
      )}

      {booking && isHoldExpired && (
        <BookingStatusNotice
          variant="error"
          title="Reservation Hold Expired or Inactive"
          message={`Booking status is '${booking.status}'. Held inventory is no longer guaranteed; please return to the catalog to create a new reservation.`}
          testID="checkout-hold-expired-notice"
        />
      )}

      {returnedFlag && (
        <BookingStatusNotice
          variant={
            paymentIntent?.status === 'failed' || paymentIntent?.status === 'reconciliation_required'
              ? 'warning'
              : 'info'
          }
          title={
            paymentIntent?.status === 'failed'
              ? 'Payment Failed'
              : paymentIntent?.status === 'reconciliation_required'
              ? 'Payment Requires Reconciliation'
              : paymentIntent?.status === 'succeeded'
              ? 'Payment Verified — Awaiting Operator Confirmation'
              : 'Payment Pending Verification'
          }
          message={
            paymentIntent
              ? `Current server payment status: ${paymentIntent.status}. Final booking confirmation and ticket issuance require verified operator confirmation.`
              : 'Verifying payment status with Waymark backend. Browser return alone does not confirm payment.'
          }
          testID="checkout-return-status-notice"
        />
      )}

      {errorMessage && (
        <BookingStatusNotice
          variant="error"
          title="Checkout Notice"
          message={errorMessage}
          testID="checkout-error-notice"
        />
      )}

      {booking && (
        <AppCard variant="elevated" style={styles.summaryCard} testID="checkout-booking-summary">
          <View style={styles.cardHeader}>
            <ShieldCheck size={20} color={theme.colors.trainTeal} />
            <AppText variant="h3" color="primary" style={styles.cardTitle}>
              Authoritative Booking Summary
            </AppText>
          </View>

          <View style={styles.detailRow}>
            <AppText variant="caption" color="muted">Booking Reference</AppText>
            <AppText variant="body" color="primary" testID="checkout-booking-id">
              {booking.id}
            </AppText>
          </View>

          <View style={styles.detailRow}>
            <AppText variant="caption" color="muted">Passengers</AppText>
            <AppText variant="body" color="primary" testID="checkout-passenger-count">
              {booking.passengerCount}
            </AppText>
          </View>

          <View style={styles.detailRow}>
            <AppText variant="caption" color="muted">Reservation Status</AppText>
            <AppText variant="body" color="primary" testID="checkout-booking-status">
              {booking.status}
            </AppText>
          </View>

          {booking.expiresAt && (
            <View style={styles.expiryRow}>
              <Clock size={14} color={theme.colors.beaconGold} />
              <AppText variant="caption" color="muted" style={styles.expiryText} testID="checkout-hold-expiry">
                Hold expires at {new Date(booking.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </AppText>
            </View>
          )}

          {authoritativeQuote && (
            <View style={styles.fareBox}>
              <FareDisplay
                quote={authoritativeQuote}
                testID="checkout-authoritative-fare"
              />
            </View>
          )}
        </AppCard>
      )}

      <AppCard variant="default" style={styles.securityCard} testID="checkout-security-info">
        <View style={styles.cardHeader}>
          <Lock size={18} color={theme.colors.trainTeal} />
          <AppText variant="body" color="primary" style={styles.cardTitle}>
            Hosted Payment Protection
          </AppText>
        </View>
        <AppText variant="caption" color="muted">
          Waymark never collects or stores raw card numbers, CVVs, or PINs. Payments are processed exclusively via an approved provider&apos;s hosted HTTPS checkout and verified server-side.
        </AppText>
      </AppCard>

      {checkoutSession && (
        <AppCard variant="default" style={styles.securityCard} testID="checkout-session-pending-card">
          <AppText variant="body" color="primary">
            Checkout session {checkoutSession.sessionId} ({checkoutSession.status})
          </AppText>
        </AppCard>
      )}

      <View style={styles.actions}>
        <AppButton
          title={
            isSubmitting
              ? 'Creating Secure Session...'
              : isProviderReady
              ? 'Proceed to Hosted Checkout'
              : 'Secure payment is not available yet.'
          }
          onPress={handleInitiateCheckout}
          disabled={!canPay || isSubmitting}
          loading={isSubmitting}
          accessibilityLabel="Proceed to secure hosted checkout"
          testID="checkout-pay-button"
        />

        <AppButton
          title="Refresh Status"
          variant="secondary"
          onPress={loadCheckoutState}
          accessibilityLabel="Refresh booking and payment status"
          testID="checkout-refresh-button"
        />

        <AppButton
          title="Back to Review"
          variant="ghost"
          onPress={handleBackToReview}
          accessibilityLabel="Return to fare review"
          testID="checkout-back-button"
        />
      </View>
    </BookingScreenShell>
  );
}

const styles = StyleSheet.create({
  centerBox: {
    paddingVertical: theme.spacing.xxl,
    alignItems: 'center'
  },
  loadingText: {
    marginTop: theme.spacing.sm
  },
  summaryCard: {
    marginTop: theme.spacing.md,
    padding: theme.spacing.lg
  },
  securityCard: {
    marginTop: theme.spacing.md,
    padding: theme.spacing.md
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.sm
  },
  cardTitle: {
    marginLeft: theme.spacing.xs
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.xs
  },
  expiryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: theme.spacing.xs
  },
  expiryText: {
    marginLeft: theme.spacing.xs
  },
  fareBox: {
    marginTop: theme.spacing.md,
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderSubtle
  },
  actions: {
    marginTop: theme.spacing.lg,
    gap: theme.spacing.sm
  }
});
