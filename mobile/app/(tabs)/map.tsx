import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenWrapper } from '../../src/components/ScreenWrapper';
import { EmptyState } from '../../src/components/EmptyState';
import { theme } from '../../src/theme';

export default function MapScreen() {
  const router = useRouter();

  return (
    <ScreenWrapper title="LIVE MAP" subtitle="MULTIMODAL RADAR HUD">
      <View style={styles.container}>
        <EmptyState
          title="Live Map Vector Canvas"
          message="Live vehicle telemetry feeds are not connected in this build. Use Journey or Booking to inspect corridor schedules."
          actionLabel="Explore Routes"
          onAction={() => router.push('/booking')}
          testID="map-unavailable-state"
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
