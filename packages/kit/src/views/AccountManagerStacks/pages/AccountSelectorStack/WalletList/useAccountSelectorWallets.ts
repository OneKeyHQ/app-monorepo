import { useEffect, useState } from 'react';

import { debounce, noop } from 'lodash';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { useAccountSelectorStatusAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { BOT_WALLET_STATUS_DEACTIVATED } from '@onekeyhq/shared/src/consts/dbConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { swrKeys } from '@onekeyhq/shared/src/utils/swrCacheUtils';

import { buildGroupedAccountSelectorWallets } from './walletListUtils';

import type { IAccountSelectorWalletInfo } from '../../../type';

// The wallets an account selector lists: standard wallets with their hidden
// and bot wallets nested, kept fresh while the selector is mounted.
export function useAccountSelectorWallets({
  hideNonBackedUpWallet,
}: {
  hideNonBackedUpWallet?: boolean;
} = {}) {
  const { serviceAccount } = backgroundApiProxy;

  const [layoutRefreshTS, setLayoutRefreshTS] = useState(0);
  useEffect(() => {
    const fn = debounce(
      () => {
        setLayoutRefreshTS((ts) => ts + 1);
      },
      600,
      {
        leading: false,
        trailing: true,
      },
    );
    appEventBus.on(EAppEventBusNames.HardwareDeviceStateUpdate, fn);
    appEventBus.on(EAppEventBusNames.HardwareFeaturesUpdate, fn);
    return () => {
      appEventBus.off(EAppEventBusNames.HardwareDeviceStateUpdate, fn);
      appEventBus.off(EAppEventBusNames.HardwareFeaturesUpdate, fn);
    };
  }, []);
  const [accountSelectorStatus] = useAccountSelectorStatusAtom();
  const reloadWalletsHook = `${layoutRefreshTS}-${
    accountSelectorStatus?.passphraseProtectionChangedAt ?? 0
  }`;

  // Sidebar SWR cache. Invalidation is handled outside this hook:
  //   - Wallet/Account CRUD funnels through WalletUpdate / AccountUpdate
  //     (see ServiceAccount emits) — listeners below call reloadWallets,
  //     which runs the fetcher and overwrites this slot via usePromiseResult.
  //   - OneKey state / third-party features / passphrase toggle flow through
  //     reloadWalletsHook -> useEffect refetch -> same overwrite path.
  //   - Bulk wipes (ServiceApp.resetApp, ServiceE2E.clearWalletsAndAccounts)
  //     clear the cold-start cache in the bg service before emitting the
  //     wipe event, so this hook reads an empty MMKV on next mount.
  const walletsSwrKey = swrKeys.walletListSideBar({ hideNonBackedUpWallet });

  const {
    result: walletsResult,
    setResult,
    run: reloadWallets,
  } = usePromiseResult<
    | {
        wallets: IAccountSelectorWalletInfo[];
      }
    | undefined
  >(
    async () => {
      noop(reloadWalletsHook);
      defaultLogger.accountSelector.perf.buildWalletListSideBarData();
      const r = await serviceAccount.getWallets({
        nestedHiddenWallets: true,
        ignoreEmptySingletonWalletAccounts: true,
        ignoreNonBackedUpWallets: hideNonBackedUpWallet,
      });

      const botWalletEntries = await Promise.all(
        r.wallets.map(async (wallet) => {
          const isBotWallet = accountUtils.isBotWallet({ walletId: wallet.id });
          if (!isBotWallet) {
            return {
              wallet,
              isBotWallet,
              isBotDeactivated: false,
            };
          }

          const meta =
            await backgroundApiProxy.serviceAccount.getBotWalletMetadata(
              wallet.id,
            );
          if (!meta?.visible) {
            return null;
          }

          return {
            wallet,
            isBotWallet,
            isBotDeactivated: meta.status === BOT_WALLET_STATUS_DEACTIVATED,
          };
        }),
      );

      const filteredWalletEntries = botWalletEntries.filter(
        (
          entry,
        ): entry is {
          wallet: IDBWallet;
          isBotWallet: boolean;
          isBotDeactivated: boolean;
        } => Boolean(entry),
      );

      const wallets = buildGroupedAccountSelectorWallets(filteredWalletEntries);

      return {
        wallets,
      };
    },
    [serviceAccount, hideNonBackedUpWallet, reloadWalletsHook],
    {
      checkIsFocused: false,
      swrKey: walletsSwrKey,
    },
  );

  useEffect(() => {
    const fn = async () => {
      await reloadWallets();
    };
    appEventBus.on(EAppEventBusNames.WalletUpdate, fn);
    appEventBus.on(EAppEventBusNames.AccountUpdate, fn);
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, fn);
      appEventBus.off(EAppEventBusNames.AccountUpdate, fn);
    };
  }, [reloadWallets]);

  return {
    // Undefined until the first load (or its cached copy) is in.
    walletsResult,
    setResult,
    // Changes whenever hardware state or passphrase protection may have
    // changed what a wallet row shows.
    reloadWalletsHook,
  };
}
