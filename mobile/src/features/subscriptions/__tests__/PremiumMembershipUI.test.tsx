import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { PremiumMembershipView } from '../components/PremiumMembershipView';
import {
  UnavailableStoreBillingAdapter,
  UnavailableSubscriptionService,
} from '../index';

describe('Feature 08.4 — Premium Membership UI & Paywall', () => {
  it('renders guest guard when unauthenticated', () => {
    const { getByText } = render(
      <PremiumMembershipView
        isAuthenticated={false}
        userId={null}
        subscriptionService={new UnavailableSubscriptionService()}
        storeBillingAdapter={new UnavailableStoreBillingAdapter()}
      />,
    );
    expect(getByText(/Sign in to view membership plans/i)).toBeTruthy();
  });

  it('renders Free tier and disabled store-billing notice when unconfigured', async () => {
    const { getByText } = render(
      <PremiumMembershipView
        isAuthenticated={true}
        userId="user-1"
        subscriptionService={new UnavailableSubscriptionService()}
        storeBillingAdapter={new UnavailableStoreBillingAdapter()}
      />,
    );

    await waitFor(() => {
      expect(getByText('Waymark Free')).toBeTruthy();
      expect(getByText('Store Billing Unavailable')).toBeTruthy();
    });
  });
});
