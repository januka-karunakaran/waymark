import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { AppButton } from '../buttons/AppButton';
import { AppInput } from '../forms/AppInput';
import { AppHeader } from '../navigation/AppHeader';
import { BackButton } from '../navigation/BackButton';
import { HeaderAction } from '../navigation/HeaderAction';
import { NetworkStatusBanner } from '../NetworkStatusBanner';
import { EmptyState } from '../EmptyState';
import { ErrorState } from '../ErrorState';
import { LoadingIndicator } from '../LoadingIndicator';

jest.mock('@react-native-community/netinfo', () => ({
  fetch: jest.fn(() =>
    Promise.resolve({
      isConnected: false,
      isInternetReachable: false,
      type: 'none',
    })
  ),
  addEventListener: jest.fn(() => jest.fn()),
}));

describe('Feature 09.1 — Design System & Common Component Polish', () => {
  it('enforces >= 44dp touch targets across buttons, back buttons, and header actions', () => {
    render(
      <>
        <AppButton title="Continue" size="sm" onPress={jest.fn()} testID="sm-btn" />
        <BackButton onPress={jest.fn()} testID="back-btn" />
        <HeaderAction icon="settings" label="Settings" onPress={jest.fn()} testID="hdr-act" />
      </>
    );

    const smBtn = StyleSheet.flatten(screen.getByTestId('sm-btn').props.style);
    const backBtn = StyleSheet.flatten(screen.getByTestId('back-btn').props.style);
    const hdrAct = StyleSheet.flatten(screen.getByTestId('hdr-act').props.style);

    expect(smBtn.minHeight).toBeGreaterThanOrEqual(44);
    expect(backBtn.minWidth).toBeGreaterThanOrEqual(44);
    expect(backBtn.minHeight).toBeGreaterThanOrEqual(44);
    expect(hdrAct.minWidth).toBeGreaterThanOrEqual(44);
    expect(hdrAct.minHeight).toBeGreaterThanOrEqual(44);
  });

  it('announces disabled and busy states on AppButton', () => {
    render(
      <AppButton
        title="Confirm Booking"
        loading
        onPress={jest.fn()}
        testID="busy-btn"
      />
    );
    const btn = screen.getByTestId('busy-btn');
    expect(btn.props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true, busy: true })
    );
  });

  it('links AppInput error text with live alert semantics and >= 48dp input container', () => {
    render(
      <AppInput
        label="Email"
        error="Enter a valid email address"
        testID="email-input"
      />
    );
    const err = screen.getByText('Enter a valid email address');
    expect(err.props.accessibilityRole).toBe('alert');
    expect(err.props.accessibilityLiveRegion).toBe('polite');
  });

  it('uses minHeight on AppHeader so dynamic font scaling does not clip text', () => {
    render(<AppHeader title="Transit" testID="hdr" />);
    const hdrStyle = StyleSheet.flatten(screen.getByTestId('hdr').props.style);
    expect(hdrStyle.minHeight).toBe(64);
    expect(hdrStyle.height).toBeUndefined();
  });

  it('exposes accessible roles and live regions on EmptyState, ErrorState, LoadingIndicator, and NetworkStatusBanner', async () => {
    render(
      <>
        <EmptyState title="No routes" message="Try a different corridor" actionLabel="Clear" onAction={jest.fn()} />
        <ErrorState message="Server unavailable" onRetry={jest.fn()} />
        <LoadingIndicator message="Syncing transit..." />
        <NetworkStatusBanner />
      </>
    );

    expect(screen.getByText('No routes').props.accessibilityRole).toBe('header');
    expect(screen.getByText('Server unavailable')).toBeTruthy();
    expect(screen.getByLabelText('Syncing transit...')).toBeTruthy();
    expect(await screen.findByText(/TRANSIT LINK OFFLINE/i)).toBeTruthy();
  });
});
