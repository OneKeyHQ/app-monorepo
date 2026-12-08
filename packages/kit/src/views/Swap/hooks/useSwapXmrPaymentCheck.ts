import { useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { XMR_DECIMALS } from '@onekeyhq/shared/src/config/xmr';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { readXmrSwapInputAmountAtomic } from '../utils/xmrSwapExecution';

export type IXmrSwapPaymentStatus =
  | 'checking'
  | 'sufficient'
  | 'insufficient'
  | 'unavailable';

export function useSwapXmrPaymentCheck({
  networkId,
  accountId,
  fromAddress,
  amount,
  balance,
}: {
  networkId?: string;
  accountId?: string;
  fromAddress?: string;
  amount?: string;
  balance?: string;
}) {
  const amountAtomic = readXmrSwapInputAmountAtomic(amount);
  const [retryCount, setRetryCount] = useState(0);
  // When the payment exhausts the verified balance, no fee estimate is needed.
  const scope = useMemo(() => {
    const balanceAtomic = new BigNumber(balance ?? NaN).shiftedBy(XMR_DECIMALS);
    if (
      !networkId ||
      !accountId ||
      !fromAddress ||
      !amountAtomic ||
      !balanceAtomic.gt(amountAtomic)
    )
      return undefined;
    return { networkId, accountId, fromAddress, amountAtomic };
  }, [accountId, amountAtomic, balance, fromAddress, networkId]);
  const { result } = usePromiseResult(
    async () => {
      if (!scope) return undefined;
      let status: IXmrSwapPaymentStatus;
      try {
        await backgroundApiProxy.serviceSwap.checkXmrSwapPaymentWithFee(scope);
        status = 'sufficient';
      } catch (error) {
        status =
          typeof error === 'object' &&
          error !== null &&
          'key' in error &&
          error.key === ETranslations.send_error_insufficient_balance
            ? 'insufficient'
            : 'unavailable';
      }
      return { scope, retryCount, status };
    },
    [scope, retryCount],
    // The form clears the scope on blur or lock.
    { debounced: 350, checkIsFocused: false, resumeOnEffectReconnect: true },
  );
  const currentStatus =
    result?.retryCount === retryCount && result.scope === scope
      ? result.status
      : undefined;
  const status: IXmrSwapPaymentStatus | undefined = scope
    ? (currentStatus ?? 'checking')
    : undefined;
  const retry = useCallback(() => {
    if (status === 'insufficient') {
      setRetryCount((count) => count + 1);
    }
  }, [status]);
  return { status, retry };
}
