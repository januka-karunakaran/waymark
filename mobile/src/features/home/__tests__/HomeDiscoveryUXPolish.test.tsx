import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import HomeScreen from '../../../../app/(tabs)/index';
import JourneyScreen from '../../../../app/(tabs)/journey';
import MapScreen from '../../../../app/(tabs)/map';
import OracleScreen from '../../../../app/(tabs)/oracle';
import ComfortScreen from '../../../../app/(tabs)/comfort';
import { defaultHomeContent } from '../data/homeContent';
import { useHomeData } from '../hooks/useHomeData';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true)
  }),
  useLocalSearchParams: () => ({}),
  usePathname: () => '/',
  useSegments: () => []
}));

jest.mock('../hooks/useHomeData', () => ({
  useHomeData: jest.fn()
}));

jest.mock('@react-native-community/netinfo', () => ({
  fetch: jest.fn(() =>
    Promise.resolve({
      isConnected: true,
      isInternetReachable: true,
      type: 'wifi'
    })
  ),
  addEventListener: jest.fn(() => jest.fn())
}));

const mockedUseHomeData = useHomeData as jest.MockedFunction<typeof useHomeData>;

describe('Feature 09.2 — Home, Discovery & Journey UX Polish', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseHomeData.mockReturnValue({
      homeData: defaultHomeContent,
      discoveryPayload: null,
      status: 'success',
      isLoading: false,
      isRefreshing: false,
      isUsingFallback: false,
      homeError: null,
      discoveryError: null,
      error: null,
      isEmpty: false,
      isSample: false,
      isOffline: false,
      lastSuccessfulSyncTimestamp: Date.now(),
      refresh: jest.fn(async () => {}),
      reload: jest.fn(async () => {})
    });
  });

  it('distinguishes cached fallback data clearly from fresh sync on HomeScreen', async () => {
    mockedUseHomeData.mockReturnValue({
      homeData: defaultHomeContent,
      discoveryPayload: null,
      status: 'success',
      isLoading: false,
      isRefreshing: false,
      isUsingFallback: true,
      homeError: new Error('Network unreachable'),
      discoveryError: null,
      error: new Error('Network unreachable'),
      isEmpty: false,
      isSample: false,
      isOffline: true,
      lastSuccessfulSyncTimestamp: undefined,
      refresh: jest.fn(async () => {}),
      reload: jest.fn(async () => {})
    });

    render(<HomeScreen />);
    await act(async () => {
      await Promise.resolve();
    });

    const banner = screen.getByTestId('home-cached-fallback-banner');
    expect(banner).toBeTruthy();
    expect(banner.props.accessibilityLiveRegion).toBe('polite');
    expect(
      screen.getByText(/Showing cached corridor summary/i)
    ).toBeTruthy();
  });

  it('provides actionable empty/unavailable states on Journey, Map, Oracle, and Comfort tabs', () => {
    render(<JourneyScreen />);
    fireEvent.press(screen.getByTestId('journey-default-empty-state-action'));
    expect(mockPush).toHaveBeenCalledWith('/booking');

    render(<MapScreen />);
    fireEvent.press(screen.getByTestId('map-unavailable-state-action'));
    expect(mockPush).toHaveBeenCalledWith('/booking');

    render(<OracleScreen />);
    fireEvent.press(screen.getByTestId('oracle-unavailable-state-action'));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/journey');

    render(<ComfortScreen />);
    fireEvent.press(screen.getByTestId('comfort-settings-state-action'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/settings');
  });
});
