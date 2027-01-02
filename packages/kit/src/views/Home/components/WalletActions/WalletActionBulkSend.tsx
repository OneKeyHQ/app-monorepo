import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { useOpenBulkSend } from '../../../BulkSend/hooks/useOpenBulkSend';
import { usePrimeAvailable } from '../../../Prime/hooks/usePrimeAvailable';

import { WalletMoreItem } from './WalletMoreItem';

export function WalletActionBulkSend({ onClose }: { onClose: () => void }) {
  const intl = useIntl();
  const { isPrimeActive } = useOneKeyAuth();
  const { hasBulkSendAccess, openBulkSend } = useOpenBulkSend();
  const { isPrimeAvailable } = usePrimeAvailable();

  const handleBulkSend = useCallback(async () => {
    onClose();
    await timerUtils.wait(150);

    if (!hasBulkSendAccess) {
      defaultLogger.prime.subscription.primeEntryClick({
        featureName: EPrimeFeatures.BulkSend,
        entryPoint: 'walletMore',
        isPrimeActive,
      });
    }
    await openBulkSend();
  }, [onClose, isPrimeActive, hasBulkSendAccess, openBulkSend]);

  if (!platformEnv.isE2E && !isPrimeAvailable) {
    return null;
  }

  return (
    <WalletMoreItem
      trackID="wallet-action-bulk-send"
      testID="wallet-action-bulk-send"
      // The chevrons fill half the icon box and look undersized.
      icon="BulkSendOneToManyOutline"
      label={intl.formatMessage({
        id: ETranslations.wallet_bulk_send_title,
      })}
      isPrimeFeature={!platformEnv.isE2E}
      hasPrimeAccess={hasBulkSendAccess}
      onClose={() => {}}
      onPress={handleBulkSend}
    />
  );
}
