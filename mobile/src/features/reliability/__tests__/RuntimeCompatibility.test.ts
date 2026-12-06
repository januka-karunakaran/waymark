/**
 * Waymark Mobile — Feature 07: Mobile Reliability, Offline Support & Release Readiness
 * Task 07.1: Expo Compatibility & Runtime Stability Tests
 */

import appJson from '../../../../app.json';
import packageJson from '../../../../package.json';

describe('Feature 07.1 — Expo Compatibility & Runtime Stability', () => {
  it('TC-07.1-01: declares aligned Expo SDK 52, React Native 0.76.9, and expo-asset dependencies', () => {
    expect(packageJson.dependencies.expo).toMatch(/^~52\./);
    expect(packageJson.dependencies['react-native']).toBe('0.76.9');
    expect(packageJson.dependencies['expo-asset']).toBeDefined();
    expect(packageJson.dependencies['expo-router']).toBeDefined();
    expect(packageJson.dependencies['expo-secure-store']).toBeDefined();
    expect(packageJson.dependencies['@react-native-community/netinfo']).toBeDefined();
  });

  it('TC-07.1-02: configures required Expo Router, SecureStore, and Asset plugins in app.json', () => {
    expect(appJson.expo.scheme).toBe('waymark');
    expect(appJson.expo.newArchEnabled).toBe(true);
    expect(appJson.expo.plugins).toEqual(
      expect.arrayContaining(['expo-router', 'expo-secure-store', 'expo-asset'])
    );
    expect(appJson.expo.android.package).toBe('com.waymark.app');
    expect(appJson.expo.ios.bundleIdentifier).toBe('com.waymark.app');
  });
});
