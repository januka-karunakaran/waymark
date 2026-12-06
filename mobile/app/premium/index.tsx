import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PremiumMembershipView } from '../../src/features/subscriptions/components/PremiumMembershipView';
import {
  createSubscriptionService,
  UnavailableStoreBillingAdapter,
} from '../../src/features/subscriptions';
import { useSafeAuth } from '../../src/features/auth';
import { theme } from '../../src/theme';

export default function PremiumScreen() {
  const { isAuthenticated, user } = useSafeAuth();
  const userId = isAuthenticated && user?.id ? user.id : null;
  const subscriptionService = React.useMemo(() => createSubscriptionService(null), []);
  const storeBillingAdapter = React.useMemo(() => new UnavailableStoreBillingAdapter(), []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.abyssVoid }}>
      <PremiumMembershipView
        isAuthenticated={Boolean(userId)}
        userId={userId}
        subscriptionService={subscriptionService}
        storeBillingAdapter={storeBillingAdapter}
      />
    </SafeAreaView>
  );
}
