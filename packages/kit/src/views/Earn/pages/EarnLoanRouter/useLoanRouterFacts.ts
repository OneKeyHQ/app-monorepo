import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { shouldInvalidateAccountScopedData } from '@onekeyhq/kit/src/utils/accountUpdate';
import {
  canConvertFiat,
  convertFiat,
} from '@onekeyhq/kit/src/utils/fiatConvert';
import { isTaskAccountCurrent } from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';
import {
  currencyPersistAtom,
  settingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkWrappedTokenPair } from '@onekeyhq/shared/src/utils/tokenUtils';
import { EBorrowProviderEnum } from '@onekeyhq/shared/types/staking';

import { getBorrowBalanceRawAmount } from '../../../Borrow/components/borrowBalance.utils';
import { shouldUseAaveNativeGateway } from '../../../Borrow/components/borrowNativeReserve.utils';
import { isBorrowAssetVisible } from '../../../Borrow/components/collateralControls.utils';
import {
  countsAsLoanCollateral,
  isSameLoanAsset,
  readLoanHealth,
  summarizeLoanPosition,
  summarizeLoanPositionYield,
  toLtvFraction,
} from '../../components/desktopHome/earnDesktopHome.utils';
import { useEarnSelectorRevision } from '../../hooks/useEarnSelectorRevision';
import { parseFormattedLiquidityValue } from '../../utils/availableAssetsUtils';

import {
  getLoanRouteMetrics,
  isSameReserve,
  parseLoanFigure,
} from './loanRouter.utils';
import { isAaveWrappedNativeCollateralRoute } from './loanWrappedFunding';

import type { ILoanRoute, ILoanRouteFacts } from './loanRouter.utils';

// A market's figures move slowly; the position after a supply or a loan is
// read again by the run itself
const FACTS_POLLING_INTERVAL = 30_000;

const toNumber = (value?: string | number) => {
  const parsed = new BigNumber(value ?? 0);
  return parsed.isFinite() ? parsed.toNumber() : 0;
};

export type ILoanRouterAccount = {
  accountId: string;
  indexedAccountId?: string;
};

/** The account the app shows, as the DeFi home reads it for the Loans list */
export function useLoanRouterAccount(): ILoanRouterAccount {
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const {
    activeAccount: { indexedAccount },
  } = useActiveAccount({ num: 0 });
  const accountId = selectedAccount.othersWalletAccountId || '';
  const indexedAccountId =
    selectedAccount.indexedAccountId || indexedAccount?.id;
  return useMemo(
    () => ({ accountId, indexedAccountId }),
    [accountId, indexedAccountId],
  );
}

/** The account to send from on a network, if the wallet has one there */
export async function getLoanNetworkAccountId({
  account,
  networkId,
}: {
  account: ILoanRouterAccount;
  networkId: string;
}) {
  const resolved = await getLoanNetworkAccount({ account, networkId }).catch(
    () => undefined,
  );
  return resolved?.accountId || undefined;
}

async function getLoanNetworkAccount({
  account,
  networkId,
}: {
  account: ILoanRouterAccount;
  networkId: string;
}) {
  if (!account.accountId && !account.indexedAccountId) {
    return undefined;
  }
  return backgroundApiProxy.serviceStaking.getEarnAccount({
    accountId: account.accountId,
    networkId,
    indexedAccountId: account.indexedAccountId,
  });
}

// getEarnAccount can return null for both a missing address and a failed
// read. Only offer a wallet action when the stored account confirms it.
async function readMarketAccount(
  account: ILoanRouterAccount,
  networkId: string,
): Promise<
  | Pick<
      ILoanRouteFacts,
      'hasAccount' | 'createAddress' | 'networkAccountId' | 'accountAddress'
    >
  | undefined
> {
  const { accountId, indexedAccountId } = account;
  // Guests can preview the public market until they connect a wallet.
  if (!accountId && !indexedAccountId) return { hasAccount: true };
  const resolved = await getLoanNetworkAccount({ account, networkId });
  if (resolved !== null) {
    if (!resolved?.accountId || !resolved.accountAddress) return undefined;
    return {
      hasAccount: true,
      networkAccountId: resolved.accountId,
      accountAddress: resolved.accountAddress,
    };
  }
  const { serviceAccount, serviceNetwork } = backgroundApiProxy;
  if (accountId) {
    const stored = await serviceAccount.getDBAccount({ accountId });
    return stored.id === accountId &&
      !accountUtils.isAccountCompatibleWithNetwork({
        account: stored,
        networkId,
      })
      ? { hasAccount: false }
      : undefined;
  }
  if (!indexedAccountId) return undefined;
  const { walletId } = accountUtils.parseIndexedAccountId({ indexedAccountId });
  if (!accountUtils.isIndexedAccountWallet({ walletId })) return undefined;
  const [deriveType, wallet] = await Promise.all([
    serviceNetwork.getGlobalDeriveTypeOfNetwork({ networkId }),
    serviceAccount.getWallet({ walletId }),
  ]);
  if (
    wallet?.id !== walletId ||
    accountUtils.isWalletDeprecatedOrMocked(wallet)
  ) {
    return undefined;
  }
  const target = { indexedAccountId, networkId, deriveType };
  const id = await serviceAccount.getDbAccountIdFromIndexedAccountId(target);
  const { accounts } = await serviceAccount.getAllAccounts({ ids: [id] });
  if (accounts.some((entry) => entry.id === id)) return undefined;
  if (
    accountUtils.isHwOrQrWallet({ walletId }) &&
    (await serviceAccount.checkAccountNetworkNotSupported({
      walletId,
      activeNetworkId: networkId,
    }))
  ) {
    return { hasAccount: false };
  }
  if (accountUtils.isQrWallet({ walletId })) {
    const settings = await serviceNetwork.getVaultSettings({ networkId });
    if (!settings.qrAccountEnabled) return { hasAccount: false };
  }
  return { hasAccount: false, createAddress: { walletId, ...target } };
}

export type ILoanRoutePosition = Omit<
  Pick<
    ILoanRouteFacts,
    | 'weightedCollateral'
    | 'debt'
    | 'collateralValue'
    | 'debtValue'
    | 'collateralSupplied'
    | 'collateralWeighted'
    | 'borrowableNow'
    | 'borrowPower'
    | 'collateralAssets'
    | 'debtAssets'
    | 'positionNetValue'
    | 'positionAnnualNet'
    | 'canBorrowHere'
    | 'walletBalance'
    | 'wrappedWalletBalance'
    | 'healthFactorDetail'
    | 'collateralOff'
  >,
  'collateralSupplied'
> & { collateralSupplied: string };

type IMarketParams = {
  provider: string;
  networkId: string;
  marketAddress: string;
};

type IPositionParams = IMarketParams & {
  accountId: string;
  expectedAccountAddress?: string;
};

const readMarketPosition = (params: IPositionParams) =>
  // The health factor alongside, so a position's figure is the server's
  Promise.all([
    backgroundApiProxy.serviceStaking
      .getBorrowReserves(params)
      .catch((error: unknown) => {
        defaultLogger.staking.page.workflowDiagnostic(
          {
            flow: 'borrow',
            step: 'readLoanMarketPosition',
            reason: 'reserveReadFailed',
            networkId: params.networkId,
          },
          error,
        );
        return undefined;
      }),
    backgroundApiProxy.serviceStaking
      .getBorrowHealthFactor(params)
      .catch(() => undefined),
  ]);

async function readUsdRate() {
  const { currencyInfo } = await settingsPersistAtom.get();
  if (currencyInfo.id === USD_CURRENCY_ID) return '1';
  const { currencyMap } = await currencyPersistAtom.get();
  const conversion = {
    sourceCurrency: USD_CURRENCY_ID,
    targetCurrency: currencyInfo.id,
    currencyMap,
  };
  return canConvertFiat(conversion)
    ? convertFiat({ ...conversion, value: '1' })
    : undefined;
}

function readRiskDecimal(raw: unknown) {
  if (
    typeof raw !== 'string' ||
    !/^-?\d+(?:\.\d+)?(?:e[+-]?\d{1,3})?$/i.test(raw)
  ) {
    return undefined;
  }
  const value = new BigNumber(raw);
  const numeric = value.toNumber();
  return Number.isFinite(numeric) && (numeric !== 0 || value.isZero())
    ? value
    : undefined;
}

/**
 * One read of every route's figures asks each thing once: a kind of token
 * on either side lists many pairs in the same markets, which share the
 * account's position there, their reserves and the network's account
 */
export function createLoanReads() {
  const kept = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, read: () => Promise<T>): Promise<T> => {
    let promise = kept.get(key) as Promise<T> | undefined;
    if (!promise) {
      promise = read();
      kept.set(key, promise);
    }
    return promise;
  };
  const marketKey = (params: IMarketParams) =>
    `${params.provider}|${params.networkId}|${params.marketAddress}`;
  return {
    usdRate: () => once('usdRate', readUsdRate),
    networkAccount: (account: ILoanRouterAccount, networkId: string) =>
      once(`account|${networkId}`, () =>
        readMarketAccount(account, networkId).catch(() => undefined),
      ),
    reserveDetails: (
      params: IMarketParams & {
        reserveAddress: string;
        accountId?: string;
        expectedAccountAddress?: string;
      },
    ) =>
      once(
        `reserve|${marketKey(params)}|${params.reserveAddress}|${params.accountId ?? ''}|${params.expectedAccountAddress ?? ''}`,
        () =>
          backgroundApiProxy.serviceStaking
            .getBorrowReserveDetails(params)
            .catch(() => undefined),
      ),
    position: (params: IPositionParams) =>
      once(
        `position|${marketKey(params)}|${params.accountId}|${params.expectedAccountAddress ?? ''}`,
        () => readMarketPosition(params),
      ),
    eModeStatus: (params: IPositionParams) =>
      once(
        `eMode|${marketKey(params)}|${params.accountId}|${params.expectedAccountAddress ?? ''}`,
        () =>
          backgroundApiProxy.serviceStaking
            .getBorrowEModeStatus(params)
            .catch(() => undefined),
      ),
  };
}

export type ILoanReads = ReturnType<typeof createLoanReads>;

/** The account's position in the route's market, from its reserve lists */
export async function readLoanRoutePosition({
  route,
  networkAccountId,
  expectedAccountAddress,
  reads,
}: {
  route: ILoanRoute;
  networkAccountId: string;
  expectedAccountAddress?: string;
  // Shared with the other routes read at the same time
  reads?: ILoanReads;
}): Promise<ILoanRoutePosition | undefined> {
  const { market } = route;
  const marketParams = {
    provider: market.provider,
    networkId: market.networkId,
    marketAddress: market.marketAddress,
    accountId: networkAccountId,
    ...(expectedAccountAddress ? { expectedAccountAddress } : {}),
  };
  const [reserves, healthFactor] = reads
    ? await reads.position(marketParams)
    : await readMarketPosition(marketParams);
  if (
    !reserves ||
    reserves.supplied?.hasDroppedAssets ||
    reserves.borrowed?.hasDroppedAssets
  ) {
    return undefined;
  }
  const collateralKey = {
    reserveAddress: route.collateral.reserveAddress,
    symbol: route.collateral.symbol,
  };
  const isAaveWrappedNative = isAaveWrappedNativeCollateralRoute(route);
  const suppliedAssets = reserves.supplied?.assets ?? [];
  const hasExactCollateralSupplied = suppliedAssets.some((asset) =>
    isSameReserve(
      { reserveAddress: asset.reserveAddress, symbol: asset.token.symbol },
      collateralKey,
      market.networkId,
    ),
  );
  const borrowKey = {
    reserveAddress: route.borrow.reserveAddress,
    symbol: route.borrow.symbol,
  };
  let weightedCollateral = 0;
  let collateralSupplied = new BigNumber(0);
  let invalidCollateralAmount = false;
  let collateralWeighted = 0;
  let collateralOff: true | undefined;
  suppliedAssets.forEach((asset) => {
    const value = toNumber(asset.suppliedAmount?.fiatValue);
    // Off as collateral (a switch, or an asset that never counts)
    const weighted = countsAsLoanCollateral(asset)
      ? value * toLtvFraction(asset.liquidationLtv)
      : 0;
    weightedCollateral += weighted;
    if (
      isSameReserve(
        { reserveAddress: asset.reserveAddress, symbol: asset.token.symbol },
        collateralKey,
        market.networkId,
      ) ||
      (isAaveWrappedNative &&
        !hasExactCollateralSupplied &&
        asset.reserveAddress === '' &&
        !asset.token.address &&
        isSameLoanAsset(asset.token.symbol, route.collateral.symbol))
    ) {
      const supplied = new BigNumber(
        getBorrowBalanceRawAmount(asset.suppliedAmount) ?? '',
      );
      if (!supplied.isFinite() || supplied.isNegative()) {
        invalidCollateralAmount = true;
      } else {
        collateralSupplied = collateralSupplied.plus(supplied);
        if (supplied.gt(0) && asset.usageAsCollateral === false) {
          collateralOff = true;
        }
      }
      collateralWeighted += weighted;
    }
  });
  if (invalidCollateralAmount) return undefined;
  const borrowed = reserves.borrowed?.assets ?? [];
  const debt = borrowed.reduce(
    (sum, asset) =>
      sum +
      toNumber(asset.borrowedAmount?.fiatValue) *
        (toNumber(asset.borrowFactor) || 1),
    0,
  );
  const { collateralValue, collateralAssets, debtValue, debtAssets } =
    summarizeLoanPosition(reserves);
  const { netValue: positionNetValue, annualNet: positionAnnualNet } =
    summarizeLoanPositionYield(reserves);
  // With an account the list holds only what it can borrow here: Aave's
  // E-Mode leaves out the assets outside its category
  const lent = (reserves.borrow?.assets ?? []).find(
    (asset) =>
      isBorrowAssetVisible(asset) &&
      isSameReserve(
        { reserveAddress: asset.reserveAddress, symbol: asset.token.symbol },
        borrowKey,
        market.networkId,
      ),
  );
  const supplyAssets = reserves.supply?.assets ?? [];
  const held = supplyAssets.find((asset) =>
    isSameReserve(
      { reserveAddress: asset.reserveAddress, symbol: asset.token.symbol },
      collateralKey,
      market.networkId,
    ),
  );
  let wrapped: typeof supplyAssets = [];
  if (
    !route.collateral.address &&
    shouldUseAaveNativeGateway({
      networkId: market.networkId,
      providerName: market.provider,
      reserveAddress: route.collateral.reserveAddress,
    })
  ) {
    wrapped = supplyAssets.filter(
      ({ token, reserveAddress }) =>
        token.address.toLowerCase() === reserveAddress.toLowerCase() &&
        token.decimals === route.collateral.decimals &&
        checkWrappedTokenPair({
          fromToken: {
            networkId: market.networkId,
            contractAddress: token.address,
            isNative: false,
          },
          toToken: {
            networkId: market.networkId,
            contractAddress: '',
            isNative: true,
          },
        }),
    );
  } else if (isAaveWrappedNative) {
    wrapped = supplyAssets.filter(
      ({ token, reserveAddress }) =>
        reserveAddress === '' &&
        token.address === '' &&
        token.decimals === route.collateral.decimals &&
        isSameLoanAsset(token.symbol, route.collateral.symbol),
    );
  }
  const wrappedAsset = wrapped.length === 1 ? wrapped[0] : undefined;
  const wrappedAmount = new BigNumber(
    getBorrowBalanceRawAmount(wrappedAsset?.walletBalance) ?? '',
  );
  const { netBorrowPowerUsd, bufferRatio } = reserves.borrow ?? {};
  let borrowPower: ILoanRoutePosition['borrowPower'];
  if (netBorrowPowerUsd !== undefined || bufferRatio !== undefined) {
    const rate = await (reads?.usdRate() ?? readUsdRate());
    const net = readRiskDecimal(netBorrowPowerUsd);
    const buffer = readRiskDecimal(bufferRatio);
    const factor = readRiskDecimal(
      lent?.borrowFactor ?? String(route.borrow.borrowFactor),
    );
    const limit = readRiskDecimal(held?.maxLtv);
    const accountLtv =
      limit?.gte(0) && limit.lte(100)
        ? limit.shiftedBy(-2).toNumber()
        : undefined;
    borrowPower = {
      netFiat: net && rate ? net.times(rate).toFixed() : undefined,
      bufferRatio:
        buffer?.gte(0) && buffer.lt(1) ? buffer.toFixed() : undefined,
      borrowFactor: factor?.gt(0) ? factor.toNumber() : undefined,
      // available.amount can be rounded for display. With no raw balance,
      // keep the server's fiatValue as the current limit.
      availableTokens: getBorrowBalanceRawAmount({
        number: lent?.available?.number,
      }),
      maxLtv: held?.canBeCollateral === false ? 0 : accountLtv,
    };
    if (held?.maxLtv !== undefined && borrowPower.maxLtv === undefined) {
      borrowPower.maxLtv = null;
    }
  }
  return {
    weightedCollateral,
    debt,
    collateralValue,
    debtValue,
    collateralSupplied: collateralSupplied.toFixed(),
    collateralWeighted,
    borrowableNow: toNumber(lent?.available?.fiatValue),
    borrowPower,
    collateralAssets,
    debtAssets,
    positionNetValue,
    positionAnnualNet,
    canBorrowHere: Boolean(lent),
    walletBalance: getBorrowBalanceRawAmount(held?.walletBalance),
    wrappedWalletBalance:
      wrappedAsset && wrappedAmount.isFinite() && !wrappedAmount.isNegative()
        ? {
            address: wrappedAsset.token.address,
            amount: wrappedAmount.toFixed(),
          }
        : undefined,
    healthFactorDetail:
      debtValue > 0 ? readLoanHealth(healthFactor).detail : undefined,
    collateralOff,
  };
}

function readRiskFraction(text?: string) {
  const value = parseLoanFigure(text);
  return value !== undefined && value >= 0 && value <= 100
    ? value / 100
    : undefined;
}

async function readLoanRisk({
  route,
  reads,
  accountId,
  expectedAccountAddress,
}: {
  route: ILoanRoute;
  reads: ILoanReads;
  accountId?: string;
  expectedAccountAddress?: string;
}) {
  const { networkId, provider, marketAddress } = route.market;
  const params = {
    networkId,
    provider,
    marketAddress,
    ...(accountId ? { accountId, expectedAccountAddress } : {}),
  };
  const [collateral, borrowed] = await Promise.all([
    reads.reserveDetails({
      ...params,
      reserveAddress: route.collateral.reserveAddress,
    }),
    reads.reserveDetails({
      ...params,
      reserveAddress: route.borrow.reserveAddress,
    }),
  ]);
  const supply = collateral?.supply;
  // Aave supplies unrounded USD prices alongside the localized display text.
  const rate =
    collateral?.oraclePriceUsd || borrowed?.oraclePriceUsd
      ? await reads.usdRate()
      : undefined;
  const price = (detail?: typeof collateral) => {
    if (detail?.oraclePriceUsd === undefined)
      return parseLoanFigure(detail?.oraclePrice);
    const usd = readRiskDecimal(detail.oraclePriceUsd);
    return rate && usd?.gt(0) ? usd.times(rate).toNumber() : undefined;
  };
  const liquidity = parseFormattedLiquidityValue(borrowed?.liquidity);
  return {
    collateralPrice: price(collateral),
    borrowPrice: price(borrowed),
    maxLtv:
      supply?.canBeCollateral === false
        ? 0
        : readRiskFraction(supply?.maxLtv?.text?.text),
    liquidationLtv:
      supply?.canBeCollateral === false
        ? 0
        : readRiskFraction(supply?.liquidationLtv?.text?.text),
    liquidity:
      liquidity > 0 || parseLoanFigure(borrowed?.liquidity) === 0
        ? liquidity
        : undefined,
  };
}

export async function canSupplyForLoan({
  route,
  reads,
  accountId,
  expectedAccountAddress,
  position,
  collateralAmount,
  borrowAmount,
}: {
  route: ILoanRoute;
  reads: ILoanReads;
  accountId: string;
  expectedAccountAddress: string;
  position: ILoanRoutePosition;
  collateralAmount: string;
  borrowAmount: string;
}) {
  const risk = await readLoanRisk({
    route,
    accountId,
    expectedAccountAddress,
    reads,
  });
  const metrics = getLoanRouteMetrics({
    route,
    collateralAmount,
    borrowAmount,
    facts: {
      ...position,
      ...risk,
      hasAccount: true,
      collateralSupplied: toNumber(position.collateralSupplied),
    },
  });
  return !metrics.block;
}

export async function readRouteFacts({
  route,
  account,
  reads,
}: {
  route: ILoanRoute;
  account: ILoanRouterAccount;
  reads: ILoanReads;
}): Promise<ILoanRouteFacts | undefined> {
  const { market } = route;
  const marketParams = {
    provider: market.provider,
    networkId: market.networkId,
    marketAddress: market.marketAddress,
  };
  const networkAccount = await reads.networkAccount(account, market.networkId);
  if (!networkAccount) return undefined;
  const { networkAccountId, accountAddress } = networkAccount;
  const [risk, position] = await Promise.all([
    readLoanRisk({
      route,
      reads,
      accountId: networkAccountId,
      expectedAccountAddress: accountAddress,
    }),
    networkAccountId
      ? readLoanRoutePosition({
          route,
          networkAccountId,
          expectedAccountAddress: accountAddress,
          reads,
        })
      : undefined,
  ]);
  // A failed position read is not an empty position. Leave only this route
  // unavailable so other markets can still be selected and retried.
  if (networkAccountId && !position) return undefined;
  // Aave names the E-Mode that keeps the loan out
  let eModeLabel: string | undefined;
  if (
    networkAccountId &&
    position &&
    !position.canBorrowHere &&
    market.provider.toLowerCase() === EBorrowProviderEnum.Aave
  ) {
    const status = await reads.eModeStatus({
      ...marketParams,
      accountId: networkAccountId,
      expectedAccountAddress: accountAddress,
    });
    if (status?.eModeId) {
      eModeLabel = status.categories.find(
        (category) => category.eModeId === status.eModeId,
      )?.label;
    }
  }
  if (networkAccountId && accountAddress) {
    const matches = await isTaskAccountCurrent({
      accountId: networkAccountId,
      networkId: market.networkId,
      accountAddress,
    }).catch(() => false);
    if (!matches) return undefined;
  }
  return {
    ...networkAccount,
    ...risk,
    weightedCollateral: position?.weightedCollateral ?? 0,
    debt: position?.debt ?? 0,
    collateralValue: position?.collateralValue ?? 0,
    debtValue: position?.debtValue ?? 0,
    collateralSupplied: toNumber(position?.collateralSupplied),
    collateralWeighted: position?.collateralWeighted ?? 0,
    borrowableNow: position?.borrowableNow ?? 0,
    borrowPower: position?.borrowPower,
    collateralAssets: position?.collateralAssets ?? [],
    debtAssets: position?.debtAssets ?? [],
    positionNetValue: position?.positionNetValue ?? 0,
    positionAnnualNet: position?.positionAnnualNet ?? 0,
    // Without the account's list there is no telling: the server decides
    canBorrowHere: position ? position.canBorrowHere : true,
    walletBalance: position?.walletBalance,
    wrappedWalletBalance: position?.wrappedWalletBalance,
    healthFactorDetail: position?.healthFactorDetail,
    collateralOff: position?.collateralOff,
    eModeLabel,
  };
}

/**
 * Each route's figures for the account: prices, the collateral's Max LTV,
 * what the market has left to lend, and the account's position there. A
 * route keeps its last answer while the next one is read
 */
export function useLoanRouterFacts({
  routes,
  currencyId,
}: {
  routes: ILoanRoute[];
  currencyId?: string;
}) {
  const account = useLoanRouterAccount();
  const {
    version: selectorVersion,
    isAligned: isSelectorAligned,
    isCurrent: isSelectorCurrent,
  } = useEarnSelectorRevision();
  const [accountRevision, setAccountRevision] = useState(0);
  const accountRevisionRef = useRef(0);
  useEffect(() => {
    setAccountRevision(accountRevisionRef.current);
    const onAccountUpdate = (payload: unknown) => {
      if (!shouldInvalidateAccountScopedData(payload)) return;
      accountRevisionRef.current += 1;
      setAccountRevision(accountRevisionRef.current);
    };
    appEventBus.on(EAppEventBusNames.AccountUpdate, onAccountUpdate);
    return () => {
      accountRevisionRef.current += 1;
      appEventBus.off(EAppEventBusNames.AccountUpdate, onAccountUpdate);
    };
  }, []);
  const routesKey = routes.map((route) => route.key).join(',');
  const ownerScope = JSON.stringify([
    account.accountId,
    account.indexedAccountId,
  ]);
  // Each change retires earlier snapshots, including a return to the same
  // currency while another request is still pending.
  const scope = useMemo(
    () => ({ account, accountRevision, selectorVersion, currencyId }),
    [account, accountRevision, selectorVersion, currencyId],
  );
  const lastRef = useRef<{
    scope: typeof scope;
    byRoute: Map<string, ILoanRouteFacts>;
  }>({ scope, byRoute: new Map() });
  const trackingRef = useRef<{
    scope: string;
    byRoute: Map<string, ILoanRouteFacts>;
  }>({
    scope: ownerScope,
    byRoute: new Map(),
  });
  const requestRevisionRef = useRef(0);
  if (lastRef.current.scope !== scope) {
    lastRef.current = { scope, byRoute: new Map() };
  }
  if (trackingRef.current.scope !== ownerScope) {
    trackingRef.current = { scope: ownerScope, byRoute: new Map() };
  }

  const { result, isLoading, run, setStopPolling } = usePromiseResult(
    async () => {
      requestRevisionRef.current += 1;
      const requestRevision = requestRevisionRef.current;
      const reads = createLoanReads();
      const entries = await Promise.all(
        routes.map(
          async (route) =>
            [
              route.key,
              await readRouteFacts({ route, account, reads }),
            ] as const,
        ),
      );
      const byRoute = new Map<string, ILoanRouteFacts>();
      const failedRoutes = new Set<string>();
      entries.forEach(([key, facts]) => {
        if (facts) byRoute.set(key, facts);
        else failedRoutes.add(key);
      });
      return { scope, routesKey, byRoute, failedRoutes, requestRevision };
    },
    // routesKey stands in for the routes, rebuilt on every market poll
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routesKey, scope],
    {
      watchLoading: true,
      pollingInterval: FACTS_POLLING_INTERVAL,
      // A token picked in the boxes' popover changes the routes while the
      // popover still holds the page's focus: the read mustn't wait for a
      // focus that already came back
      checkIsFocused: false,
    },
  );
  // Only the timed read waits while another page covers the window (the
  // shared hook already holds it while the app is hidden). Reads the routes
  // or the account ask for still run, and they restart the timer, so the
  // pause is applied again after them. Coming back reads once at once
  const isRouteFocused = useRouteIsFocused();
  useEffect(() => {
    setStopPolling(!isRouteFocused);
  }, [isRouteFocused, routesKey, scope, setStopPolling]);

  const byRoute = useMemo(() => {
    const merged = new Map(lastRef.current.byRoute);
    if (
      result?.scope === scope &&
      accountRevisionRef.current === accountRevision
    ) {
      result.failedRoutes.forEach((key) => merged.delete(key));
      result.byRoute.forEach((facts, key) => {
        merged.set(key, facts);
        if (facts.networkAccountId && facts.accountAddress)
          trackingRef.current.byRoute.set(key, facts);
      });
    }
    lastRef.current.byRoute = merged;
    return merged;
  }, [accountRevision, result, scope]);
  const isFactsCurrent = useCallback(
    () =>
      lastRef.current.scope === scope &&
      accountRevisionRef.current === accountRevision &&
      isSelectorAligned &&
      isSelectorCurrent() &&
      result?.scope === scope &&
      result.routesKey === routesKey,
    [
      accountRevision,
      isSelectorAligned,
      isSelectorCurrent,
      result,
      routesKey,
      scope,
    ],
  );

  return {
    account,
    byRoute,
    trackingByRoute: trackingRef.current.byRoute,
    // Every route asked for has an answer
    isLoaded: routes.every(
      (route) =>
        byRoute.has(route.key) ||
        (result?.scope === scope &&
          result.routesKey === routesKey &&
          result.failedRoutes.has(route.key)),
    ),
    hasFailedRoutes: Boolean(
      result?.scope === scope &&
      result.routesKey === routesKey &&
      result.failedRoutes.size,
    ),
    isLoading: Boolean(isLoading),
    factsRevision:
      result?.scope === scope && result.routesKey === routesKey
        ? result.requestRevision
        : 0,
    nextFactsRevision: () => requestRevisionRef.current + 1,
    isFactsCurrent,
    refresh: run,
  };
}
