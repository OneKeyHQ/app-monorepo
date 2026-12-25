import { useIntl } from 'react-intl';

import {
  ActionList,
  Badge,
  Dialog,
  Toast,
  runAfterActionListClose,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { usePrimeFeatureAccess } from '@onekeyhq/kit/src/views/Prime/hooks/usePrimeFeatureAccess';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalBulkCopyAddressesRoutes } from '@onekeyhq/shared/src/routes/bulkCopyAddresses';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EPrimeFreeTrialPendingActionType } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';

export function BulkCopyAddressesButton({
  wallet,
  onClose,
  networkId,
  isPrimeActive,
  isPrimeUser,
  entryPoint,
}: {
  wallet: IDBWallet | undefined;
  networkId: string;
  isPrimeActive: boolean;
  isPrimeUser: boolean;
  onClose: () => void;
  entryPoint: 'walletEdit' | 'accountSelectorAddMenu';
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const actions = useAccountSelectorActions();
  const { isBotWallet, isBotWalletDeactivated, isKeylessSunsetWallet } =
    useBotWalletDeactivatedStatus({
      walletId: wallet?.id,
    });
  const isBulkCopyBlocked = isBotWallet && isBotWalletDeactivated;
  const { ensureFeatureAccess } = usePrimeFeatureAccess();

  return (
    <ActionList.Item
      icon="Copy3Outline"
      label={intl.formatMessage({
        id: ETranslations.global_bulk_copy_addresses,
      })}
      disabled={isBulkCopyBlocked}
      allowPressWhenDisabled={isBulkCopyBlocked}
      onPress={async (close) => {
        if (isBulkCopyBlocked) {
          // Keep the entry interactive so users get feedback instead of a
          // silent dead-click; close the action sheet after toasting.
          if (isKeylessSunsetWallet) {
            showBotWalletDisabledToast('bulkCopy', { isKeylessSunset: true });
          } else {
            showBotWalletDisabledToast('bulkCopy');
          }
          close?.();
          return;
        }
        if (
          await blockIfWalletLocalSecretEnvelopeUnavailable({
            walletId: wallet?.id,
            presentDialog: (show) =>
              runAfterActionListClose(close ?? onClose, show, {
                waitForAnimation: platformEnv.isNative,
              }),
          })
        ) {
          return;
        }
        close?.();
        // Close the Action first and wait 150ms before ejecting the Modal to avoid the problem of closing after ejecting
        await timerUtils.wait(150);
        if (!isPrimeUser) {
          defaultLogger.prime.subscription.primeEntryClick({
            featureName: EPrimeFeatures.BulkCopyAddresses,
            entryPoint,
            isPrimeActive,
          });
        }

        const fallbackNetworkId = networkUtils.toNetworkIdFallback({
          networkId,
          allNetworkFallbackToBtc: true,
        });

        const isMockedHwWallet = Boolean(
          wallet?.isMocked &&
          accountUtils.isHwWallet({
            walletId: wallet?.id,
          }),
        );
        const access = await ensureFeatureAccess({
          featureId: EPrimeFeatures.BulkCopyAddresses,
          networkId,
          // The wallet may be removed while the user logs in.
          isContextValid: async () =>
            !wallet?.id ||
            Boolean(
              await backgroundApiProxy.serviceAccount.getWalletSafe({
                walletId: wallet.id,
              }),
            ),
          extPopup: fallbackNetworkId
            ? {
                mode: 'pendingAction',
                action: {
                  type: EPrimeFreeTrialPendingActionType.BulkCopyAddresses,
                  // Mocked hardware wallets export without a device.
                  walletId: isMockedHwWallet ? '' : wallet?.id || '',
                  networkId: fallbackNetworkId,
                },
              }
            : undefined,
        });
        if (!access.granted) {
          return;
        }

        if (isMockedHwWallet && wallet) {
          const device =
            await backgroundApiProxy.serviceAccount.getWalletDeviceSafe({
              dbWallet: wallet,
              walletId: wallet?.id,
            });
          Dialog.show({
            icon: 'InfoCircleOutline',
            title: intl.formatMessage({
              id: ETranslations.global_bulk_copy_addresses_no_wallet_title,
            }),
            description: intl.formatMessage({
              id: ETranslations.global_bulk_copy_addresses_no_wallet_description,
            }),
            onConfirmText: intl.formatMessage({
              id: ETranslations.global_bulk_copy_addresses_no_wallet_main_button,
            }),
            onConfirm: () => {
              if (!device?.featuresInfo) {
                Toast.error({
                  title: 'Error',
                  message: 'No device features found',
                });
                return;
              }

              void actions.current.createHWWalletWithoutHidden({
                device,
                features: device?.featuresInfo,
              });
            },
            onCancelText: intl.formatMessage({
              id: ETranslations.global_bulk_copy_addresses_no_wallet_secondary_button,
            }),
            onCancel: () => {
              if (fallbackNetworkId) {
                navigation.pushModal(EModalRoutes.BulkCopyAddressesModal, {
                  screen: EModalBulkCopyAddressesRoutes.BulkCopyAddressesModal,
                  params: {
                    walletId: '',
                    networkId: fallbackNetworkId,
                  },
                });
              }
            },
          });
          return;
        }

        if (fallbackNetworkId) {
          navigation.pushModal(EModalRoutes.BulkCopyAddressesModal, {
            screen: EModalBulkCopyAddressesRoutes.BulkCopyAddressesModal,
            params: {
              walletId: wallet?.id || '',
              networkId: fallbackNetworkId,
            },
          });
        }
      }}
      onClose={onClose}
      extra={
        isPrimeUser ? null : (
          <Badge badgeSize="sm" badgeType="default">
            <Badge.Text size="$bodySmMedium">
              {intl.formatMessage({
                id: ETranslations.prime_status_prime,
              })}
            </Badge.Text>
          </Badge>
        )
      }
    />
  );
}
