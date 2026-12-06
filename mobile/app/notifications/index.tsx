import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { NotificationInboxView } from '../../src/features/notifications/components/NotificationInboxView';
import { createNotificationService } from '../../src/features/notifications';
import { useSafeAuth } from '../../src/features/auth';
import { theme } from '../../src/theme';

export default function NotificationsScreen() {
  const router = useRouter();
  const { isAuthenticated, user } = useSafeAuth();
  const userId = isAuthenticated && user?.id ? user.id : null;
  const service = React.useMemo(() => createNotificationService(null), []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.abyssVoid }}>
      <NotificationInboxView
        isAuthenticated={Boolean(userId)}
        userId={userId}
        notificationService={service}
        onNavigate={(route) => router.push(route as never)}
      />
    </SafeAreaView>
  );
}
