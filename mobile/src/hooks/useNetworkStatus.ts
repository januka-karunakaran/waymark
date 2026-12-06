import { useEffect, useState } from 'react';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';

export interface NetworkStatus {
  isConnected: boolean;
  isInternetReachable: boolean | null;
  connectionType: string;
}

export function useNetworkStatus(): NetworkStatus {
  const [status, setStatus] = useState<NetworkStatus>({
    isConnected: true,
    isInternetReachable: true,
    connectionType: 'unknown'
  });

  useEffect(() => {
    let isMounted = true;

    // Initial fetch
    NetInfo.fetch()
      .then((state: NetInfoState) => {
        if (!isMounted) return;
        setStatus({
          isConnected: state.isConnected ?? true,
          isInternetReachable: state.isInternetReachable,
          connectionType: state.type
        });
      })
      .catch(() => {
        // Keep safe initial state if NetInfo.fetch rejects
      });

    // Subscribe to connection changes
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      if (!isMounted) return;
      setStatus({
        isConnected: state.isConnected ?? false,
        isInternetReachable: state.isInternetReachable,
        connectionType: state.type
      });
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  return status;
}
