import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenWrapper } from '../../src/components/ScreenWrapper';
import { EmptyState } from '../../src/components/EmptyState';
import { theme } from '../../src/theme';

export default function OracleScreen() {
  const router = useRouter();

  return (
    <ScreenWrapper title="ORACLE CONCIERGE" subtitle="AVIONICS AI ASSISTANT">
      <View style={styles.container}>
        <EmptyState
          title="Oracle Transit Concierge"
          message="Conversational AI routing assistant is not active in this release. Browse corridors and journey details from Home."
          actionLabel="Plan a Journey"
          onAction={() => router.push('/(tabs)/journey')}
          testID="oracle-unavailable-state"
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
