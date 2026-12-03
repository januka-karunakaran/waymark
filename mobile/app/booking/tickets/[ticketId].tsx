import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ticket as TicketIcon } from 'lucide-react-native';
import {
  BookingEmptyState,
  BookingHeader,
  BookingScreenShell,
  BookingStatusNotice
} from '../../../src/features/booking/components';
import { Ticket } from '../../../src/features/booking/types/ticketTypes';
import {
  createTicketService,
  TicketService
} from '../../../src/features/tickets/services';
import { AppCard } from '../../../src/components/cards';
import { AppText } from '../../../src/components/typography';
import { theme } from '../../../src/theme';

export interface TicketDetailScreenProps {
  testTicketId?: string;
  testAuthenticatedUserId?: string | null;
  testTicketService?: TicketService;
}

export default function TicketDetailScreen({
  testTicketId,
  testAuthenticatedUserId = 'guest',
  testTicketService
}: TicketDetailScreenProps = {}) {
  const params = useLocalSearchParams<{ ticketId?: string }>();
  const ticketId =
    testTicketId ?? (typeof params.ticketId === 'string' ? params.ticketId.trim() : '');

  const isAuthenticated =
    typeof testAuthenticatedUserId === 'string' &&
    testAuthenticatedUserId.trim().length > 0 &&
    testAuthenticatedUserId !== 'guest';

  const serviceRef = useRef<TicketService>(
    testTicketService ?? createTicketService()
  );
  const epochRef = useRef(0);

  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadTicket = useCallback(async () => {
    if (!isAuthenticated || !ticketId) {
      setTicket(null);
      setIsLoading(false);
      return;
    }

    const epoch = ++epochRef.current;
    setIsLoading(true);
    setErrorMessage(null);

    const res = await serviceRef.current.getTicketById(ticketId);
    if (epoch !== epochRef.current) return;

    if (!res.success) {
      setTicket(null);
      setErrorMessage(res.error.message);
    } else {
      setTicket(res.data);
    }
    setIsLoading(false);
  }, [isAuthenticated, ticketId]);

  useEffect(() => {
    epochRef.current += 1;
    setTicket(null);
    loadTicket();
  }, [testAuthenticatedUserId, ticketId, loadTicket]);

  if (!isAuthenticated) {
    return (
      <BookingScreenShell testID="ticket-detail-guest-guard">
        <BookingHeader title="Ticket Details" subtitle="Sign in required" />
        <BookingEmptyState
          icon={TicketIcon}
          title="Authentication required"
          message="Sign in to view authorized ticket details."
        />
      </BookingScreenShell>
    );
  }

  if (!ticketId) {
    return (
      <BookingScreenShell testID="ticket-detail-missing-id">
        <BookingHeader title="Ticket Details" />
        <BookingEmptyState
          icon={TicketIcon}
          title="Ticket reference missing"
          message="Select an issued ticket from My Tickets."
        />
      </BookingScreenShell>
    );
  }

  const canDisplayBoardingQr =
    Boolean(ticket) &&
    ticket?.status === 'valid' &&
    Boolean(ticket.secureVerificationReference?.trim());

  return (
    <BookingScreenShell testID="ticket-detail-screen">
      <BookingHeader title="Ticket Details" subtitle={`Ticket: ${ticketId}`} />

      {isLoading && (
        <View style={styles.center} testID="ticket-detail-loading">
          <ActivityIndicator size="large" color={theme.colors.trainTeal} />
        </View>
      )}

      {errorMessage && (
        <BookingStatusNotice
          variant="warning"
          title="Ticket Unavailable"
          message={errorMessage}
          testID="ticket-detail-error"
        />
      )}

      {ticket && (
        <AppCard style={styles.card} testID="ticket-detail-card">
          <AppText variant="h3" accessibilityRole="header">
            {ticket.passenger.fullName}
          </AppText>
          <AppText variant="body" testID="ticket-detail-status">
            Status: {ticket.status}
          </AppText>
          <AppText variant="caption" color={theme.colors.textSecondary}>
            Issuing Authority: {ticket.issuingAuthority}
          </AppText>
          <AppText variant="caption" color={theme.colors.textSecondary}>
            Departure: {ticket.departureId} • Issued: {ticket.issuedAt}
          </AppText>

          {canDisplayBoardingQr ? (
            <View style={styles.qrBox} testID="ticket-qr-credential-container">
              <AppText variant="body" accessibilityLabel="Verified boarding credential">
                Verified Boarding Credential
              </AppText>
              <AppText variant="caption" color={theme.colors.textSecondary}>
                Ref: {ticket.secureVerificationReference}
              </AppText>
            </View>
          ) : (
            <BookingStatusNotice
              variant="warning"
              title={
                ticket.status === 'used'
                  ? 'Ticket Already Used'
                  : 'Boarding QR Disabled'
              }
              message={
                ticket.status === 'used'
                  ? 'This single-use ticket has already been consumed and is no longer valid for boarding.'
                  : `Boarding credential is hidden because ticket status is '${ticket.status}'.`
              }
              testID="ticket-qr-disabled-notice"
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
  },
  qrBox: {
    padding: theme.spacing.md,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    backgroundColor: theme.colors.surfaceElevated,
    gap: theme.spacing.xs
  }
});
