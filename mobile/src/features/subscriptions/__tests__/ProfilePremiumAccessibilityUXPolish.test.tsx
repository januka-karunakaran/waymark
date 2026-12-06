import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import PremiumScreen from '../../../../app/premium/index';
import { PremiumMembershipView } from '../components/PremiumMembershipView';
import {
  createSubscriptionService,
  UnavailableStoreBillingAdapter,
} from '..';
import { theme } from '../../../theme';

jest.mock('../../auth', () => ({
  useSafeAuth: () => ({
    isAuthenticated: false,
    user: null
  })
}));

describe('Feature 09.4 — Profile, Premium & Accessibility UX Polish', () => {
  it('wires PremiumScreen to auth state and shows guest guard without hardcoded store prices', () => {
    render(<PremiumScreen />);
    expect(screen.getByText('Waymark Premium')).toBeTruthy();
    expect(
      screen.getByText(/Sign in to view membership plans and manage your subscription/i)
    ).toBeTruthy();
    expect(screen.queryByText(/499/)).toBeNull();
  });

  it('uses Night Transit dark theme, >= 48dp Restore button, and honest billing unavailable state', async () => {
    const subscriptionService = createSubscriptionService(null);
    const storeBillingAdapter = new UnavailableStoreBillingAdapter();

    render(
      <PremiumMembershipView
        isAuthenticated={true}
        userId="user-1"
        subscriptionService={subscriptionService}
        storeBillingAdapter={storeBillingAdapter}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Store Billing Unavailable')).toBeTruthy();
    });

    expect(screen.getByText('Waymark Free')).toBeTruthy();
    expect(screen.getByText(/safety alerts/i)).toBeTruthy();

    const restoreBtn = screen.getByLabelText('Restore Purchases');
    const restoreStyle = StyleSheet.flatten(restoreBtn.props.style);
    expect(restoreStyle.minHeight).toBeGreaterThanOrEqual(48);
    expect(restoreStyle.backgroundColor).toBe(theme.colors.panelInk);

    fireEvent.press(restoreBtn);

    const errMsg = await screen.findByRole('alert');
    expect(errMsg.props.accessibilityRole).toBe('alert');
    expect(errMsg.props.accessibilityLiveRegion).toBe('polite');
  });
});
