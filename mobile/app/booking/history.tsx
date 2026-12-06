import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  View
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ticket } from 'lucide-react-native';
import {
  BookingEmptyState,
  BookingHeader,
  BookingScreenShell,
  BookingStatusNotice
} from '../../src/features/booking/components';
import {
  BookingHistoryEntry,
  BookingHistoryService,
  createBookingHistoryService
} from '../../src/features/tickets/services';
import { AppButton } from '../../src/components/buttons';
import { AppCard } from '../../src/components/cards';
import { AppText } from '../../src/components/typography';
import { useSafeAuth } from '../../src/features/auth';
import { theme } from '../../src/theme';

export interface MyBookingsScreenProps {
  testAuthenticatedUserId?: string | null;
  testHistoryService?: BookingHistoryService;
}

function getBookingBadgeLabel(entry: BookingHistoryEntry): string {
  if (entry.bookingStatus === 'held') return 'Held Reservation';
  if (entry.bookingStatus === 'awaiting_payment') return 'Awaiting Payment';
  if (entry.bookingStatus === 'confirmed') {
    return entry.operatorConfirmed
      ? 'Operator Confirmed'
      : 'Confirmed — Pending Ticket';
  }
  if (entry.bookingStatus === 'ticket_issued') return 'Ticket Issued';
  if (entry.bookingStatus === 'expired') return 'Expired';
  if (entry.bookingStatus === 'cancelled') return 'Cancelled';
  return entry.bookingStatus;
}

export default function MyBookingsScreen({
  testAuthenticatedUserId,
  testHistoryService
}: MyBookingsScreenProps = {}) {
  const router = useRouter();
  const { isAuthenticated: authIsAuthenticated, user } = useSafeAuth();
  const resolvedUserId =
    testAuthenticatedUserId !== undefined
      ? testAuthenticatedUserId
      : authIsAuthenticated && user?.id
        ? user.id
        : 'guest';
  const serviceRef = useRef<BookingHistoryService>(
    testHistoryService ?? createBookingHistoryService()
  );
  const requestEpochRef = useRef(0);
  const isFetchingMoreRef = useRef(false);

  const isAuthenticated =
    typeof resolvedUserId === 'string' &&
    resolvedUserId.trim().length > 0 &&
    resolvedUserId !== 'guest';

  const [items, setItems] = useState<BookingHistoryEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadFirstPage = useCallback(
    async (refresh = false) => {
      if (!isAuthenticated) {
        serviceRef.current.clearSessionCache();
        setItems([]);
        setNextCursor(null);
        setHasMore(false);
        setErrorMessage(null);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      const epoch = ++requestEpochRef.current;
      if (refresh) setIsRefreshing(true);
      else setIsLoading(true);
      setErrorMessage(null);

      const res = await serviceRef.current.listMyBookings({ limit: 20 });
      if (epoch !== requestEpochRef.current) return;

      if (!res.success) {
        setItems([]);
        setErrorMessage(res.error.message);
      } else {
        setItems(res.data.items);
        setNextCursor(res.data.nextCursor);
        setHasMore(res.data.hasMore);
      }
      setIsLoading(false);
      setIsRefreshing(false);
    },
    [isAuthenticated]
  );

  useEffect(() => {
    requestEpochRef.current += 1;
    setItems([]);
    setNextCursor(null);
    setHasMore(false);
    serviceRef.current.clearSessionCache();
    loadFirstPage(false);
  }, [resolvedUserId, loadFirstPage]);

  const handleLoadMore = useCallback(async () => {
    if (!isAuthenticated || !hasMore || !nextCursor || isFetchingMoreRef.current) {
      return;
    }
    isFetchingMoreRef.current = true;
    const epoch = requestEpochRef.current;
    setIsLoadingMore(true);

    const res = await serviceRef.current.listMyBookings({
      cursor: nextCursor,
      limit: 20
    });

    if (epoch === requestEpochRef.current && res.success) {
      setItems((prev) => {
        const seen = new Set(prev.map((i) => i.bookingId));
        const merged = [...prev];
        for (const row of res.data.items) {
          if (!seen.has(row.bookingId)) merged.push(row);
        }
        return merged;
      });
      setNextCursor(res.data.nextCursor);
      setHasMore(res.data.hasMore);
    }
    isFetchingMoreRef.current = false;
    setIsLoadingMore(false);
  }, [isAuthenticated, hasMore, nextCursor]);

  if (!isAuthenticated) {
    return (
      <BookingScreenShell testID="my-bookings-guest-screen">
        <BookingHeader title="My Bookings" subtitle="Sign in required" />
        <BookingEmptyState
          icon={Ticket}
          title="Sign in to view your bookings"
          message="Your reservations, payment status, and digital tickets are private to your authenticated Waymark account."
          testID="my-bookings-guest-guard"
        />
      </BookingScreenShell>
    );
  }

  return (
    <BookingScreenShell scrollable={false} testID="my-bookings-screen">
      <BookingHeader
        title="My Bookings"
        subtitle="Reservations, payments & ticket status"
      />

      {errorMessage && (
        <View style={styles.section}>
          <BookingStatusNotice
            variant="warning"
            title="Booking History Unavailable"
            message={errorMessage}
            testID="my-bookings-error-notice"
          />
          <AppButton
            title="Retry"
            onPress={() => loadFirstPage(false)}
            variant="secondary"
            testID="my-bookings-retry-button"
          />
        </View>
      )}

      {isLoading ? (
        <View style={styles.center} testID="my-bookings-loading">
          <ActivityIndicator size="large" color={theme.colors.trainTeal} />
          <AppText variant="body" color={theme.colors.textSecondary}>
            Loading your bookings...
          </AppText>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.bookingId}
          testID="my-bookings-list"
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadFirstPage(true)}
            />
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            !errorMessage ? (
              <BookingEmptyState
                icon={Ticket}
                title="No bookings found"
                message="Your confirmed trips, active holds, and past journeys will appear here."
                testID="my-bookings-empty-state"
              />
            ) : null
          }
          ListFooterComponent={
            isLoadingMore ? (
              <View style={styles.footerLoader} testID="my-bookings-loading-more">
                <ActivityIndicator size="small" color={theme.colors.trainTeal} />
              </View>
            ) : null
          }
          renderItem={({ item }) => (
            <AppCard
              style={styles.card}
              testID={`booking-history-card-${item.bookingId}`}
            >
              <AppText variant="h3" accessibilityRole="header">
                {item.originName} → {item.destinationName}
              </AppText>
              <AppText variant="caption" color={theme.colors.textSecondary}>
                {item.serviceIdentifier} • {item.departureTime}
              </AppText>
              <AppText variant="body" testID={`booking-status-${item.bookingId}`}>
                Status: {getBookingBadgeLabel(item)}
              </AppText>
              {item.paymentStatus && (
                <AppText variant="caption" color={theme.colors.textSecondary}>
                  Payment: {item.paymentStatus}
                  {item.reconciliationOutcome
                    ? ` (${item.reconciliationOutcome})`
                    : ''}
                </AppText>
              )}
              <AppButton
                title="View Details"
                variant="secondary"
                accessibilityLabel={`View details for booking ${item.bookingId}`}
                onPress={() =>
                  router.push(`/booking/history/${item.bookingId}` as never)
                }
                testID={`booking-details-btn-${item.bookingId}`}
              />
            </AppCard>
          )}
        />
      )}
    </BookingScreenShell>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.md
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.xl,
    gap: theme.spacing.sm
  },
  card: {
    marginBottom: theme.spacing.md,
    gap: theme.spacing.xs
  },
  footerLoader: {
    paddingVertical: theme.spacing.md,
    alignItems: 'center'
  }
});
