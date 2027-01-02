import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { blockIfKeylessSunset } from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ITwapTopUpEntry } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/walletActions';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  hasResolvedSwapDepositAccount,
  openSwapDepositEntry,
} from '../utils/swapDepositEntryUtils';

import { resolveSwapNetworkAccount } from './resolveSwapNetworkAccount';
import { getTokenIdentityKey } from './swapStockChannelUtils';

// Returns a stable press handler for the swap deposit entry. The inputs are
// read through a ref at press time, so callers may pass objects rebuilt on
// every balance refresh and inline callbacks without re-rendering the
// memoized action footer. `onClose` runs when the receive modal goes away and
// should reload the balance the user may just have topped up; each surface
// owns that reload (Swap From atom, Stocks balance hook, Pro pay-token sync).
//
// `accountInfo` is the account already resolved for the token's network.
// While that cross-network lookup is still pending the verdict keeps showing
// "Deposit to Trade" (so the button does not flicker), and a tap in that
// window resolves the account from `activeAccount` on demand instead of being
// dropped. One lookup at a time; a result for a token or account that is no
// longer selected is discarded.
function buildSwapDepositSelectionKey({
  token,
  accountInfo,
  activeAccount,
  enabled,
  preserveAccountForNetwork,
}: {
  token?: ISwapToken;
  accountInfo?: IAccountSelectorActiveAccountInfo;
  activeAccount?: IAccountSelectorActiveAccountInfo;
  enabled: boolean;
  preserveAccountForNetwork: boolean;
}) {
  return [
    getTokenIdentityKey(token),
    activeAccount?.wallet?.id,
    activeAccount?.indexedAccount?.id,
    activeAccount?.account?.id,
    activeAccount?.dbAccount?.id,
    preserveAccountForNetwork,
    preserveAccountForNetwork ? accountInfo?.account?.id : undefined,
    enabled,
  ].join('|');
}

export function useSwapDepositEntryPress({
  token,
  accountInfo,
  activeAccount,
  onClose,
  enabled = true,
  preserveAccountForNetwork = false,
  logLowBalance = true,
  twapEntry,
  getStockTopUp,
}: {
  token?: ISwapToken;
  accountInfo?: IAccountSelectorActiveAccountInfo;
  activeAccount?: IAccountSelectorActiveAccountInfo;
  onClose: () => void;
  enabled?: boolean;
  preserveAccountForNetwork?: boolean;
  // Asked when the deposit page opens: a stock buy answers with what the page
  // needs to also offer a swap into the pay token (see useSwapStockTopUp).
  getStockTopUp?: () => IReceiveStockTopUpParams | undefined;
  // Passed through to openSwapDepositEntry; always-visible deposit entries
  // (the Pro panel's Top up chip) set false so they do not count the
  // low-balance funnel event.
  logLowBalance?: boolean;
  twapEntry?: ITwapTopUpEntry;
}) {
  const navigation = useAppNavigation();
  const intl = useIntl();
  const latest = useRef({
    token,
    accountInfo,
    activeAccount,
    onClose,
    enabled,
    preserveAccountForNetwork,
    logLowBalance,
    twapEntry,
    getStockTopUp,
  });
  latest.current = {
    token,
    accountInfo,
    activeAccount,
    onClose,
    enabled,
    preserveAccountForNetwork,
    logLowBalance,
    twapEntry,
    getStockTopUp,
  };
  // Selection key of the in-flight on-demand lookup. One lookup per selection:
  // repeated taps for the same selection dedupe, while a press for a new
  // selection starts its own lookup and the older result is dropped below.
  const resolvingKeyRef = useRef('');
  // Invalidate on selection changes as well as new presses. Returning to A
  // must not revive a pending A press or dedupe a new tap against that lookup.
  const latestRequestIdRef = useRef(0);
  const selectionKey = buildSwapDepositSelectionKey(latest.current);
  const selectionKeyRef = useRef(selectionKey);
  useLayoutEffect(() => {
    if (selectionKeyRef.current !== selectionKey) {
      selectionKeyRef.current = selectionKey;
      latestRequestIdRef.current += 1;
      resolvingKeyRef.current = '';
    }
  }, [selectionKey]);
  // A pending lookup must not open anything after this entry unmounted (the
  // user left the page while the account was resolving).
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  return useCallback(() => {
    void (async () => {
      const pressed = latest.current;
      if (!pressed.enabled) return;
      // A form-scoped source has to settle before offering its Receive
      // address. The ordinary on-demand lookup uses the wallet preference.
      if (
        pressed.preserveAccountForNetwork &&
        !hasResolvedSwapDepositAccount(pressed.token, pressed.accountInfo)
      ) {
        return;
      }
      const pressedKey = buildSwapDepositSelectionKey(pressed);
      if (resolvingKeyRef.current === pressedKey) return;
      const requestId = latestRequestIdRef.current + 1;
      latestRequestIdRef.current = requestId;
      let depositAccountInfo = pressed.accountInfo;
      if (
        !depositAccountInfo?.account &&
        pressed.token?.networkId &&
        pressed.activeAccount
      ) {
        resolvingKeyRef.current = pressedKey;
        try {
          const { account } = await resolveSwapNetworkAccount({
            accountId: pressed.activeAccount.account?.id,
            indexedAccountId: pressed.activeAccount.indexedAccount?.id,
            dbAccount: pressed.activeAccount.dbAccount,
            networkId: pressed.token.networkId,
          });
          depositAccountInfo = account
            ? { ...pressed.activeAccount, account }
            : undefined;
        } catch {
          depositAccountInfo = undefined;
        } finally {
          if (
            requestId === latestRequestIdRef.current &&
            resolvingKeyRef.current === pressedKey
          ) {
            resolvingKeyRef.current = '';
          }
        }
        if (!mountedRef.current) return;
        if (requestId !== latestRequestIdRef.current) return;
        if (buildSwapDepositSelectionKey(latest.current) !== pressedKey) {
          return;
        }
      }
      if (!mountedRef.current) return;
      if (requestId !== latestRequestIdRef.current) return;
      const target = depositAccountInfo ?? pressed.activeAccount;
      const destination = {
        walletId: target?.wallet?.id,
        accountId: target?.account?.id || target?.dbAccount?.id,
        indexedAccountId: target?.indexedAccount?.id,
      };
      if (await blockIfKeylessSunset(destination)) return;
      if (!mountedRef.current || requestId !== latestRequestIdRef.current)
        return;
      if (
        await blockIfWalletLocalSecretEnvelopeUnavailable({
          walletId:
            depositAccountInfo?.wallet?.id ?? pressed.activeAccount?.wallet?.id,
          accountId:
            depositAccountInfo?.dbAccount?.id ??
            depositAccountInfo?.account?.id ??
            pressed.activeAccount?.dbAccount?.id ??
            pressed.activeAccount?.account?.id,
          presentDialog: (show) => {
            if (!mountedRef.current) return;
            if (requestId !== latestRequestIdRef.current) return;
            show();
          },
        })
      ) {
        return;
      }
      if (!mountedRef.current) return;
      if (requestId !== latestRequestIdRef.current) return;
      if (await blockIfKeylessSunset(destination)) return;
      if (!mountedRef.current || requestId !== latestRequestIdRef.current)
        return;
      if (buildSwapDepositSelectionKey(latest.current) !== pressedKey) return;
      const opened = openSwapDepositEntry({
        navigation,
        token: pressed.token,
        accountInfo: depositAccountInfo,
        onClose: latest.current.onClose,
        preserveAccountForNetwork: pressed.preserveAccountForNetwork,
        stockTopUp: latest.current.getStockTopUp?.(),
        logLowBalance: latest.current.logLowBalance,
        twapEntry: pressed.twapEntry,
      });
      // A pressable entry only ends up here without an account when the
      // on-demand lookup above failed (or the token is gone); say so instead of
      // leaving a dead tap.
      if (!opened) {
        Toast.message({
          title: intl.formatMessage({
            id: ETranslations.swap_page_toast_address_generated_fail,
          }),
        });
      }
    })();
  }, [intl, navigation]);
}
