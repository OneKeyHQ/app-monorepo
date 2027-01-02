import { useDebouncedCallback } from 'use-debounce';

import {
  resetAccountManagerStacksModal,
  resetToRoute,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCreateQrWallet } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useCreateQrWallet';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import type {
  IDBDevice,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import { indexedAccountAddressCreationStateAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  WALLET_TYPE_EXTERNAL,
  WALLET_TYPE_IMPORTED,
  WALLET_TYPE_WATCHING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EOnboardingPages,
  EOnboardingPagesV2,
  EOnboardingV2ImportPhraseOrPrivateKeyTab,
  EOnboardingV2Routes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { runAddAccountFlowOnce } from './addAccountFlowGuard';

function resetAddressCreationState() {
  void indexedAccountAddressCreationStateAtom.set(undefined);
}

function addBeforeUnloadListener() {
  // beforeunload not working in Extension popup, check apps/ext/src/background/extUI.ts for more details
  if (platformEnv.isRuntimeBrowser) {
    window.removeEventListener('beforeunload', resetAddressCreationState);
    window.addEventListener('beforeunload', resetAddressCreationState);
  }
}

// Create for the supplied wallet without changing the home selection or closing the caller.
export type IInlineAccountCreation = {
  walletId: string;
  onCreated: (indexedAccountId: string) => Promise<void>;
  onAddingChange: (adding: boolean) => void;
};

export function useAddAccount({
  num,
  isOthersUniversal,
  focusedWalletInfo,
  inline,
}: {
  inline?: IInlineAccountCreation;
  num: number;
  isOthersUniversal: boolean;
  focusedWalletInfo:
    | {
        wallet: IDBWallet;
        device: IDBDevice | undefined;
      }
    | undefined;
}) {
  const actions = useAccountSelectorActions();
  const navigation = useAppNavigation();
  const { createQrWalletAccount } = useCreateQrWallet();
  const { activeAccount } = useActiveAccount({ num });
  const { serviceAccount } = backgroundApiProxy;
  // Mocked and deprecated wallets cannot derive accounts. Guarding here keeps
  // every entry point from persisting an account the device step then rejects.
  const canAddAccount = !accountUtils.isWalletDeprecatedOrMocked(
    focusedWalletInfo?.wallet,
  );

  const handleAddAccount = useDebouncedCallback(
    async () => {
      if (isOthersUniversal) {
        const walletId = focusedWalletInfo?.wallet?.id;
        if (walletId === WALLET_TYPE_WATCHING) {
          navigation.pushModal(EModalRoutes.OnboardingModal, {
            screen: EOnboardingPages.ImportAddress,
          });
        } else if (walletId === WALLET_TYPE_IMPORTED) {
          return runAddAccountFlowOnce(walletId, async () => {
            try {
              await backgroundApiProxy.servicePassword.promptPasswordVerify();
            } catch (error) {
              errorToastUtils.toastIfError(error);
              errorToastUtils.showToastOfError(error);
              return;
            }

            resetToRoute(ERootRoutes.Onboarding, {
              screen: EOnboardingV2Routes.OnboardingV2,
              params: {
                screen: EOnboardingPagesV2.ImportPhraseOrPrivateKey,
                params: {
                  defaultTab:
                    EOnboardingV2ImportPhraseOrPrivateKeyTab.PrivateKey,
                },
              },
            });
          });
        } else if (walletId === WALLET_TYPE_EXTERNAL) {
          navigation.pushModal(EModalRoutes.OnboardingModal, {
            screen: platformEnv.isWebDappMode
              ? EOnboardingPages.ConnectWalletOptions
              : EOnboardingPages.ConnectWalletSelectNetworks,
          });
        }
        return;
      }
      const walletId = inline?.walletId ?? focusedWalletInfo?.wallet.id;
      if (!walletId || !canAddAccount) return;
      return runAddAccountFlowOnce(walletId, async () => {
        inline?.onAddingChange(true);
        let device = focusedWalletInfo?.device;
        let createdId: string | undefined;
        let isNavigationPopped = false;
        const popNavigation = () => {
          if (inline || isNavigationPopped) {
            return;
          }
          isNavigationPopped = true;
          resetAccountManagerStacksModal();
        };

        try {
          const focusedWallet = inline
            ? await serviceAccount.getWallet({ walletId })
            : focusedWalletInfo?.wallet;
          if (
            !focusedWallet ||
            accountUtils.isWalletDeprecatedOrMocked(focusedWallet)
          ) {
            return;
          }
          if (inline && accountUtils.isHwWallet({ walletId })) {
            device = await serviceAccount.getWalletDeviceSafe({
              walletId,
              dbWallet: focusedWallet,
            });
          }
          await serviceAccount.generateWalletsMissingMetaWithUserInteraction({
            walletId,
          });
          const c = await serviceAccount.addHDNextIndexedAccount({
            walletId,
          });
          if (!inline) {
            await actions.current.updateSelectedAccountForHdOrHwAccount({
              num,
              walletId,
              indexedAccountId: c.indexedAccountId,
            });
          }
          const indexedAccount = await serviceAccount.getIndexedAccountSafe({
            id: c.indexedAccountId,
          });
          if (
            !indexedAccount ||
            accountUtils.getWalletIdFromAccountId({
              accountId: indexedAccount.id,
            }) !== walletId
          ) {
            return;
          }
          createdId = indexedAccount.id;
          if (!inline) {
            addBeforeUnloadListener();
            await indexedAccountAddressCreationStateAtom.set({
              walletId,
              indexedAccountId: indexedAccount.id,
            });
            await timerUtils.wait(1500);
            popNavigation();
          }
          const addDefaultNetworkAccounts = async () =>
            actions.current.addDefaultNetworkAccounts({
              wallet: focusedWallet,
              indexedAccount,
              autoHandleExitError: true,
              useAllNetworks: !!inline,
            });
          const result = await addDefaultNetworkAccounts();
          const isQrWallet = accountUtils.isQrWallet({
            walletId,
          });
          const networkId = inline
            ? getNetworkIdsMap().onekeyall
            : activeAccount?.network?.id;
          if (
            isQrWallet &&
            (networkId !== getNetworkIdsMap().onekeyall
              ? result?.failedAccounts?.find(
                  (account) => account.networkId === networkId,
                )
              : result?.failedAccounts?.length)
          ) {
            await createQrWalletAccount({
              walletId,
              networkId: networkId || getNetworkIdsMap().onekeyall,
              indexedAccountId: indexedAccount.id,
            });
            await addDefaultNetworkAccounts();
          }
        } finally {
          if (!inline) resetAddressCreationState();
          try {
            if (device?.connectId) {
              await backgroundApiProxy.serviceHardwareUI.closeHardwareUiStateDialog(
                {
                  connectId: device.connectId,
                  hardClose: true,
                },
              );
            }
            appEventBus.emit(EAppEventBusNames.AccountDataUpdate, undefined);
            popNavigation();
            // An indexed account may already exist even if address creation was cancelled.
            if (createdId) await inline?.onCreated(createdId);
          } finally {
            inline?.onAddingChange(false);
          }
        }
      });
    },
    300,
    {
      leading: true,
      trailing: false,
    },
  );

  return {
    handleAddAccount,
    canAddAccount,
  };
}
