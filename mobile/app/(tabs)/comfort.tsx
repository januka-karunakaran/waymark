import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenWrapper } from '../../src/components/ScreenWrapper';
import { EmptyState } from '../../src/components/EmptyState';
import { theme } from '../../src/theme';

export default function ComfortScreen() {
  const router = useRouter();

  return (
    <ScreenWrapper title="COMFORT & TELEMETRY" subtitle="SENSORY CALIBRATION">
      <View style={styles.container}>
        <EmptyState
          title="Comfort Preferences"
          message="On-board sensory calibration controls require live vehicle pairing. Manage travel and notification preferences in Settings."
          actionLabel="Open Settings"
          onAction={() => router.push('/(auth)/settings')}
          testID="comfort-settings-state"
        />
      </View>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: theme.spacing.margin,
    justifyContent: 'center'
  }
});
