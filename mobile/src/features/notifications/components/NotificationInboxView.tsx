import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import type { NotificationService } from '../services/NotificationService';
import type {
  NotificationCategory,
  UserNotification,
} from '../types/notificationTypes';
import type { NotificationPreferences } from '../types/notificationPreferenceTypes';
import { resolveSafeNotificationDeepLink } from '../services/PushDeliveryAdapter';
import { theme } from '../../../theme';

export interface NotificationInboxViewProps {
  isAuthenticated: boolean;
  userId: string | null;
  notificationService: NotificationService;
  onNavigate?: (route: string) => void;
}

type FilterKey = 'all' | 'unread' | NotificationCategory;

const FILTER_OPTIONS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'booking_update', label: 'Bookings' },
  { key: 'payment_status', label: 'Payments' },
  { key: 'ticket_update', label: 'Tickets' },
  { key: 'travel_alert', label: 'Travel Alerts' },
];

export function NotificationInboxView({
  isAuthenticated,
  userId,
  notificationService,
  onNavigate,
}: NotificationInboxViewProps) {
  const [items, setItems] = useState<UserNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [showPreferences, setShowPreferences] = useState<boolean>(false);

  const activeUserRef = useRef<string | null>(userId);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    activeUserRef.current = userId;
    // Clear cached notifications immediately on logout or account switch
    setItems([]);
    setUnreadCount(0);
    setPreferences(null);
    setError(null);
  }, [userId, isAuthenticated]);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (!isAuthenticated || !userId) {
        return;
      }

      const seq = ++requestSeqRef.current;
      const targetUser = userId;

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      const query =
        filter === 'unread'
          ? { unreadOnly: true, limit: 25 }
          : filter === 'all'
            ? { limit: 25 }
            : { category: filter, limit: 25 };

      const [listRes, countRes, prefsRes] = await Promise.all([
        notificationService.listNotifications(query),
        notificationService.getUnreadCount(),
        notificationService.getPreferences(),
      ]);

      // Guard against stale responses or account switch mid-flight
      if (seq !== requestSeqRef.current || activeUserRef.current !== targetUser) {
        return;
      }

      if (listRes.ok) {
        setItems(listRes.data.items.filter((item) => item.userId === targetUser));
      } else {
        setError(listRes.error.message);
      }

      if (countRes.ok) {
        setUnreadCount(countRes.data);
      }

      if (prefsRes.ok && prefsRes.data.userId === targetUser) {
        setPreferences(prefsRes.data);
      }

      setLoading(false);
      setRefreshing(false);
    },
    [filter, isAuthenticated, notificationService, userId],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleMarkRead = async (notification: UserNotification) => {
    if (!isAuthenticated || !userId) return;
    if (!notification.isRead) {
      const res = await notificationService.markAsRead(notification.id);
      if (res.ok && activeUserRef.current === userId) {
        setItems((prev) =>
          prev.map((n) =>
            n.id === notification.id ? { ...n, isRead: true, readAt: res.data.readAt } : n,
          ),
        );
        setUnreadCount((c) => Math.max(0, c - 1));
      }
    }
    if (onNavigate) {
      const route = resolveSafeNotificationDeepLink(notification.deepLinkTarget, isAuthenticated);
      onNavigate(route);
    }
  };

  const handleMarkAllRead = async () => {
    if (!isAuthenticated || !userId) return;
    const res = await notificationService.markAllAsRead();
    if (res.ok && activeUserRef.current === userId) {
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt ?? nowIso })));
      setUnreadCount(0);
    }
  };

  const handleTogglePreference = async (
    key: 'bookingAlertsEnabled' | 'ticketUpdatesEnabled' | 'paymentUpdatesEnabled' | 'travelAlertsEnabled',
    value: boolean,
  ) => {
    if (!preferences || !userId) return;
    const res = await notificationService.updatePreferences({ [key]: value });
    if (res.ok && activeUserRef.current === userId) {
      setPreferences(res.data);
    }
  };

  if (!isAuthenticated || !userId) {
    return (
      <View style={styles.centered} accessibilityRole="summary">
        <Text style={styles.heading} accessibilityRole="header">
          Notifications
        </Text>
        <Text style={styles.emptyText}>Sign in to view your private travel and booking notifications.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.heading} accessibilityRole="header">
            Notifications
          </Text>
          <Text style={styles.subheading} accessibilityLabel={`${unreadCount} unread notifications`}>
            {unreadCount} unread
          </Text>
        </View>
        <View style={styles.headerActions}>
          {unreadCount > 0 ? (
            <Pressable
              onPress={handleMarkAllRead}
              accessibilityRole="button"
              accessibilityLabel="Mark all notifications as read"
              style={styles.actionButton}
            >
              <Text style={styles.actionButtonText}>Mark all read</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setShowPreferences((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={showPreferences ? 'Hide notification preferences' : 'Show notification preferences'}
            style={styles.actionButton}
          >
            <Text style={styles.actionButtonText}>{showPreferences ? 'Inbox' : 'Preferences'}</Text>
          </Pressable>
        </View>
      </View>

      {showPreferences ? (
        <View style={styles.prefsContainer}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            Notification Preferences
          </Text>
          {preferences ? (
            <>
              <View style={styles.prefRow}>
                <Text style={styles.prefLabel}>Booking Alerts</Text>
                <Switch
                  value={preferences.bookingAlertsEnabled}
                  onValueChange={(v) => handleTogglePreference('bookingAlertsEnabled', v)}
                  accessibilityLabel="Toggle booking alerts"
                />
              </View>
              <View style={styles.prefRow}>
                <Text style={styles.prefLabel}>Ticket Updates</Text>
                <Switch
                  value={preferences.ticketUpdatesEnabled}
                  onValueChange={(v) => handleTogglePreference('ticketUpdatesEnabled', v)}
                  accessibilityLabel="Toggle ticket updates"
                />
              </View>
              <View style={styles.prefRow}>
                <Text style={styles.prefLabel}>Payment Updates</Text>
                <Switch
                  value={preferences.paymentUpdatesEnabled}
                  onValueChange={(v) => handleTogglePreference('paymentUpdatesEnabled', v)}
                  accessibilityLabel="Toggle payment updates"
                />
              </View>
              <View style={styles.prefRow}>
                <Text style={styles.prefLabel}>Travel Alerts</Text>
                <Switch
                  value={preferences.travelAlertsEnabled}
                  onValueChange={(v) => handleTogglePreference('travelAlertsEnabled', v)}
                  accessibilityLabel="Toggle travel alerts"
                />
              </View>
            </>
          ) : (
            <Text style={styles.emptyText}>Preferences unavailable.</Text>
          )}
        </View>
      ) : (
        <>
          <View style={styles.filterRow}>
            {FILTER_OPTIONS.map((opt) => (
              <Pressable
                key={opt.key}
                onPress={() => setFilter(opt.key)}
                accessibilityRole="button"
                accessibilityLabel={`Filter notifications: ${opt.label}`}
                accessibilityState={{ selected: filter === opt.key }}
                style={[styles.filterChip, filter === opt.key && styles.filterChipActive]}
              >
                <Text
                  style={[styles.filterText, filter === opt.key && styles.filterTextActive]}
                  allowFontScaling={true}
                  maxFontSizeMultiplier={2}
                >
                  {opt.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {loading ? (
            <View style={styles.centered}>
              <ActivityIndicator color={theme.colors.beaconGold} accessibilityLabel="Loading notifications" />
            </View>
          ) : error ? (
            <View style={styles.centered}>
              <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">
                {error}
              </Text>
              <Pressable
                onPress={() => loadData(false)}
                accessibilityRole="button"
                accessibilityLabel="Retry loading notifications"
                style={styles.retryButton}
              >
                <Text style={styles.actionButtonText}>Retry</Text>
              </Pressable>
            </View>
          ) : (
            <FlatList
              data={items}
              keyExtractor={(item) => item.id}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />
              }
              ListEmptyComponent={
                <View style={styles.centered}>
                  <Text style={styles.emptyText}>
                    {filter === 'all'
                      ? 'No notifications yet.'
                      : `No notifications in ${FILTER_OPTIONS.find((f) => f.key === filter)?.label ?? 'this filter'}.`}
                  </Text>
                </View>
              }
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => handleMarkRead(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.isRead ? 'Read' : 'Unread'} notification: ${item.title}`}
                  style={[styles.card, !item.isRead && styles.cardUnread]}
                >
                  <Text style={styles.cardTitle}>{item.title}</Text>
                  <Text style={styles.cardBody}>{item.body}</Text>
                  <Text style={styles.cardMeta}>{item.createdAt}</Text>
                </Pressable>
              )}
            />
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: theme.colors.abyssVoid },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: theme.colors.abyssVoid },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 },
  headerActions: { flexDirection: 'row', gap: 8 },
  heading: { fontSize: 22, fontWeight: '700', color: theme.colors.textPrimary },
  subheading: { fontSize: 13, color: theme.colors.textSecondary, marginTop: 2 },
  actionButton: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: theme.colors.panelInk, borderWidth: 1, borderColor: theme.colors.hudGhostBorder, minHeight: 44, justifyContent: 'center' },
  actionButtonText: { fontSize: 13, fontWeight: '600', color: theme.colors.beaconGold },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  filterChip: { paddingHorizontal: 12, paddingVertical: 10, minHeight: 44, justifyContent: 'center', borderRadius: 20, backgroundColor: theme.colors.deckInk, borderWidth: 1, borderColor: theme.colors.hudGhostSubtle },
  filterChipActive: { backgroundColor: theme.colors.beaconGold, borderColor: theme.colors.beaconGold },
  filterText: { fontSize: 12, color: theme.colors.textSecondary, fontWeight: '600' },
  filterTextActive: { color: theme.colors.abyssVoid },
  card: { padding: 14, borderRadius: 12, backgroundColor: theme.colors.panelInk, marginBottom: 10, borderWidth: 1, borderColor: theme.colors.hudGhostBorder },
  cardUnread: { borderColor: theme.colors.beaconGold, backgroundColor: theme.colors.deckInk },
  cardTitle: { fontSize: 15, fontWeight: '600', color: theme.colors.textPrimary, marginBottom: 4 },
  cardBody: { fontSize: 14, color: theme.colors.textSecondary, marginBottom: 6 },
  cardMeta: { fontSize: 12, color: theme.colors.textMuted },
  emptyText: { fontSize: 14, color: theme.colors.textSecondary, textAlign: 'center' },
  errorText: { fontSize: 14, color: theme.colors.statusCritical, textAlign: 'center', marginBottom: 12 },
  retryButton: { paddingHorizontal: 16, paddingVertical: 10, minHeight: 44, justifyContent: 'center', borderRadius: 8, backgroundColor: theme.colors.panelInk, borderWidth: 1, borderColor: theme.colors.beaconGold },
  prefsContainer: { paddingTop: 8, gap: 12 },
  sectionTitle: { fontSize: 17, fontWeight: '600', color: theme.colors.textPrimary, marginBottom: 4 },
  prefRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 48, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.colors.hudGhostSubtle },
  prefLabel: { fontSize: 15, color: theme.colors.textPrimary, flexShrink: 1, paddingRight: 12 },
});
