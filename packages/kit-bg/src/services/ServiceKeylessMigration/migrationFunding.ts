import BigNumber from 'bignumber.js';

import { migrationSelfPay } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { promiseAllSettledSlidingWindow } from '@onekeyhq/shared/src/utils/promiseAllSettledSlidingWindow';
import { PROMISE_CONCURRENCY_LIMIT } from '@onekeyhq/shared/src/utils/promiseUtils';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';
import {
  type IKeylessMigrationAssetItem as IAsset,
  type IKeylessMigrationChainPlan as IChain,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';
import type {
  IAccountToken,
  IFetchAccountTokensResp,
  ITokenData,
} from '@onekeyhq/shared/types/token';

import { readEvmFundingBalance } from './evmSweepConfirmation';

import type { MigrationSession } from './migrationSession';
import type { IBackgroundApi } from '../../apis/IBackgroundApi';

export function scanTokenFiat(token: IAccountToken, map: ITokenData['map']) {
  return (
    (token.$key ? map[token.$key] : undefined) ??
    (token.uniqueKey ? map[token.uniqueKey] : undefined) ??
    map[token.address || '']
  );
}

export function getMigrationNativeToken(resp: IFetchAccountTokensResp) {
  const nativeToken = [resp.tokens, resp.smallBalanceTokens]
    .map((group) => group?.data?.find((t) => t.isNative || !t.address))
    .find(Boolean);
  if (!nativeToken) return undefined;
  const tokenMap = { ...resp.smallBalanceTokens?.map, ...resp.tokens?.map };
  return { nativeToken, fiatInfo: scanTokenFiat(nativeToken, tokenMap) };
}

const FUNDING_REFRESH_TIMEOUT_MS = 10_000;

// Evaluate the new selection, including cumulative fees for the same source.
// Quote failures and fully sponsored transfers require no balance request.
export function needsFundingRefresh(chain: IChain, session: MigrationSession) {
  if (chain.unsupportedTarget || !chain.items.length) return false;
  const available = session.available(chain.items[0], chain.nativeBalance);
  let needed = new BigNumber(0);
  for (const item of chain.items) {
    const fee = migrationSelfPay(item);
    if (fee && item.status !== Status.FeeEstimateFailed) {
      if (item.isNative && available.lte(fee)) return true;
      if (!item.isNative) needed = needed.plus(fee);
    }
  }
  return needed.gt(available);
}

async function readFunding(
  api: IBackgroundApi,
  chain: IChain,
  live: MigrationSession,
) {
  const resp = await api.serviceToken.fetchAccountTokens({
    networkId: chain.networkId,
    accountId: chain.sourceAccountId,
    expectedAccountAddress: chain.sourceAddress,
    isManualRefresh: true,
    saveToLocal: false,
    mergeTokens: true,
    flag: 'keyless-migration-gas-topup-refresh',
  });
  const native = getMigrationNativeToken(resp);
  if (!native) return undefined;
  const { nativeToken, fiatInfo } = native;
  const parsed = new BigNumber(fiatInfo?.balanceParsed ?? '');
  if (!parsed.isFinite() || parsed.isNegative()) return undefined;
  const first = chain.items[0];
  const asset: IAsset = {
    id: `${chain.networkId}::${chain.sourceAccountId}::native`,
    networkId: chain.networkId,
    networkName: chain.networkName,
    networkLogoURI: chain.networkLogoURI,
    sourceWalletId: first.sourceWalletId,
    sourceIndexedAccountId: first.sourceIndexedAccountId,
    sourceAccountId: chain.sourceAccountId,
    sourceAccountName: chain.sourceAccountName,
    sourceAddress: chain.sourceAddress,
    tokenAddress: '',
    symbol: nativeToken.symbol || chain.nativeSymbol,
    name: nativeToken.name || chain.networkName,
    logoURI: nativeToken.logoURI,
    decimals: nativeToken.decimals ?? 18,
    balance: String(fiatInfo?.balance ?? parsed.toFixed()),
    balanceParsed: parsed.toFixed(),
    fiatValue: String(fiatInfo?.fiatValue ?? '0'),
    isNative: true,
    isNativeMaxSweep: true,
    status: Status.Ready,
    payer: 'user',
  };
  const debit = live.fundingDebit(first);
  if (debit && networkUtils.isEvmNetwork({ networkId: chain.networkId })) {
    // Sender nonces are sequential. Only a head containing the last debit
    // lets us release the reservations since the previous balance snapshot.
    const confirmed = await readEvmFundingBalance(api, asset, debit.last).catch(
      () => undefined,
    );
    if (!confirmed) {
      // A previously verified, lower balance must not be overwritten by
      // the same stale response if the RPC is temporarily unavailable.
      return debit.amount.isZero() ? undefined : { chain, asset };
    }
    if (confirmed.lt(parsed)) {
      asset.fiatValue = confirmed.times(asset.fiatValue).div(parsed).toFixed();
      asset.balanceParsed = confirmed.toFixed();
      asset.balance = confirmed.shiftedBy(asset.decimals).toFixed();
      return { chain, asset, verifyAgain: true };
    }
  }
  return { chain, asset, verifyAgain: false };
}

// Work on the current pass only. A cancelled or superseded request cannot
// mutate the session, the scan, or the selection of a newer estimate.
export async function refreshMigrationFunding({
  api,
  chains,
  sourceAssets,
  live,
  check,
}: {
  api: IBackgroundApi;
  chains: IChain[];
  sourceAssets: IAsset[];
  live: MigrationSession;
  check: () => void;
}) {
  const results = await promiseAllSettledSlidingWindow(
    chains.map((chain) => async () => {
      check();
      return resolveBeforeTimeout(
        readFunding(api, chain, live),
        FUNDING_REFRESH_TIMEOUT_MS,
      );
    }),
    { concurrency: PROMISE_CONCURRENCY_LIMIT, continueOnError: true },
  );
  check();
  const settled = new Map<string, boolean>();
  for (const result of results.filter((row) => !!row)) {
    const { chain, asset } = result;
    if (result.verifyAgain !== undefined)
      settled.set(chain.groupKey, result.verifyAgain);
    const { balance, balanceParsed, fiatValue } = asset;
    const amounts = { balance, balanceParsed, fiatValue };
    const index = sourceAssets.findIndex(
      (row) =>
        row.isNative &&
        row.networkId === chain.networkId &&
        row.sourceAccountId === chain.sourceAccountId &&
        row.sourceAddress === chain.sourceAddress,
    );
    if (index >= 0)
      sourceAssets[index] = { ...sourceAssets[index], ...amounts };
    else if (balanceParsed !== '0') sourceAssets.push(asset);
    chain.nativeBalance = balanceParsed;
    chain.nativeSymbol ||= asset.symbol;
    // Funds added for fees never become an additional selected transfer.
    const selectedNative = chain.items.find((row) => row.isNative);
    if (selectedNative) Object.assign(selectedNative, amounts);
  }
  return settled;
}
