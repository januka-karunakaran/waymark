import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  View
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ticket as TicketIcon } from 'lucide-react-native';
import {
  BookingEmptyState,
  BookingHeader,
  BookingScreenShell,
  BookingStatusNotice
} from '../../src/features/booking/components';
import { Ticket } from '../../src/features/booking/types/ticketTypes';
import {
  createTicketService,
  TicketService
} from '../../src/features/tickets/services';
import { AppButton } from '../../src/components/buttons';
import { AppCard } from '../../src/components/cards';
import { AppText } from '../../src/components/typography';
import { useSafeAuth } from '../../src/features/auth';
import { theme } from '../../src/theme';

export interface MyTicketsScreenProps {
  testAuthenticatedUserId?: string | null;
  testTicketService?: TicketService;
}

export default function MyTicketsScreen({
  testAuthenticatedUserId,
  testTicketService
}: MyTicketsScreenProps = {}) {
  const router = useRouter();
  const { isAuthenticated: authIsAuthenticated, user } = useSafeAuth();
  const resolvedUserId =
    testAuthenticatedUserId !== undefined
      ? testAuthenticatedUserId
      : authIsAuthenticated && user?.id
        ? user.id
        : 'guest';
  const serviceRef = useRef<TicketService>(
    testTicketService ?? createTicketService()
  );
  const epochRef = useRef(0);

  const isAuthenticated =
    typeof resolvedUserId === 'string' &&
    resolvedUserId.trim().length > 0 &&
    resolvedUserId !== 'guest';

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null);

  const loadTickets = useCallback(
    async (refresh = false) => {
      if (!isAuthenticated) {
        setTickets([]);
        setUnavailableReason(null);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      const epoch = ++epochRef.current;
      if (refresh) setIsRefreshing(true);
      else setIsLoading(true);
      setUnavailableReason(null);

      const readiness = await serviceRef.current.getReadiness();
      if (epoch !== epochRef.current) return;

      if (!readiness.success || readiness.data.readiness !== 'ready') {
        setTickets([]);
        setUnavailableReason(
          readiness.success
            ? readiness.data.reason ??
                'Digital ticket issuance is not configured yet.'
            : readiness.error.message
        );
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      const res = await serviceRef.current.getTicketHistory(undefined, 20);
      if (epoch !== epochRef.current) return;

      if (!res.success) {
        setTickets([]);
        setUnavailableReason(res.error.message);
      } else {
        setTickets(res.data.items);
      }
      setIsLoading(false);
      setIsRefreshing(false);
    },
    [isAuthenticated]
  );

  useEffect(() => {
    epochRef.current += 1;
    setTickets([]);
    loadTickets(false);
  }, [resolvedUserId, loadTickets]);

  if (!isAuthenticated) {
    return (
      <BookingScreenShell testID="my-tickets-guest-screen">
        <BookingHeader title="My Tickets" subtitle="Sign in required" />
        <BookingEmptyState
          icon={TicketIcon}
          title="Sign in to view your tickets"
          message="Authorized digital boarding passes are available only to the authenticated ticket owner."
          testID="my-tickets-guest-guard"
        />
      </BookingScreenShell>
    );
  }

  return (
    <BookingScreenShell scrollable={false} testID="my-tickets-screen">
      <BookingHeader
        title="My Tickets"
        subtitle="Authorized digital boarding passes"
      />

      {unavailableReason && (
        <View style={styles.section}>
          <BookingStatusNotice
            variant="info"
            title="Digital Tickets Unavailable"
            message={unavailableReason}
            testID="my-tickets-unavailable-notice"
          />
        </View>
      )}

      {isLoading ? (
        <View style={styles.center} testID="my-tickets-loading">
          <ActivityIndicator size="large" color={theme.colors.trainTeal} />
        </View>
      ) : (
        <FlatList
          data={tickets}
          keyExtractor={(item) => item.id}
          testID="my-tickets-list"
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadTickets(true)}
            />
          }
          ListEmptyComponent={
            !unavailableReason ? (
              <BookingEmptyState
                icon={TicketIcon}
                title="No issued tickets"
                message="Tickets appear here only after operator confirmation and verified payment."
                testID="my-tickets-empty-state"
              />
            ) : null
          }
          renderItem={({ item }) => (
            <AppCard style={styles.card} testID={`ticket-card-${item.id}`}>
              <AppText variant="h3" accessibilityRole="header">
                Ticket {item.id}
              </AppText>
              <AppText variant="body">
                Passenger: {item.passenger.fullName}
              </AppText>
              <AppText variant="caption" color={theme.colors.textSecondary}>
                Issuer: {item.issuingAuthority} • Status: {item.status}
              </AppText>
              <AppButton
                title="Open Ticket"
                variant="secondary"
                accessibilityLabel={`Open ticket ${item.id}`}
                onPress={() =>
                  router.push(`/booking/tickets/${item.id}` as never)
                }
                testID={`ticket-open-btn-${item.id}`}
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
    marginBottom: theme.spacing.md
  },
  center: {
    paddingVertical: theme.spacing.xl,
    alignItems: 'center'
  },
  card: {
    marginBottom: theme.spacing.md,
    gap: theme.spacing.xs
  }
});
