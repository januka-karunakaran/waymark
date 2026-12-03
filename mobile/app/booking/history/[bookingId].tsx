import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ticket } from 'lucide-react-native';
import {
  BookingEmptyState,
  BookingHeader,
  BookingScreenShell,
  BookingStatusNotice,
  FareDisplay
} from '../../../src/features/booking/components';
import {
  BookingHistoryEntry,
  BookingHistoryService,
  createBookingHistoryService
} from '../../../src/features/tickets/services';
import { AppButton } from '../../../src/components/buttons';
import { AppCard } from '../../../src/components/cards';
import { AppText } from '../../../src/components/typography';
import { theme } from '../../../src/theme';

export interface BookingDetailScreenProps {
  testBookingId?: string;
  testAuthenticatedUserId?: string | null;
  testHistoryService?: BookingHistoryService;
}

export default function BookingDetailScreen({
  testBookingId,
  testAuthenticatedUserId = 'guest',
  testHistoryService
}: BookingDetailScreenProps = {}) {
  const router = useRouter();
  const params = useLocalSearchParams<{ bookingId?: string }>();
  const bookingId =
    testBookingId ?? (typeof params.bookingId === 'string' ? params.bookingId.trim() : '');

  const isAuthenticated =
    typeof testAuthenticatedUserId === 'string' &&
    testAuthenticatedUserId.trim().length > 0 &&
    testAuthenticatedUserId !== 'guest';

  const serviceRef = useRef<BookingHistoryService>(
    testHistoryService ?? createBookingHistoryService()
  );
  const epochRef = useRef(0);

  const [entry, setEntry] = useState<BookingHistoryEntry | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadDetails = useCallback(async () => {
    if (!isAuthenticated || !bookingId) {
      setEntry(null);
      setIsLoading(false);
      return;
    }

    const epoch = ++epochRef.current;
    setIsLoading(true);
    setErrorMessage(null);

    const res = await serviceRef.current.getBookingDetails(bookingId);
    if (epoch !== epochRef.current) return;

    if (!res.success) {
      setEntry(null);
      setErrorMessage(res.error.message);
    } else {
      setEntry(res.data);
    }
    setIsLoading(false);
  }, [isAuthenticated, bookingId]);

  useEffect(() => {
    epochRef.current += 1;
    setEntry(null);
    loadDetails();
  }, [testAuthenticatedUserId, bookingId, loadDetails]);

  if (!isAuthenticated) {
    return (
      <BookingScreenShell testID="booking-detail-guest-guard">
        <BookingHeader title="Booking Details" subtitle="Sign in required" />
        <BookingEmptyState
          icon={Ticket}
          title="Authentication required"
          message="Sign in to view booking details."
        />
      </BookingScreenShell>
    );
  }

  if (!bookingId) {
    return (
      <BookingScreenShell testID="booking-detail-missing-id">
        <BookingHeader title="Booking Details" />
        <BookingEmptyState
          icon={Ticket}
          title="Booking reference missing"
          message="Select a booking from My Bookings to inspect its status."
        />
      </BookingScreenShell>
    );
  }

  return (
    <BookingScreenShell testID="booking-detail-screen">
      <BookingHeader title="Booking Details" subtitle={`Reference: ${bookingId}`} />

      {isLoading && (
        <View style={styles.center} testID="booking-detail-loading">
          <ActivityIndicator size="large" color={theme.colors.trainTeal} />
        </View>
      )}

      {errorMessage && (
        <BookingStatusNotice
          variant="warning"
          title="Booking Unavailable"
          message={errorMessage}
          testID="booking-detail-error"
        />
      )}

      {entry && (
        <AppCard style={styles.card} testID="booking-detail-card">
          <AppText variant="h3" accessibilityRole="header">
            {entry.originName} → {entry.destinationName}
          </AppText>
          <AppText variant="caption" color={theme.colors.textSecondary}>
            {entry.serviceIdentifier} • {entry.departureTime}
          </AppText>
          <AppText variant="body" testID="booking-detail-status">
            Booking Status: {entry.bookingStatus}
          </AppText>
          {entry.bookingStatus === 'held' && (
            <BookingStatusNotice
              variant="info"
              title="Reservation Hold Only"
              message="This is an unconfirmed temporary hold, not a confirmed booking or boarding ticket."
              testID="booking-detail-hold-notice"
            />
          )}
          {entry.paymentStatus === 'succeeded' && !entry.operatorConfirmed && (
            <BookingStatusNotice
              variant="info"
              title="Paid — Awaiting Operator Confirmation"
              message="Your payment succeeded, but operator reservation confirmation is still pending."
              testID="booking-detail-operator-pending"
            />
          )}
          {entry.paymentStatus === 'reconciliation_required' && (
            <BookingStatusNotice
              variant="warning"
              title="Payment Requires Reconciliation"
              message="Payment evidence requires manual reconciliation before confirmation."
              testID="booking-detail-reconciliation-notice"
            />
          )}
          <AppText variant="body">Passengers: {entry.passengerCount}</AppText>
          <FareDisplay
            quote={{
              id: `fare-${entry.bookingId}`,
              departureId: entry.departureId,
              amountMinorUnits: entry.confirmedAmountMinorUnits,
              currency: entry.currency,
              passengerCount: entry.passengerCount,
              issuedAt: entry.createdAt,
              expiresAt: entry.holdExpiresAt ?? entry.createdAt,
              issuingSource: 'operator_verified'
            }}
          />
          <AppText variant="body">
            Payment Status: {entry.paymentStatus ?? 'not_initiated'}
          </AppText>
          <AppText variant="body">
            Tickets Issued: {entry.ticketCount}
          </AppText>
          {entry.ticketCount > 0 && (
            <AppButton
              title="View My Tickets"
              onPress={() => router.push('/booking/tickets' as never)}
              testID="booking-detail-view-tickets-btn"
            />
          )}
        </AppCard>
      )}
    </BookingScreenShell>
  );
}

const styles = StyleSheet.create({
  center: {
    paddingVertical: theme.spacing.xl,
    alignItems: 'center'
  },
  card: {
    gap: theme.spacing.sm
  }
});
