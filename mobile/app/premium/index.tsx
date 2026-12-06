import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PremiumMembershipView } from '../../src/features/subscriptions/components/PremiumMembershipView';
import {
  createSubscriptionService,
  UnavailableStoreBillingAdapter,
} from '../../src/features/subscriptions';

export default function PremiumScreen() {
  const subscriptionService = React.useMemo(() => createSubscriptionService(null), []);
  const storeBillingAdapter = React.useMemo(() => new UnavailableStoreBillingAdapter(), []);

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <PremiumMembershipView
        isAuthenticated={false}
        userId={null}
        subscriptionService={subscriptionService}
        storeBillingAdapter={storeBillingAdapter}
      />
    </SafeAreaView>
  );
}
