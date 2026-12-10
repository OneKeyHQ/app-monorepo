import { useCallback, useEffect, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapStockFundingAmount,
  buildSwapStockFundingRoute,
} from '../utils/swapStockFundingEntryUtils';

import { getTokenIdentityKey } from './swapStockChannelUtils';
import { useSwapStockFundingAccount } from './useSwapStockFundedNetworks';

// A press must not hang on a slow lookup; past this the ordinary deposit
// entry opens instead.
const STOCK_FUNDING_SOURCE_WAIT_MS = 3000;

/**
 * Press handler for the "not enough {token}" action of a stock buy. When the
 * account holds a stable coin on another chain it opens the cross-chain swap
 * that tops the pay token up, prefilled, and comes back here once that swap
 * is broadcast. Without such a source, or outside a stock buy, it is the
 * ordinary deposit entry (`onDeposit`).
 *
 * `active` is true while the button actually is that action: the source
 * lookup scans every network's holdings, so it only starts then.
 */
export function useSwapStockFundingEntryPress({
  enabled,
  active,
  payToken,
  amount,
  balance,
  onDeposit,
}: {
  enabled: boolean;
  active: boolean;
  payToken?: ISwapToken;
  amount?: string;
  balance?: string;
  onDeposit: () => void;
}) {
  const navigation = useAppNavigation();
  const account = useSwapStockFundingAccount();
  const latest = useRef({ enabled, payToken, amount, balance, onDeposit });
  latest.current = { enabled, payToken, amount, balance, onDeposit };
  const selectionKey = `${account.accountKey}|${getTokenIdentityKey(payToken)}`;
  const selectionKeyRef = useRef(selectionKey);
  selectionKeyRef.current = selectionKey;
  const resolvingKeyRef = useRef('');
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const canFund = Boolean(
    enabled &&
    payToken &&
    account.accountKey &&
    (account.indexedAccountId || account.otherWalletTypeAccountId),
  );
  // Warm the lookup so the press usually answers at once.
  useEffect(() => {
    if (!canFund || !active || !payToken) return;
    void backgroundApiProxy.serviceSwap
      .getStockFundingFromToken({ stockFunding: account, toToken: payToken })
      .catch(() => undefined);
    // The token is tracked through selectionKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, active, canFund, selectionKey]);

  return useCallback(() => {
    const pressed = latest.current;
    if (!canFund || !pressed.payToken) {
      pressed.onDeposit();
      return;
    }
    const pressedKey = selectionKeyRef.current;
    if (resolvingKeyRef.current === pressedKey) return;
    resolvingKeyRef.current = pressedKey;
    const toToken = pressed.payToken;
    void (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let source: ISwapToken | undefined;
      try {
        source = await Promise.race([
          backgroundApiProxy.serviceSwap.getStockFundingFromToken({
            stockFunding: account,
            toToken,
          }),
          new Promise<undefined>((resolve) => {
            timer = setTimeout(
              () => resolve(undefined),
              STOCK_FUNDING_SOURCE_WAIT_MS,
            );
          }),
        ]);
      } catch {
        source = undefined;
      } finally {
        clearTimeout(timer);
        if (resolvingKeyRef.current === pressedKey) {
          resolvingKeyRef.current = '';
        }
      }
      // The pay token or account changed while the lookup ran: the press
      // belonged to a selection that is gone.
      if (!mountedRef.current || selectionKeyRef.current !== pressedKey) return;
      if (!source) {
        latest.current.onDeposit();
        return;
      }
      navigation.pushModal(
        ...buildSwapStockFundingRoute({
          account,
          token: toToken,
          fromAmount: buildSwapStockFundingAmount({
            amount: latest.current.amount,
            balance: latest.current.balance,
          }),
          closeModalAfterSwapBroadcast: true,
        }),
      );
    })();
  }, [account, canFund, navigation]);
}
