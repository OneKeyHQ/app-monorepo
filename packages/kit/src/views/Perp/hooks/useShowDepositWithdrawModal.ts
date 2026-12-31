import { useCallback, useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { useInTabDialog, useMedia } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  blockIfKeylessSunset,
  getKeylessDestinationWalletId,
} from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import {
  type IPerpsActiveAccountAtom,
  perpsActiveAccountAtom,
  perpsCommonConfigPersistAtom,
  usePerpsActiveAccountAtom,
  usePerpsCommonConfigPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { TPerpDepositEntrySource } from '@onekeyhq/shared/src/logger/scopes/perp/type';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { loadPerpsDepositWithdrawModal } from '../utils/preloadPerpsDepositWithdrawModal';
import { loadPerpsUnifoldDepositModals } from '../utils/preloadPerpsUnifoldDeposit';
import {
  getSafeUnifoldRecipient,
  isUnifoldDepositAccountDisabled,
} from '../utils/unifoldRecipient';

type IPerpsDepositWithdrawActionType = 'deposit' | 'withdraw';

function getCurrentPerpsAccount() {
  return jotaiDefaultStore.get(perpsActiveAccountAtom.atom());
}

// Re-read the active account after async phase checks. An open menu or form
// must never authorize a deposit on behalf of a newly selected account.
export async function blockPerpsDeposit(
  selected: IPerpsActiveAccountAtom = getCurrentPerpsAccount(),
) {
  const current = getCurrentPerpsAccount();
  if (isUnifoldDepositAccountDisabled(current.accountId)) return true;
  const walletId =
    getKeylessDestinationWalletId(selected) ??
    getKeylessDestinationWalletId(current);
  if (walletId && (await blockIfKeylessSunset({ walletId }))) return true;
  const latest = getCurrentPerpsAccount();
  return (
    latest.accountId !== selected.accountId ||
    latest.indexedAccountId !== selected.indexedAccountId ||
    latest.accountAddress?.toLowerCase() !==
      selected.accountAddress?.toLowerCase()
  );
}

export function getPerpsDepositConfirmGuards(
  selected: IPerpsActiveAccountAtom,
) {
  const checkDeposit = async () => {
    if (await blockPerpsDeposit(selected)) {
      throw new BeforeSendAbortError(
        'Perps deposit is no longer available',
        () => true,
      );
    }
  };
  // Confirmation and fee review can each outlive the selected account or phase.
  return { onBeforePreActions: checkDeposit, onBeforeSend: checkDeposit };
}

function isUnifoldDepositFeatureEnabled(remoteEnabled: boolean | undefined) {
  return remoteEnabled === true;
}

export function usePreloadPerpsUnifoldDepositModals(enabled: boolean) {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    void loadPerpsUnifoldDepositModals().catch(() => undefined);
  }, [enabled]);
}

export function useUnifoldDepositTrackerAvailability() {
  const [activeAccount] = usePerpsActiveAccountAtom();
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const safeRecipient = useMemo(
    () =>
      getSafeUnifoldRecipient({
        recipient: activeAccount.accountAddress,
        activeAccountAddress: activeAccount.accountAddress,
      }),
    [activeAccount.accountAddress],
  );
  const isUnifoldDepositTrackerAvailable =
    isUnifoldDepositFeatureEnabled(perpConfigCommon?.unifoldDepositEnabled) &&
    Boolean(safeRecipient);

  return {
    isUnifoldDepositTrackerAvailable,
    safeRecipient,
  };
}

export function useShowUnifoldDepositTracker() {
  const intl = useIntl();
  const dialogInTab = useInTabDialog();
  const {
    isUnifoldDepositTrackerAvailable: isAvailableForActiveAccount,
    safeRecipient,
  } = useUnifoldDepositTrackerAvailability();
  const isUnifoldDepositTrackerAvailable =
    !platformEnv.isNative && isAvailableForActiveAccount;

  const showUnifoldDepositTracker = useCallback(async () => {
    if (platformEnv.isNative) {
      return;
    }
    const { perpConfigCommon: latestPerpConfigCommon } =
      await perpsCommonConfigPersistAtom.get();
    const latestActiveAccount = getCurrentPerpsAccount();
    const latestSafeRecipient = getSafeUnifoldRecipient({
      recipient: latestActiveAccount.accountAddress,
      activeAccountAddress: latestActiveAccount.accountAddress,
    });
    if (
      !isUnifoldDepositFeatureEnabled(
        latestPerpConfigCommon?.unifoldDepositEnabled,
      ) ||
      !latestSafeRecipient
    ) {
      return;
    }
    const { showUnifoldTrackerDialog } = await loadPerpsUnifoldDepositModals();
    showUnifoldTrackerDialog({
      dialogInTab,
      expectedRecipient: latestSafeRecipient,
      intl,
    });
  }, [dialogInTab, intl]);

  return {
    isUnifoldDepositTrackerAvailable,
    safeRecipient,
    showUnifoldDepositTracker,
  };
}

export function useShowDepositWithdrawModal(
  entrySource: TPerpDepositEntrySource,
) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { gtMd } = useMedia();
  const dialogInTab = useInTabDialog();
  const [activeAccount] = usePerpsActiveAccountAtom();
  // Existing disabled buttons swallow taps. Keep the Keyless check in the
  // press handler so every entry can explain why deposits are unavailable.
  const isDepositDisabled = useMemo(
    () => isUnifoldDepositAccountDisabled(activeAccount.accountId),
    [activeAccount.accountId],
  );

  const openDepositWithdrawForm = useCallback(
    async (
      actionType: IPerpsDepositWithdrawActionType,
      selectedAccount?: IPerpsActiveAccountAtom,
    ) => {
      if (
        actionType === 'deposit' &&
        (await blockPerpsDeposit(selectedAccount))
      ) {
        return;
      }
      if (gtMd) {
        const { showDepositWithdrawDialog } =
          await loadPerpsDepositWithdrawModal();
        if (
          actionType === 'deposit' &&
          (await blockPerpsDeposit(selectedAccount))
        )
          return;
        await showDepositWithdrawDialog(
          {
            actionType,
          },
          dialogInTab,
          intl,
        );
      } else {
        navigation.pushModal(EModalRoutes.PerpModal, {
          screen: EModalPerpRoutes.MobileDepositWithdrawModal,
          params: { actionType },
        });
      }
    },
    [gtMd, dialogInTab, intl, navigation],
  );

  const showModal = useCallback(
    async (actionType: IPerpsDepositWithdrawActionType = 'deposit') => {
      if (actionType !== 'deposit') {
        await openDepositWithdrawForm(actionType);
        return;
      }

      const selectedAccount = getCurrentPerpsAccount();
      if (await blockPerpsDeposit(selectedAccount)) return;

      // Persisted atoms must be read through the async accessor: the raw
      // store read can still hold the pre-hydration value.
      const { perpConfigCommon } = await perpsCommonConfigPersistAtom.get();
      const safeRecipient = getSafeUnifoldRecipient({
        recipient: selectedAccount.accountAddress,
        activeAccountAddress: selectedAccount.accountAddress,
      });
      const isUnifoldDepositEnabled = isUnifoldDepositFeatureEnabled(
        perpConfigCommon?.unifoldDepositEnabled,
      );
      if (!isUnifoldDepositEnabled || !safeRecipient) {
        await openDepositWithdrawForm(actionType, selectedAccount);
        return;
      }

      const {
        showPerpsUnifoldDepositMenuDialog,
        showUnifoldTransferDialog,
        showUnifoldTrackerDialog,
      } = await loadPerpsUnifoldDepositModals();
      if (await blockPerpsDeposit(selectedAccount)) return;
      const walletName = accountUtils.isExternalAccount({
        accountId: selectedAccount.accountId ?? '',
      })
        ? intl.formatMessage({
            id: ETranslations.perp_unifold_deposit_menu_connected_wallet__title,
          })
        : intl.formatMessage({
            id: ETranslations.global_onekey_wallet__title,
          });
      const analyticsContext = {
        entrySource,
        walletType: selectedAccount.walletType ?? 'unknown',
      };
      showPerpsUnifoldDepositMenuDialog({
        intl,
        walletName,
        showTrackerAction: false,
        onAction: async (action) => {
          if (
            action !== 'tracker' &&
            (await blockPerpsDeposit(selectedAccount))
          )
            return;
          if (action === 'onekey') {
            defaultLogger.perp.deposit.perpDepositMethodSelect({
              ...analyticsContext,
              depositMethod: 'connectedWallet',
            });
            await openDepositWithdrawForm('deposit', selectedAccount);
            return;
          }
          if (action === 'transfer') {
            defaultLogger.perp.deposit.perpDepositMethodSelect({
              ...analyticsContext,
              depositMethod: 'depositAddress',
            });
          }
          if (gtMd) {
            if (action === 'transfer') {
              showUnifoldTransferDialog({
                dialogInTab,
                expectedRecipient: safeRecipient,
                intl,
                analyticsEntrySource: entrySource,
              });
            } else {
              showUnifoldTrackerDialog({
                dialogInTab,
                expectedRecipient: safeRecipient,
                intl,
              });
            }
            return;
          }
          if (action === 'transfer') {
            navigation.pushModal(EModalRoutes.PerpModal, {
              screen: EModalPerpRoutes.MobileUnifoldDepositTransfer,
              params: {
                expectedRecipient: safeRecipient,
                openSourceSelectorOnReady: true,
                analyticsEntrySource: entrySource,
              },
            });
            return;
          }
          navigation.pushModal(EModalRoutes.PerpModal, {
            screen: EModalPerpRoutes.MobileUnifoldDepositTracker,
            params: { expectedRecipient: safeRecipient },
          });
        },
      });
      defaultLogger.perp.deposit.perpDepositMethodPanelView(analyticsContext);
    },
    [openDepositWithdrawForm, entrySource, gtMd, dialogInTab, intl, navigation],
  );

  return { showDepositWithdrawModal: showModal, isDepositDisabled };
}
