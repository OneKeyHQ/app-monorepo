import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnSelectorRevision } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnSelectorRevision';
import { useVerifiedExternalWalletOwner } from '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import { useEarnAccount } from '@onekeyhq/kit/src/views/Staking/hooks/useEarnAccount';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IToken } from '@onekeyhq/shared/types/token';

import { computeEarnFeeShortfall, isEarnWayShort } from './earnWays.utils';

import type { IEarnWayNeed } from './earnWays.types';

type IFeePayer = {
  accountId: string;
  networkId: string;
  feePayerAddress: string;
};

type IFeeNativeBalance = {
  token: IToken;
  held: string;
  price: number;
  priceCurrency?: string;
  networkName: string;
};

/** The fee payer's native coin, read for the address the fee was estimated with. */
export async function readEarnFeeNativeBalance({
  accountId,
  networkId,
  feePayerAddress,
}: IFeePayer): Promise<IFeeNativeBalance | undefined> {
  const nativeAddress =
    await backgroundApiProxy.serviceToken.getNativeTokenAddress({ networkId });
  const [[item], network] = await Promise.all([
    backgroundApiProxy.serviceToken.fetchTokensDetails({
      accountId,
      networkId,
      expectedAccountAddress: feePayerAddress,
      contractList: [nativeAddress],
      withFrozenBalance: true,
    }),
    backgroundApiProxy.serviceNetwork.getNetworkSafe({ networkId }),
  ]);
  const token = item?.info;
  if (
    !token?.isNative ||
    !token.symbol?.trim() ||
    (token.networkId && token.networkId !== networkId) ||
    (token.accountId && token.accountId !== accountId) ||
    normalizeTaskAccountAddress(networkId, token.address) !==
      normalizeTaskAccountAddress(networkId, nativeAddress) ||
    typeof item.balanceParsed !== 'string' ||
    !new BigNumber(item.balanceParsed).isFinite()
  )
    return undefined;
  return {
    token,
    held: item.balanceParsed,
    price: item.price,
    priceCurrency: item.currency,
    networkName: network?.name || token.networkName || '',
  };
}

export type IEarnFeeShortfall = {
  /** The coin that pays the fee, on the fee's network */
  token: IToken;
  networkId: string;
  networkName: string;
  held: string;
  /** The fee in native units */
  fee: string;
  /** What is missing, rounded up; '0' when the payer covers the fee */
  shortfall: string;
  isShort: boolean;
};

export type IUseEarnFeeShortfallParams = {
  /** The fee payer, on the fee's network */
  accountId: string | undefined;
  networkId: string | undefined;
  /** The address the fee was estimated for */
  feePayerAddress: string | undefined;
  /** estimateFeeResp.feeFiatValue, in the user's currency */
  feeFiatValue: string | undefined;
  /** Native coin the action itself spends on top of the fee */
  reservedNativeAmount?: string;
  /** The estimate's sponsor answer: a sponsored fee is never short */
  isSponsored?: boolean;
  enabled?: boolean;
};

/**
 * Compares the estimated fee with the fee payer's native balance on the fee's
 * network. Only EVM and Solana: a UTXO selection can spend a different
 * balance than the account total.
 */
export function useEarnFeeShortfall({
  accountId,
  networkId,
  feePayerAddress,
  feeFiatValue,
  reservedNativeAmount,
  isSponsored,
  enabled = true,
}: IUseEarnFeeShortfallParams) {
  const { version, isAligned, isCurrent } = useEarnSelectorRevision();
  const isCurrentRef = useRef(isCurrent);
  isCurrentRef.current = isCurrent;
  const owner = useVerifiedExternalWalletOwner(accountId);
  const { earnAccount, isLoading, isError } = useEarnAccount({ networkId });
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const walletId = activeAccount.wallet?.id;
  const isSupportedNetwork = Boolean(
    networkId &&
    (networkUtils.isEvmNetwork({ networkId }) ||
      networkUtils.isSolanaNetworkByNetworkId(networkId)),
  );
  const ready = Boolean(
    enabled &&
    isSupportedNetwork &&
    accountId &&
    networkId &&
    feePayerAddress &&
    isAligned &&
    activeAccount.ready &&
    walletId &&
    selectedAccount.walletId === walletId &&
    !isLoading &&
    !isError &&
    earnAccount?.accountId === accountId &&
    earnAccount.networkId === networkId &&
    earnAccount.walletId === walletId &&
    normalizeTaskAccountAddress(networkId, earnAccount.accountAddress) ===
      normalizeTaskAccountAddress(networkId, feePayerAddress) &&
    owner.isReady,
  );
  // A refresh keeps the last balance of the same payer on screen; any other
  // change drops it.
  const scopeKey = ready
    ? JSON.stringify([
        accountId,
        networkId,
        feePayerAddress,
        walletId,
        version,
        owner.validationRevision,
      ])
    : undefined;
  const [revision, setRevision] = useState(0);
  const [read, setRead] = useState<{
    scopeKey: string;
    balance: IFeeNativeBalance | undefined;
  }>();
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  // One read per payer at a time: a refresh while one runs takes its
  // answer, so a node slower than the polling still lands a balance
  const readingScopeRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!scopeKey || !accountId || !networkId || !feePayerAddress) return;
    if (readingScopeRef.current === scopeKey) return;
    readingScopeRef.current = scopeKey;
    const isScopeCurrent = () => scopeKeyRef.current === scopeKey;
    void readEarnFeeNativeBalance({
      accountId,
      networkId,
      feePayerAddress,
    })
      .then(
        (balance) => {
          if (isScopeCurrent() && isCurrentRef.current())
            setRead({ scopeKey, balance });
        },
        () => {
          // A failed read keeps the payer's last balance: a moment's error
          // must not read as enough to pay the fee
          if (isScopeCurrent())
            setRead((current) =>
              current?.scopeKey === scopeKey
                ? current
                : { scopeKey, balance: undefined },
            );
        },
      )
      .finally(() => {
        if (readingScopeRef.current === scopeKey)
          readingScopeRef.current = undefined;
      });
  }, [accountId, feePayerAddress, networkId, revision, scopeKey]);
  const balance =
    scopeKey && read?.scopeKey === scopeKey ? read.balance : undefined;
  const refresh = useCallback(() => {
    setRevision((current) => current + 1);
  }, []);

  const indexedAccountId =
    earnAccount?.account?.indexedAccountId ?? selectedAccount.indexedAccountId;
  const result = useMemo(() => {
    if (!balance || !accountId || !networkId || !walletId) return undefined;
    const computed = computeEarnFeeShortfall({
      feeFiatValue,
      feeCurrency: currencyInfo.id,
      nativePrice: balance.price,
      nativePriceCurrency: balance.priceCurrency,
      currencyMap,
      held: balance.held,
      reservedNativeAmount,
      decimals: balance.token.decimals,
      isSponsored,
    });
    if (!computed) return undefined;
    const feeShortfall: IEarnFeeShortfall = {
      token: balance.token,
      networkId,
      networkName: balance.networkName,
      held: balance.held,
      fee: computed.fee,
      shortfall: computed.shortfall,
      isShort: isEarnWayShort(computed.shortfall),
    };
    const need: IEarnWayNeed = {
      token: balance.token,
      networkId,
      accountId,
      walletId,
      indexedAccountId,
      amount: computed.shortfall,
      held: balance.held,
      priceUsd: computed.priceUsd,
    };
    return { feeShortfall, need };
  }, [
    accountId,
    balance,
    currencyInfo.id,
    currencyMap,
    feeFiatValue,
    indexedAccountId,
    isSponsored,
    networkId,
    reservedNativeAmount,
    walletId,
  ]);

  return {
    feeShortfall: result?.feeShortfall,
    /** Not sponsored, and the payer holds less than the fee */
    isFeeShort: Boolean(result?.feeShortfall.isShort),
    /** For useEarnWays({ purpose: 'fee' }) */
    need: result?.need,
    /** Reads the balance again, keeping the last one meanwhile */
    refresh,
  };
}
