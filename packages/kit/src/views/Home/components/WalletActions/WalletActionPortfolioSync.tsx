import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { runAfterActionListClose } from '@onekeyhq/components';
import { usePortfolioSyncUiStateAtom } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { HomeTestIDs } from '../../testIDs';

import { WalletMoreItem } from './WalletMoreItem';

export function WalletActionPortfolioSync({
  onClose,
}: {
  onClose: () => void;
}) {
  const intl = useIntl();
  const [portfolioSyncUiState] = usePortfolioSyncUiStateAtom();
  const { disabled, loading, request, visible } = portfolioSyncUiState;

  const handlePress = useCallback(
    (close: () => void) => {
      void runAfterActionListClose(close, () => request?.());
    },
    [request],
  );

  if (!visible) {
    return null;
  }

  return (
    <WalletMoreItem
      testID={HomeTestIDs.portfolioUpdateAction}
      trackID="wallet-action-update-portfolio"
      icon="OnekeyDeviceCustom"
      label={intl.formatMessage({
        id: loading
          ? ETranslations.global_updating
          : ETranslations.portfolio_sync_to_device__action,
      })}
      disabled={disabled || loading}
      onClose={onClose}
      onPress={handlePress}
    />
  );
}
