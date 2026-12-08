import { memo, useCallback, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { Platform } from 'react-native';

import { Notice, YStack } from '@onekeyhq/components';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsNetworkStatusAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

function PerpNetworkAlertComponent() {
  const intl = useIntl();
  const [networkStatus] = usePerpsNetworkStatusAtom();
  const actions = useHyperliquidActions();
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const handleRefresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      await actions.current.refreshAllPerpsData();
    } catch (error) {
      console.error(error);
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, [actions]);

  if (networkStatus?.connected !== false) {
    return null;
  }

  const title = intl.formatMessage({
    id: Platform.select({
      web: ETranslations.perps_offline_desktop__msg,
      default: ETranslations.perps_offline_moblie,
    }),
  });

  return (
    <YStack overflow="visible" zIndex={10}>
      <Notice
        type="warning"
        fullBleed
        title={title}
        action={{
          primary: intl.formatMessage({ id: ETranslations.global_refresh }),
          primaryTestID: 'perp-network-alert-refresh',
          onPrimaryPress: handleRefresh,
          isPrimaryLoading: refreshing,
          isPrimaryDisabled: refreshing,
        }}
      />
    </YStack>
  );
}

export const PerpNetworkAlert = memo(PerpNetworkAlertComponent);
