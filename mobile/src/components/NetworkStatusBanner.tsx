import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WifiOff } from 'lucide-react-native';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { theme } from '../theme';

export const NetworkStatusBanner: React.FC = () => {
  const { isConnected } = useNetworkStatus();

  if (isConnected) {
    return null;
  }

  return (
    <View
      style={styles.banner}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel="Planetary transit link offline. Operating with local system defaults."
      accessible={true}
    >
      <WifiOff size={16} color={theme.colors.statusAdvisory} />
      <Text
        style={styles.text}
        allowFontScaling={true}
        maxFontSizeMultiplier={2}
      >
        TRANSIT LINK OFFLINE · OPERATING WITH LOCAL DEFAULTS
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    backgroundColor: theme.colors.deckInk,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.statusAdvisory,
    paddingVertical: theme.spacing.spaceSm,
    paddingHorizontal: theme.spacing.spaceMd,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.spaceSm
  },
  text: {
    ...theme.typography.styles.labelMonoSm,
    color: theme.colors.statusAdvisory,
    letterSpacing: 0.8,
    flexShrink: 1,
    textAlign: 'center'
  }
});
