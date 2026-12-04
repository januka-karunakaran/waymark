import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { NotificationInboxView } from '../../src/features/notifications/components/NotificationInboxView';
import { createNotificationService } from '../../src/features/notifications';

export default function NotificationsScreen() {
  const router = useRouter();
  const service = React.useMemo(() => createNotificationService(null), []);

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <NotificationInboxView
        isAuthenticated={false}
        userId={null}
        notificationService={service}
        onNavigate={(route) => router.push(route as never)}
      />
    </SafeAreaView>
  );
}
