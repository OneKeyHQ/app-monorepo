import { useCallback, useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Keyboard } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { showBalanceDetailsDialog } from '@onekeyhq/kit/src/views/Home/components/BalanceDetailsDialog';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SwapTestIDs } from '../testIDs';
import { isXmrSwapBalanceBelowWalletTotal } from '../utils/xmrSwapExecution';

// Swap shows the spendable XMR balance, which is lower than the wallet total
// while received funds or change are still confirming. Returns the press
// handler for the balance row's info icon while that gap exists, so the user
// can open the same breakdown the wallet shows.
export function useSwapXmrBalanceDetails({
  enabled,
  accountId,
  networkId,
  balance,
}: {
  enabled: boolean;
  accountId?: string;
  networkId?: string;
  // The balance the row shows.
  balance?: string;
}): { onPress: () => void; testID: string } | undefined {
  const intl = useIntl();
  const scope =
    enabled && accountId && networkId ? `${networkId}:${accountId}` : undefined;

  const { result, run } = usePromiseResult(
    async () => {
      if (!scope || !accountId || !networkId) return undefined;
      const walletBalance =
        await backgroundApiProxy.servicePrivacyChain.getLocalWalletAccountBalance(
          { networkId, accountId },
        );
      return { scope, walletTotal: walletBalance?.total };
    },
    [accountId, networkId, scope],
    {
      checkIsFocused: true,
      revalidateOnFocus: true,
      undefinedResultIfError: true,
    },
  );

  useEffect(() => {
    if (!scope) return;
    const onBalanceLanded = (payload: {
      accountId: string;
      networkId: string;
    }) => {
      if (payload.accountId === accountId && payload.networkId === networkId) {
        void run();
      }
    };
    appEventBus.on(EAppEventBusNames.LocalWalletBalanceLanded, onBalanceLanded);
    return () => {
      appEventBus.off(
        EAppEventBusNames.LocalWalletBalanceLanded,
        onBalanceLanded,
      );
    };
  }, [accountId, networkId, run, scope]);

  const onPress = useCallback(() => {
    if (!accountId || !networkId) return;
    void (async () => {
      // The dialog would otherwise open under the amount keyboard.
      if (platformEnv.isNative) await Keyboard.dismissWithDelay(80);
      showBalanceDetailsDialog({
        accountId,
        networkId,
        mergeDeriveAssetsEnabled: false,
        intl,
      });
    })();
  }, [accountId, intl, networkId]);

  // A result for another account or network is not this row's answer.
  const hasUnavailable =
    !!scope &&
    result?.scope === scope &&
    isXmrSwapBalanceBelowWalletTotal({
      walletTotal: result.walletTotal,
      shownBalance: balance,
    });
  return useMemo(
    () =>
      hasUnavailable
        ? { onPress, testID: SwapTestIDs.balanceDetailsButton }
        : undefined,
    [hasUnavailable, onPress],
  );
}
