/* eslint-disable @typescript-eslint/no-unused-vars */
import BigNumber from 'bignumber.js';

import { PERPS_ACCOUNT_DISPLAY_CACHE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import type { IPerpsRecallProgress } from '@onekeyhq/shared/src/referralCode/recall';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  hasSpotOutcomeBalances,
  spotBalancesNeedPriceRefresh,
} from '@onekeyhq/shared/src/utils/hyperliquidPortfolioUtils';
import { computePerpsCrossMarginRatio } from '@onekeyhq/shared/src/utils/perpsMarginRatioUtils';
import type { IPerpsCrossMarginRatio } from '@onekeyhq/shared/src/utils/perpsMarginRatioUtils';
import type {
  IFill,
  IHex,
  IL2BookOptions,
  IMarginTable,
  IPerpCommonConfig,
  IPerpTokenSelectorConfig,
  IPerpUserConfig,
  IPerpsActiveAssetData,
  IPerpsDexCrossMargin,
  IPerpsFormattedAssetCtx,
  IPerpsUniverse,
} from '@onekeyhq/shared/types/hyperliquid';
import {
  EHyperLiquidAbstractionMode,
  EPerpUserType,
  ETriggerOrderType,
} from '@onekeyhq/shared/types/hyperliquid';
import {
  DEFAULT_PERP_TOKEN_ACTIVE_TAB,
  DEFAULT_USDC_WITHDRAW_DESTINATION_ID,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type { IUsdcWithdrawDestinationId } from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IPerpsTradingUiModeOrigin,
  IPerpsTradingUiModeSwitchSource,
} from '@onekeyhq/shared/types/hyperliquid/types';
import type { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';
import {
  type ITradingViewNativeChartSettings,
  type ITradingViewNativeIndicatorSettings,
  type ITradingViewNativeLayouts,
  type ITradingViewNativeMultiChartLayout,
  createPerpsTradingViewNativeIndicatorSettings,
  createTradingViewNativeChartSettings,
  createTradingViewNativeMultiChartLayout,
} from '@onekeyhq/shared/types/tradingViewNative';
import type {
  IUnifoldDepositExecution,
  IUnifoldExecutionStatus,
} from '@onekeyhq/shared/types/unifoldDeposit';

import { EAtomNames } from '../atomNames';
import { globalAtom, globalAtomComputedR } from '../utils';

import { hyperLiquidAgentPasswordStatusAtom } from './passwordLock';

import type { IPerpDynamicTab } from '../../../services/ServiceWebviewPerp/ServiceWebviewPerp';
import type { IAccountDeriveTypes } from '../../../vaults/types';

export const {
  target: perpsTradingViewChartSettingsPersistAtom,
  use: usePerpsTradingViewChartSettingsPersistAtom,
} = globalAtom<ITradingViewNativeChartSettings>({
  persist: true,
  name: EAtomNames.perpsTradingViewChartSettingsPersistAtom,
  initialValue: createTradingViewNativeChartSettings(),
});

export const {
  target: perpsTradingViewIndicatorSettingsPersistAtom,
  use: usePerpsTradingViewIndicatorSettingsPersistAtom,
} = globalAtom<ITradingViewNativeIndicatorSettings>({
  persist: true,
  name: EAtomNames.perpsTradingViewIndicatorSettingsPersistAtom,
  initialValue: createPerpsTradingViewNativeIndicatorSettings(),
});

export const {
  target: perpsTradingViewMultiChartPersistAtom,
  use: usePerpsTradingViewMultiChartPersistAtom,
} = globalAtom<ITradingViewNativeMultiChartLayout>({
  persist: true,
  name: EAtomNames.perpsTradingViewMultiChartPersistAtom,
  initialValue: createTradingViewNativeMultiChartLayout(),
});

// The saved chart layouts of Perps and which one is open; null until
// ServiceTradingViewNativeLayouts reads them from their own stores. Each
// layout's chart state is stored on its own; see the chart's `layouts` module.
export const {
  target: perpsTradingViewLayoutsAtom,
  use: usePerpsTradingViewLayoutsAtom,
} = globalAtom<ITradingViewNativeLayouts | null>({
  name: EAtomNames.perpsTradingViewLayoutsAtom,
  initialValue: null,
});

// Shared by Market entries and Web Perps, including expanded extension windows.
export type IWebviewPerpTradeTarget = {
  coin?: string;
  revision: number;
  requestId?: string;
};

export const {
  target: webviewPerpTradeTargetAtom,
  use: useWebviewPerpTradeTargetAtom,
} = globalAtom<IWebviewPerpTradeTarget>({
  name: EAtomNames.webviewPerpTradeTargetAtom,
  initialValue: { revision: 0 },
});

export const {
  target: perpsRecallProgressAtom,
  use: usePerpsRecallProgressAtom,
} = globalAtom<{
  instanceId: string;
  endpoint: string;
  locale: string;
  progress: IPerpsRecallProgress | null;
}>({
  name: EAtomNames.perpsRecallProgressAtom,
  initialValue: { instanceId: '', endpoint: '', locale: '', progress: null },
});

// #region Active Account
export interface IPerpsActiveAccountAtom {
  accountId: string | null;
  indexedAccountId: string | null;
  unavailableForAccountId?: string;
  deriveType: IAccountDeriveTypes;
  accountAddress: IHex | null;
  walletType?: string;
}
export const {
  target: perpsActiveAccountAtom,
  use: usePerpsActiveAccountAtom,
} = globalAtom<IPerpsActiveAccountAtom>({
  name: EAtomNames.perpsActiveAccountAtom,
  initialValue: {
    indexedAccountId: null,
    accountId: null,
    accountAddress: null,
    deriveType: 'default',
    walletType: 'unknown',
  },
});

// perpsActiveAccountRefreshHookAtom
export const {
  target: perpsActiveAccountRefreshHookAtom,
  use: usePerpsActiveAccountRefreshHookAtom,
} = globalAtom<{ refreshHook: number }>({
  name: EAtomNames.perpsActiveAccountRefreshHookAtom,
  initialValue: { refreshHook: 0 },
});

export type IPerpsActiveAccountSummaryAtom =
  | {
      accountAddress: IHex | undefined;
      accountValue: string | undefined;
      totalMarginUsed: string | undefined;
      crossAccountValue: string | undefined;
      crossMaintenanceMarginUsed: string | undefined;
      isolatedMarginUsed: string | undefined;
      totalNtlPos: string | undefined;
      totalRawUsd: string | undefined;
      withdrawable: string | undefined;
      usdcWithdrawable?: string;
      // Live withdrawal only. Keep source balances out of the display cache.
      mainDexWithdrawable?: string;
      partialUsdcWithdrawable?: string;
      isDisplayCache?: boolean;
      totalUnrealizedPnl: string | undefined;
    }
  | undefined;
export const {
  target: perpsActiveAccountSummaryAtom,
  use: usePerpsActiveAccountSummaryAtom,
} = globalAtom<IPerpsActiveAccountSummaryAtom>({
  name: EAtomNames.perpsActiveAccountSummaryAtom,
  initialValue: undefined,
});

export interface IPerpsAccountDisplaySnapshotEntry {
  account: IPerpsActiveAccountAtom;
  accountValue: string | undefined;
  withdrawable: string | undefined;
  hasOutcomeBalances?: boolean;
  activeAsset:
    | {
        coin: string;
        leverage: IPerpsActiveAssetData['leverage'] | undefined;
        updatedAt: number;
      }
    | undefined;
  availableToTrade:
    | {
        coin: string;
        value: string;
        updatedAt: number;
      }
    | undefined;
  updatedAt: number;
}

export interface IPerpsAccountDisplaySnapshotAtom {
  entries: Record<string, IPerpsAccountDisplaySnapshotEntry>;
}

export const {
  target: perpsAccountDisplaySnapshotAtom,
  use: usePerpsAccountDisplaySnapshotAtom,
} = globalAtom<IPerpsAccountDisplaySnapshotAtom>({
  name: EAtomNames.perpsAccountDisplaySnapshotAtom,
  persist: true,
  initialValue: {
    entries: {},
  },
});

export function getPerpsAccountDisplaySnapshotEntry({
  snapshot,
  accountAddress,
  indexedAccountId,
  accountId,
  deriveType,
  maxAgeMs = PERPS_ACCOUNT_DISPLAY_CACHE_MAX_AGE_MS,
}: {
  snapshot: IPerpsAccountDisplaySnapshotAtom | undefined;
  accountAddress?: string | null;
  indexedAccountId?: string | null;
  accountId?: string | null;
  deriveType?: IAccountDeriveTypes | null;
  maxAgeMs?: number;
}) {
  const now = Date.now();
  const normalizedAddress = accountAddress?.toLowerCase();
  const matchesRequestedAccount = (
    entry: IPerpsAccountDisplaySnapshotEntry,
  ) => {
    const entryAccount = entry.account;
    const hasRequestedAccount = Boolean(indexedAccountId || accountId);
    const isSameAccount =
      Boolean(
        indexedAccountId &&
        entryAccount.indexedAccountId &&
        entryAccount.indexedAccountId === indexedAccountId,
      ) ||
      Boolean(
        accountId &&
        entryAccount.accountId &&
        entryAccount.accountId === accountId,
      );
    const isSameDeriveType =
      !deriveType ||
      !entryAccount.deriveType ||
      entryAccount.deriveType === deriveType;
    return (!hasRequestedAccount || isSameAccount) && isSameDeriveType;
  };

  if (normalizedAddress) {
    const addressEntry = snapshot?.entries?.[normalizedAddress];
    if (
      addressEntry &&
      now - addressEntry.updatedAt <= maxAgeMs &&
      matchesRequestedAccount(addressEntry)
    ) {
      return addressEntry;
    }
  }

  // A connected wallet can change its address in place under the same id.
  if (accountId && accountUtils.isExternalAccount({ accountId })) {
    return undefined;
  }

  const entries = Object.values(snapshot?.entries ?? {})
    .filter((entry) => now - entry.updatedAt <= maxAgeMs)
    .toSorted((a, b) => b.updatedAt - a.updatedAt);
  const accountEntry = entries.find((entry) => {
    if (!indexedAccountId && !accountId) {
      return false;
    }
    return matchesRequestedAccount(entry);
  });

  if (accountEntry) {
    return accountEntry;
  }

  return undefined;
}

// #region Abstraction Mode
export type IPerpsAbstractionModeSource = 'live' | 'cache';

export type IPerpsAbstractionModeAtom =
  | {
      accountAddress: IHex | undefined;
      mode: EHyperLiquidAbstractionMode | undefined;
      source?: IPerpsAbstractionModeSource;
    }
  | undefined;

export const {
  target: perpsAbstractionModeAtom,
  use: usePerpsAbstractionModeAtom,
} = globalAtom<IPerpsAbstractionModeAtom>({
  name: EAtomNames.perpsAbstractionModeAtom,
  initialValue: undefined,
});
// #endregion

// #region Spot Dusting
const SPOT_DUSTING_LIVE_RECONCILE_GRACE_MS = 15_000;

export type IPerpsSpotDustingAtom =
  | {
      accountAddress: IHex;
      optOut: boolean;
      source: 'live' | 'local';
      updatedAt: number;
      localMutation?: {
        optOut: boolean;
        updatedAt: number;
        ignoreLiveUntil: number;
      };
    }
  | undefined;

export function getPerpsSpotDustingNextState({
  prev,
  accountAddress,
  optOut,
  source,
  updatedAt,
  liveReconcileGraceMs = SPOT_DUSTING_LIVE_RECONCILE_GRACE_MS,
}: {
  prev: IPerpsSpotDustingAtom;
  accountAddress: IHex;
  optOut: boolean;
  source: 'live' | 'local';
  updatedAt: number;
  liveReconcileGraceMs?: number;
}): IPerpsSpotDustingAtom {
  const prevMatchesAccount =
    prev?.accountAddress?.toLowerCase() === accountAddress.toLowerCase();
  const prevLocalMutation = prevMatchesAccount
    ? prev?.localMutation
    : undefined;

  if (
    source === 'live' &&
    prevLocalMutation &&
    prevLocalMutation.optOut !== optOut &&
    updatedAt < prevLocalMutation.ignoreLiveUntil
  ) {
    return prev;
  }

  const localMutation =
    source === 'local'
      ? {
          optOut,
          updatedAt,
          ignoreLiveUntil: updatedAt + liveReconcileGraceMs,
        }
      : undefined;

  if (
    prevMatchesAccount &&
    prev?.optOut === optOut &&
    prev.source === source &&
    prev.localMutation?.optOut === localMutation?.optOut &&
    prev.localMutation?.updatedAt === localMutation?.updatedAt &&
    prev.localMutation?.ignoreLiveUntil === localMutation?.ignoreLiveUntil
  ) {
    return prev;
  }

  return {
    accountAddress,
    optOut,
    source,
    updatedAt,
    localMutation,
  };
}

export const { target: perpsSpotDustingAtom, use: usePerpsSpotDustingAtom } =
  globalAtom<IPerpsSpotDustingAtom>({
    name: EAtomNames.perpsSpotDustingAtom,
    initialValue: undefined,
  });
// #endregion

// #region Spot Balances
export interface ISpotBalanceItem {
  coin: string;
  token?: number;
  total: string;
  hold: string;
  entryNtl: string;
}
export const { target: perpsSpotBalancesAtom, use: usePerpsSpotBalancesAtom } =
  globalAtom<
    | {
        accountAddress: IHex | undefined;
        balances: ISpotBalanceItem[];
        isDisplayCache?: boolean;
        spotTotalUsd: string | undefined;
        spotTokenTotalUsd?: string;
      }
    | undefined
  >({
    name: EAtomNames.perpsSpotBalancesAtom,
    initialValue: undefined,
  });
export const { use: usePerpsBalanceNeedsMarksAtom } =
  globalAtomComputedR<boolean>({
    read: (get) => {
      const data = get(perpsSpotBalancesAtom.atom());
      const account = get(perpsActiveAccountAtom.atom());
      return Boolean(
        data?.accountAddress &&
        data.accountAddress.toLowerCase() ===
          account.accountAddress?.toLowerCase() &&
        spotBalancesNeedPriceRefresh(data.balances),
      );
    },
  });
// #endregion

// #region Liquidation Risk Inputs
// Live-only: never hydrated from the display cache, so a pre-trade liquidation
// estimate cannot be computed from a stale or different account's snapshot.
export type IPerpsLiquidationRiskInputsAtom =
  | {
      accountAddress: IHex;
      abstractionMode: EHyperLiquidAbstractionMode;
      tokenToAvailableAfterMaintenance?: Record<number, string>;
      crossMarginByDex?: Record<string, IPerpsDexCrossMargin>;
    }
  | undefined;
export const {
  target: perpsLiquidationRiskInputsAtom,
  use: usePerpsLiquidationRiskInputsAtom,
} = globalAtom<IPerpsLiquidationRiskInputsAtom>({
  name: EAtomNames.perpsLiquidationRiskInputsAtom,
  initialValue: undefined,
});
// #endregion

export type IPerpsSigningMode = 'agent' | 'main';

export type IPerpsOrderSigner = {
  accountId: string;
  mode: IPerpsSigningMode;
};

export type IPerpsActiveAccountStatusDetails = {
  signingMode?: IPerpsSigningMode;
  // undefined = activation not confirmed (check pending or failed);
  // false = HL userRole confirmed 'missing'; true = confirmed activated
  activatedOk: boolean | undefined;
  agentOk: boolean;
  referralCodeOk: boolean;
  builderFeeOk: boolean;
  internalRebateBoundOk: boolean;
  abstractionOk: boolean;
  requiresAgentRemovalSignature?: boolean;
};
export type IPerpsActiveAccountStatusInfoAtom =
  | {
      accountAddress: IHex | null;
      details: IPerpsActiveAccountStatusDetails;
    }
  | undefined;
export const { target: perpsActiveAccountStatusInfoAtom } =
  globalAtom<IPerpsActiveAccountStatusInfoAtom>({
    name: EAtomNames.perpsActiveAccountStatusInfoAtom,
    initialValue: undefined,
  });

export const {
  target: perpsComputedAccountValueAtom,
  use: usePerpsComputedAccountValueAtom,
} = globalAtomComputedR<{
  accountValue: string | undefined;
  accountHealthEquityUsd?: string;
  hasOutcomeBalances?: boolean;
  withdrawable: string | undefined;
  availableUsdc: string | undefined;
  mainDexWithdrawable?: string;
  partialUsdcWithdrawable?: string;
  isLoading: boolean;
}>({
  read: (get) => {
    const account = get(perpsActiveAccountAtom.atom());
    const modeData = get(perpsAbstractionModeAtom.atom());
    const summary = get(perpsActiveAccountSummaryAtom.atom());
    const spotData = get(perpsSpotBalancesAtom.atom());
    const status = get(perpsActiveAccountStatusInfoAtom.atom());

    const activeAddress = account?.accountAddress?.toLowerCase();
    const isStatusForActiveAccount =
      Boolean(activeAddress) &&
      status?.accountAddress?.toLowerCase() === activeAddress;
    const isSummaryForActiveAccount =
      Boolean(activeAddress) &&
      summary?.accountAddress?.toLowerCase() === activeAddress;
    const isSpotForActiveAccount =
      Boolean(activeAddress) &&
      spotData?.accountAddress?.toLowerCase() === activeAddress;
    const isModeForActiveAccount =
      Boolean(activeAddress) &&
      modeData?.accountAddress?.toLowerCase() === activeAddress;

    const activeSummary = isSummaryForActiveAccount ? summary : undefined;
    const activeSpotData = isSpotForActiveAccount ? spotData : undefined;
    const mode = isModeForActiveAccount ? modeData?.mode : undefined;
    // Only a confirmed HL 'missing' role may zero the account value;
    // activatedOk === undefined (check pending/failed) keeps the loading path
    const isActiveAccountNotActivated =
      isStatusForActiveAccount && status?.details?.activatedOk === false;

    if (isActiveAccountNotActivated) {
      return {
        accountValue: '0',
        withdrawable: '0',
        availableUsdc: '0',
        mainDexWithdrawable:
          mode === EHyperLiquidAbstractionMode.DISABLED ? '0' : undefined,
        isLoading: false,
      };
    }

    const hasOutcomeBalances =
      activeSpotData && hasSpotOutcomeBalances(activeSpotData.balances);

    // Wait for the account mode before choosing the equity formula.
    if (!mode) {
      return {
        accountValue: undefined,
        hasOutcomeBalances,
        withdrawable: activeSummary?.withdrawable,
        availableUsdc: undefined,
        isLoading: true,
      };
    }

    const isUnified =
      mode === EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT ||
      mode === EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN;

    const accountEquity = (spotUsd: string | undefined) => {
      if (isUnified || spotUsd === undefined) return spotUsd;
      const perpEquity = activeSummary?.accountValue;
      return perpEquity === undefined
        ? undefined
        : new BigNumber(perpEquity).plus(spotUsd).toFixed();
    };
    const accountValue = accountEquity(activeSpotData?.spotTotalUsd);
    // A cached total from before the split is usable for health only without outcomes.
    const accountHealthEquityUsd = hasOutcomeBalances
      ? accountEquity(activeSpotData?.spotTokenTotalUsd)
      : accountValue;

    if (isUnified) {
      // Unified/portfolio: account value + withdrawable come from spotState. The
      // per-dex perp clearinghouse summaries (incl. the summed summary.withdrawable)
      // are not meaningful when collateral is shared, and HL's true PM withdrawable
      // is health-factor-capped — a value absent from every feed we fetch. So both
      // modes fall back to the spot-side USDC proxy; do not swap in summary.withdrawable.
      if (!activeSpotData) {
        return {
          accountValue: undefined,
          withdrawable: undefined,
          availableUsdc: undefined,
          isLoading: true,
        };
      }
      const usdcBalance = activeSpotData.balances?.find((b) => b.token === 0);
      const usdcWithdrawable = usdcBalance
        ? new BigNumber(usdcBalance.total).minus(usdcBalance.hold).toFixed()
        : '0';
      return {
        accountValue,
        accountHealthEquityUsd,
        hasOutcomeBalances,
        withdrawable: usdcWithdrawable,
        availableUsdc: usdcWithdrawable,
        isLoading: activeSpotData.spotTotalUsd === undefined,
      };
    }

    // disabled / dexAbstraction: account value = spot + perps clearinghouse
    const liveSummary = activeSummary?.isDisplayCache
      ? undefined
      : activeSummary;
    const partial =
      modeData?.source === 'live'
        ? liveSummary?.partialUsdcWithdrawable
        : undefined;
    return {
      accountValue,
      accountHealthEquityUsd,
      hasOutcomeBalances,
      withdrawable: activeSummary?.withdrawable,
      availableUsdc: activeSummary?.usdcWithdrawable,
      mainDexWithdrawable: liveSummary?.mainDexWithdrawable,
      partialUsdcWithdrawable:
        partial !== undefined && mode === EHyperLiquidAbstractionMode.DISABLED
          ? liveSummary?.mainDexWithdrawable
          : partial,
      isLoading: accountValue === undefined,
    };
  },
});

export const {
  target: perpsActiveAccountMmrAtom,
  use: usePerpsActiveAccountMmrAtom,
} = globalAtomComputedR<IPerpsCrossMarginRatio>({
  read: (get) => {
    const account = get(perpsActiveAccountAtom.atom());
    const modeData = get(perpsAbstractionModeAtom.atom());
    const summary = get(perpsActiveAccountSummaryAtom.atom());
    const spotData = get(perpsSpotBalancesAtom.atom());

    const activeAddress = account?.accountAddress?.toLowerCase();
    if (!activeAddress) {
      return { status: 'ready', mmr: null, mmrPercent: null };
    }
    const isForActiveAccount = (address: string | null | undefined) =>
      address?.toLowerCase() === activeAddress;

    const status = get(perpsActiveAccountStatusInfoAtom.atom());
    if (
      status?.details.activatedOk === false &&
      isForActiveAccount(status.accountAddress)
    ) {
      return { status: 'ready', mmr: '0', mmrPercent: '0.00' };
    }

    const activeSummary = isForActiveAccount(summary?.accountAddress)
      ? summary
      : undefined;
    const activeSpotData = isForActiveAccount(spotData?.accountAddress)
      ? spotData
      : undefined;
    // Every supported DEX is collateralized by USDC (spot token 0).
    const usdcBalance = activeSpotData?.balances?.find((b) => b.token === 0);

    return computePerpsCrossMarginRatio({
      mode: isForActiveAccount(modeData?.accountAddress)
        ? modeData?.mode
        : undefined,
      crossMaintenanceMarginUsed: activeSummary?.crossMaintenanceMarginUsed,
      crossAccountValue: activeSummary?.crossAccountValue,
      isolatedMarginUsed: activeSummary?.isolatedMarginUsed,
      spotCollateralTotal: activeSpotData
        ? (usdcBalance?.total ?? '0')
        : undefined,
    });
  },
});

export type IPerpsActiveAccountStatusAtom = {
  canTrade: boolean | null | undefined;
  canCreateAddress: boolean;
  accountNotSupport: boolean;
  accountAddress: IHex | null;
  details: IPerpsActiveAccountStatusDetails | undefined;
};
export const {
  target: perpsActiveAccountStatusAtom,
  use: usePerpsActiveAccountStatusAtom,
} = globalAtomComputedR<IPerpsActiveAccountStatusAtom>({
  read: (get) => {
    const status = get(perpsActiveAccountStatusInfoAtom.atom());
    const account = get(perpsActiveAccountAtom.atom());
    const abstractionMode = get(perpsAbstractionModeAtom.atom());
    const details: IPerpsActiveAccountStatusDetails | undefined =
      status?.accountAddress &&
      status?.accountAddress?.toLowerCase() ===
        account.accountAddress?.toLowerCase()
        ? status.details
        : undefined;

    // statusInfo.abstractionOk is stale until checkPerpsAccountStatus() reruns,
    // prefer WS-pushed mode so canTrade reacts immediately (OK-52729)
    let abstractionOk = details?.abstractionOk;
    if (
      abstractionMode &&
      abstractionMode.source !== 'cache' &&
      abstractionMode.accountAddress?.toLowerCase() ===
        account.accountAddress?.toLowerCase()
    ) {
      abstractionOk =
        abstractionMode.mode === EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT ||
        abstractionMode.mode === EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN;
    }

    const isReadOnlyAccount = account?.accountId
      ? accountUtils.isWatchingAccount({ accountId: account.accountId })
      : false;
    const signerReady =
      details?.signingMode === 'main'
        ? Boolean(account.accountId)
        : details?.agentOk &&
          details.referralCodeOk &&
          details.internalRebateBoundOk;
    const canTrade =
      account?.accountAddress &&
      !isReadOnlyAccount &&
      signerReady &&
      details?.builderFeeOk &&
      details?.activatedOk &&
      abstractionOk;

    const accountNotSupport =
      (!account?.accountAddress && !account?.indexedAccountId) ||
      isReadOnlyAccount;
    const canCreateAddress =
      !account?.accountAddress && !!account?.indexedAccountId;
    return {
      canTrade,
      canCreateAddress,
      accountAddress: account?.accountAddress?.toLowerCase() as IHex | null,
      accountNotSupport,
      details,
    };
  },
});

export interface IPerpsAccountLoadingInfo {
  selectAccountLoading: boolean;
  enableTradingLoading: boolean;
  enableTradingTriggered: boolean;
  enableTradingStatusPending: boolean;
}
export const {
  target: perpsAccountLoadingInfoAtom,
  use: usePerpsAccountLoadingInfoAtom,
} = globalAtom<IPerpsAccountLoadingInfo>({
  name: EAtomNames.perpsAccountLoadingInfoAtom,
  initialValue: {
    selectAccountLoading: false,
    enableTradingLoading: false,
    enableTradingTriggered: false,
    enableTradingStatusPending: false,
  },
});

export const {
  target: perpsActiveAccountEnableTradingModeAtom,
  use: usePerpsActiveAccountEnableTradingModeAtom,
} = globalAtomComputedR<{
  isSoftwareAccount: boolean;
  isHardwareAccount: boolean;
  canAutoEnableInOrderPanel: boolean;
  requiresEnableTradingDialogInOrderPanel: boolean;
  requiresExplicitEnableTrading: boolean;
}>({
  read: (get) => {
    const account = get(perpsActiveAccountAtom.atom());
    const requiresPasswordSetupOrVerify =
      get(perpsActiveAccountStatusAtom.atom()).details?.signingMode !==
        'main' &&
      get(hyperLiquidAgentPasswordStatusAtom.atom())
        .requiresPasswordSetupOrVerify;

    const accountId = account.accountId ?? account.indexedAccountId;

    if (!accountId) {
      return {
        isSoftwareAccount: false,
        isHardwareAccount: false,
        canAutoEnableInOrderPanel: false,
        requiresEnableTradingDialogInOrderPanel: false,
        requiresExplicitEnableTrading: true,
      };
    }

    const isSoftwareAccount =
      accountUtils.isHdAccount({ accountId }) ||
      accountUtils.isImportedAccount({ accountId });
    const isHardwareAccount = accountUtils.isHwAccount({ accountId });
    const shouldUseOrderPanelEnableTradingDialog =
      isHardwareAccount || !isSoftwareAccount || requiresPasswordSetupOrVerify;

    return {
      isSoftwareAccount,
      isHardwareAccount,
      canAutoEnableInOrderPanel:
        isSoftwareAccount && !requiresPasswordSetupOrVerify,
      requiresEnableTradingDialogInOrderPanel:
        shouldUseOrderPanelEnableTradingDialog,
      requiresExplicitEnableTrading:
        !isSoftwareAccount || requiresPasswordSetupOrVerify,
    };
  },
});

export const {
  target: perpsShouldShowEnableTradingButtonAtom,
  use: usePerpsShouldShowEnableTradingButtonAtom,
} = globalAtomComputedR<boolean>({
  read: (get) => {
    const status = get(perpsActiveAccountStatusAtom.atom());
    const enableTradingMode = get(
      perpsActiveAccountEnableTradingModeAtom.atom(),
    );

    if (!status?.accountAddress) {
      return true;
    }

    if (status.accountNotSupport || status.canCreateAddress) {
      return true;
    }

    return !(
      status.canTrade ||
      enableTradingMode.canAutoEnableInOrderPanel ||
      enableTradingMode.requiresEnableTradingDialogInOrderPanel
    );
  },
});

// Hydrated account values can be displayed before live trading status arrives.
export interface IPerpsAccountDisplayReadyAtom {
  accountResolved: boolean;
  summaryReady: boolean;
  statusReady: boolean;
}
// The read runs on every summary / account value push; hand back the previous
// object while the flags are unchanged so subscribers do not re-render.
let lastPerpsAccountDisplayReady: IPerpsAccountDisplayReadyAtom | undefined;
export const {
  target: perpsAccountDisplayReadyAtom,
  use: usePerpsAccountDisplayReadyAtom,
} = globalAtomComputedR<IPerpsAccountDisplayReadyAtom>({
  read: (get) => {
    const loading = get(perpsAccountLoadingInfoAtom.atom());
    const account = get(perpsActiveAccountAtom.atom());
    const summary = get(perpsActiveAccountSummaryAtom.atom());
    const statusInfo = get(perpsActiveAccountStatusInfoAtom.atom());
    const computedValue = get(perpsComputedAccountValueAtom.atom());

    const activeAddress = account?.accountAddress?.toLowerCase() ?? null;
    const accountResolved = !loading.selectAccountLoading;

    // Summary is "ready" when we have a finalized accountValue for the
    // current address. Cache hydrate populates summary before the active
    // account is published, so this flips true as soon as activeAccount
    // becomes visible to React.
    const summaryReady = Boolean(
      activeAddress &&
      summary?.accountAddress?.toLowerCase() === activeAddress &&
      computedValue?.isLoading === false &&
      computedValue?.accountValue !== undefined,
    );

    // Status is "ready" only when live statusInfo belongs to the current
    // address. Cached status is intentionally not used by trading guards.
    const statusReady = Boolean(
      activeAddress &&
      statusInfo?.accountAddress?.toLowerCase() === activeAddress,
    );

    const prev = lastPerpsAccountDisplayReady;
    if (
      prev?.accountResolved === accountResolved &&
      prev.summaryReady === summaryReady &&
      prev.statusReady === statusReady
    ) {
      return prev;
    }
    lastPerpsAccountDisplayReady = {
      accountResolved,
      summaryReady,
      statusReady,
    };
    return lastPerpsAccountDisplayReady;
  },
});

// #endregion

// #region Active Asset
export interface IPerpsActiveAssetAtom {
  coin: string;
  assetId: number | undefined;
  universe: IPerpsUniverse | undefined;
  margin: IMarginTable | undefined;
}
export const { target: perpsActiveAssetAtom, use: usePerpsActiveAssetAtom } =
  globalAtom<IPerpsActiveAssetAtom>({
    name: EAtomNames.perpsActiveAssetAtom,
    persist: true,
    initialValue: {
      coin: 'xyz:NVDA',
      assetId: undefined,
      universe: undefined,
      margin: undefined,
    },
  });

export type IPerpsActiveAssetCtxAtom =
  | {
      coin: string;
      assetId: number | undefined;
      ctx: IPerpsFormattedAssetCtx;
    }
  | undefined;
export const {
  target: perpsActiveAssetCtxAtom,
  use: usePerpsActiveAssetCtxAtom,
} = globalAtom<IPerpsActiveAssetCtxAtom>({
  name: EAtomNames.perpsActiveAssetCtxAtom,
  initialValue: undefined,
});

export const {
  target: perpsActiveAssetCtxDisplayAtom,
  use: usePerpsActiveAssetCtxDisplayAtom,
} = globalAtom<IPerpsActiveAssetCtxAtom>({
  name: EAtomNames.perpsActiveAssetCtxDisplayAtom,
  initialValue: undefined,
});

export const {
  target: perpsActiveAssetCtxReadyAtom,
  use: usePerpsActiveAssetCtxReadyAtom,
} = globalAtomComputedR<boolean>({
  read: (get) => Boolean(get(perpsActiveAssetCtxAtom.atom())),
});

export const {
  target: perpsActiveAssetCtxMidPriceAtom,
  use: usePerpsActiveAssetCtxMidPriceAtom,
} = globalAtomComputedR<string | undefined>({
  read: (get) => get(perpsActiveAssetCtxAtom.atom())?.ctx?.midPrice,
});

export type IPerpsActiveAssetCtxMidPriceSource =
  | 'live'
  | 'display'
  | 'disabled';

export const perpsActiveAssetCtxMidPriceBySourceAtomCache = new Map<
  string,
  ReturnType<typeof globalAtomComputedR<string | undefined>>
>();

function getOrCreatePerpsActiveAssetCtxMidPriceBySourceAtom(
  source: IPerpsActiveAssetCtxMidPriceSource,
  coin?: string,
) {
  const key = coin === undefined ? source : `${source}:${coin}`;
  let entry = perpsActiveAssetCtxMidPriceBySourceAtomCache.get(key);
  if (!entry) {
    entry = globalAtomComputedR<string | undefined>({
      read: (get) => {
        if (source === 'disabled') {
          return undefined;
        }
        const assetCtx =
          source === 'display'
            ? get(perpsActiveAssetCtxDisplayAtom.atom())
            : get(perpsActiveAssetCtxAtom.atom());
        if (coin !== undefined && assetCtx?.coin !== coin) return undefined;
        return assetCtx?.ctx?.midPrice;
      },
    });
    perpsActiveAssetCtxMidPriceBySourceAtomCache.set(key, entry);
  }
  return entry;
}

export function usePerpsActiveAssetCtxMidPriceBySource(
  source: IPerpsActiveAssetCtxMidPriceSource,
  coin?: string,
): string | undefined {
  const { use } = getOrCreatePerpsActiveAssetCtxMidPriceBySourceAtom(
    source,
    coin,
  );
  const [midPrice] = use();
  return midPrice;
}

export type IPerpsActiveAssetDataAtom = IPerpsActiveAssetData | undefined;
export const { target: perpsActiveAssetDataAtom } =
  globalAtom<IPerpsActiveAssetDataAtom>({
    name: EAtomNames.perpsActiveAssetDataAtom,
    initialValue: undefined,
  });

// Account, asset and WebSocket data can arrive independently in each runtime.
export const {
  target: perpsScopedActiveAssetDataAtom,
  use: usePerpsActiveAssetDataAtom,
} = globalAtomComputedR<IPerpsActiveAssetDataAtom>({
  read: (get) => {
    const data = get(perpsActiveAssetDataAtom.atom());
    if (!data?.coin || data.coin !== get(perpsActiveAssetAtom.atom()).coin) {
      return undefined;
    }
    const address = get(perpsActiveAccountAtom.atom()).accountAddress;
    return address &&
      data.accountAddress?.toLowerCase() === address.toLowerCase()
      ? data
      : undefined;
  },
});

// activeAssetData is pushed with every mark price change (markPx,
// maxTradeSzs); this keeps the previous tuple while availableToTrade itself
// is unchanged, for subscribers that only show the available amount.
let lastPerpsActiveAssetAvailableToTrade: IPerpsActiveAssetAvailableToTrade;
export type IPerpsActiveAssetAvailableToTrade =
  | IPerpsActiveAssetData['availableToTrade']
  | undefined;
export const {
  target: perpsActiveAssetAvailableToTradeAtom,
  use: usePerpsActiveAssetAvailableToTradeAtom,
} = globalAtomComputedR<IPerpsActiveAssetAvailableToTrade>({
  read: (get) => {
    const next = get(perpsScopedActiveAssetDataAtom.atom())?.availableToTrade;
    const prev = lastPerpsActiveAssetAvailableToTrade;
    if (
      next &&
      prev &&
      next.length === prev.length &&
      next.every((value, index) => value === prev[index])
    ) {
      return prev;
    }
    lastPerpsActiveAssetAvailableToTrade = next;
    return next;
  },
});

const twapMarkPriceAtom = globalAtomComputedR<string | undefined>({
  read: (get) =>
    get(perpsActiveAssetCtxAtom.atom())?.ctx?.markPrice ??
    get(perpsScopedActiveAssetDataAtom.atom())?.markPx,
});
const disabledTwapMarkPriceAtom = globalAtomComputedR<string | undefined>({
  read: () => undefined,
});

export function usePerpsTwapMarkPrice(enabled: boolean): string | undefined {
  const { use } = enabled ? twapMarkPriceAtom : disabledTwapMarkPriceAtom;
  const [markPrice] = use();
  return markPrice;
}

// #region Trading Mode
export type ITradingMode = 'perp' | 'spot';
export const { target: tradingModeAtom, use: useTradingModeAtom } =
  globalAtom<ITradingMode>({
    name: EAtomNames.tradingModeAtom,
    persist: true,
    initialValue: 'perp',
  });
// #endregion

// Token Selector Config (Persisted)
export const {
  target: perpTokenSelectorConfigPersistAtom,
  use: usePerpTokenSelectorConfigPersistAtom,
} = globalAtom<IPerpTokenSelectorConfig | null>({
  name: EAtomNames.perpTokenSelectorConfigPersistAtom,
  persist: true,
  initialValue: {
    field: 'volume24h',
    direction: 'desc',
    activeTab: DEFAULT_PERP_TOKEN_ACTIVE_TAB,
    sortSource: 'default',
    sortSourceTab: undefined,
  },
});

// Token Selector Dynamic Tabs (from server config)
// null = not loaded yet, [] = loaded but server returned no tabs
export const {
  target: perpTokenSelectorTabsAtom,
  use: usePerpTokenSelectorTabsAtom,
} = globalAtom<IPerpDynamicTab[] | null>({
  name: EAtomNames.perpTokenSelectorTabsAtom,
  initialValue: null,
});

export type IPerpFavoritesDisplayMode = 'price' | 'percent';

export interface IPerpTokenFavorites {
  favorites: string[];
  displayMode: IPerpFavoritesDisplayMode;
}

export const {
  target: perpTokenFavoritesPersistAtom,
  use: usePerpTokenFavoritesPersistAtom,
} = globalAtom<IPerpTokenFavorites>({
  name: EAtomNames.perpTokenFavoritesPersistAtom,
  persist: true,
  initialValue: {
    favorites: [],
    displayMode: 'price',
  },
});

export type IPerpsActiveOrderBookOptionsAtom =
  | (IL2BookOptions & {
      coin: string;
      assetId: number | undefined;
    })
  | undefined;
export const {
  target: perpsActiveOrderBookOptionsAtom,
  use: usePerpsActiveOrderBookOptionsAtom,
} = globalAtom<IPerpsActiveOrderBookOptionsAtom>({
  name: EAtomNames.perpsActiveOrderBookOptionsAtom,
  initialValue: undefined,
});

// #endregion

// #region Settings & Config
export interface IPerpsCommonConfigPersistAtom {
  perpConfigCommon: IPerpCommonConfig;
  perpConfigLoaded?: boolean;
}
export const {
  target: perpsCommonConfigPersistAtom,
  use: usePerpsCommonConfigPersistAtom,
} = globalAtom<IPerpsCommonConfigPersistAtom>({
  name: EAtomNames.perpsCommonConfigPersistAtom,
  persist: true,
  initialValue: {
    perpConfigCommon: {
      disablePerp: true, // Default to hide perps tab, gated by perpConfigLoaded
    },
    perpConfigLoaded: false,
  },
});

export interface IPerpsDepositNetwork {
  networkId: string;
  name: string;
  code: string;
  shortcode: string;
  shortname: string;
  logoURI: string;
  symbol: string;
  decimals: number;
}

export interface IPerpsDepositNetworksAtom {
  networks: IPerpsDepositNetwork[];
  currentPerpsDepositSelectedNetwork?: IPerpsDepositNetwork;
}
export const {
  target: perpsDepositNetworksAtom,
  use: usePerpsDepositNetworksAtom,
} = globalAtom<IPerpsDepositNetworksAtom>({
  name: EAtomNames.perpsDepositNetworksAtom,
  initialValue: {
    networks: [],
  },
});
export interface IPerpsDepositToken {
  networkId: string;
  contractAddress: string;
  name: string;
  symbol: string;
  decimals: number;
  networkLogoURI: string;
  price?: string;
  balanceParsed?: string;
  fiatValue?: string;
  isNative?: boolean;
  isDefault?: boolean;
  logoURI?: string;
}

export interface IPerpsDepositTokensAtom {
  tokens: Record<string, IPerpsDepositToken[]>;
  serverTokens?: IPerpsDepositToken[];
  defaultTokens?: IPerpsDepositToken[];
  currentPerpsDepositSelectedToken?: IPerpsDepositToken;
  depositTokenListOwnerKey?: string;
  depositTokenListRevision?: number;
  depositTokenListSource?: 'serverConfig' | 'walletBalance';
}
export const {
  target: perpsDepositTokensAtom,
  use: usePerpsDepositTokensAtom,
} = globalAtom<IPerpsDepositTokensAtom>({
  name: EAtomNames.perpsDepositTokensAtom,
  initialValue: {
    tokens: {},
  },
});

export interface IPerpsDepositOrderAtom {
  isArbUSDCOrder: boolean;
  fromTxId: string;
  orderId?: string;
  toTxId?: string;
  amount: string;
  token: IPerpsDepositToken;
  status: ESwapTxHistoryStatus;
  accountId?: string | null;
  indexedAccountId?: string | null;
  perpsAccountAddress?: string;
  perpsDeriveType?: IAccountDeriveTypes;
  time?: number;
  keepForHistoryConfirmation?: boolean;
}

export const { target: perpsDepositOrderAtom, use: usePerpsDepositOrderAtom } =
  globalAtom<{ orders: IPerpsDepositOrderAtom[] }>({
    name: EAtomNames.perpsDepositOrderAtom,
    persist: true,
    initialValue: {
      orders: [],
    },
  });

export interface IPerpsDepositSending {
  id: string;
  // Lowercase
  receiverAddress: string;
  startedAt: number;
}

// Deposits that are being signed or sent. Not persisted: a restart ends them.
export const {
  target: perpsDepositSendingAtom,
  use: usePerpsDepositSendingAtom,
} = globalAtom<IPerpsDepositSending[]>({
  name: EAtomNames.perpsDepositSendingAtom,
  initialValue: [],
});

// Unifold executions still in flight after the deposit modal closed. The bg
// fetch loop keeps polling these and fires the standard perps deposit toast on
// terminal status; entries age out after 48h (the server keeps reconciling —
// history stays queryable forever).
export interface IPerpsUnifoldTrackedExecution {
  executionId: string;
  recipientAddress: string;
  // Support reference from the deposit-address response; shown in the
  // failed/refunded toast (contract §1: contact support + sessionId).
  sessionId: string | null;
  lastStatus: IUnifoldExecutionStatus;
  trackedAt: number;
  // Set while a live deposit session owns the announcements for this
  // recipient. Muted entries are retained (never deleted) so an execution the
  // session cannot see — one older than its lookback window — still gets
  // announced once the session ends.
  mutedAt?: number | null;
}

// Recipient-level discovery window armed while a deposit session is open and
// kept for a grace period after it ends: a deposit paid right before the modal
// closed may only surface in the vendor API minutes later, when no
// executionId-level entry exists yet for the bg loop to poll.
export interface IPerpsUnifoldRecipientWatch {
  recipientAddress: string;
  sessionId: string | null;
  // Lower bound (ms epoch) for discovery, matching the session poll's `since`:
  // executions older than the earliest session window are never resurrected.
  sessionStart: number;
  // Outcomes already announced (by a session or by the bg loop itself), so
  // discovery can never announce them a second time.
  knownExecutionIds: string[];
  watchedAt: number;
  // Same semantics as the tracked-execution mute: a live session owns the
  // announcements for this recipient while it keeps renewing the claim.
  mutedAt?: number | null;
  // Each foreground runtime owns an independent renewable claim. Optional for
  // values persisted before multi-foreground ownership was introduced.
  claims?: Array<{
    claimId: string;
    claimedAt: number;
  }>;
}

export interface IPerpsUnifoldTerminalDelivery {
  deliveryId: string;
  execution: IUnifoldDepositExecution;
  recipientAddress: string;
  sessionId: string | null;
  createdAt: number;
  claim?: {
    claimId: string;
    expiresAt: number;
  };
}

export interface IPerpsUnifoldActiveRecipientState {
  accountAddress: IHex | null;
}

export const { target: perpsUnifoldActiveRecipientAtom } =
  globalAtom<IPerpsUnifoldActiveRecipientState>({
    name: EAtomNames.perpsUnifoldActiveRecipientAtom,
    persist: true,
    initialValue: {
      accountAddress: null,
    },
  });

export interface IPerpsUnifoldDepositTrackingState {
  items: IPerpsUnifoldTrackedExecution[];
  // Optional: absent in values persisted before watches existed.
  watches?: IPerpsUnifoldRecipientWatch[];
  // Terminal outcomes stay durable until a foreground confirms presentation.
  pendingDeliveries?: IPerpsUnifoldTerminalDelivery[];
}

export const {
  target: perpsUnifoldDepositTrackingAtom,
  use: usePerpsUnifoldDepositTrackingAtom,
} = globalAtom<IPerpsUnifoldDepositTrackingState>({
  name: EAtomNames.perpsUnifoldDepositTrackingAtom,
  persist: true,
  initialValue: {
    items: [],
    watches: [],
    pendingDeliveries: [],
  },
});

export interface IPerpsUserConfigPersistAtom {
  hyperliquidTermsAccepted?: boolean;
  perpUserConfig: IPerpUserConfig;
  // A cache reset must not re-enable agent signing for a main-wallet user.
  signingModeByAddress?: Record<string, IPerpsSigningMode>;
}
export const {
  target: perpsUserConfigPersistAtom,
  use: usePerpsUserConfigPersistAtom,
} = globalAtom<IPerpsUserConfigPersistAtom>({
  name: EAtomNames.perpsUserConfigPersistAtom,
  persist: true,
  initialValue: {
    perpUserConfig: {
      currentUserType: EPerpUserType.PERP_NATIVE,
    },
  },
});

export type IPerpsLastAdvancedOrderType = ETriggerOrderType | 'scale' | 'twap';

export type IPerpsChartPosition = 'top' | 'bottom' | 'hidden';

/**
 * How the chart's liquidation map draws, as its settings panel leaves it.
 * Fields left out take their defaults.
 */
export interface IPerpsLiquidationMapSettings {
  layout?: 'dock' | 'rail' | 'axis' | 'ribbons';
  side?: 'left' | 'right';
  /** Grid steps per bar, or `auto` to fit the zoom. */
  grouping?: 'auto' | number;
  cumulative?: boolean;
  cumulativeStyle?: 'line' | 'area';
  /** How far dock bars reach into the chart, in percent of its width. */
  widthPercent?: number;
  tooltip?: boolean;
  whatIf?: boolean;
  changes?: boolean;
}

export interface IPerpsCustomSettings {
  // Numbers are dismissal timestamps; booleans are legacy records.
  dismissedRecallBanners?: Record<string, boolean | number>;
  positionActionVisibility?: Partial<
    Record<'add' | 'tpsl' | 'close' | 'reverse', boolean>
  >;
  mobileTradingMode?: 'simple' | 'pro';
  // Keep the initial cohort when the user changes modes. Older choices have no known origin.
  mobileTradingModeOrigin?: IPerpsTradingUiModeOrigin;
  mobileTradingModeSource?: IPerpsTradingUiModeSwitchSource;
  skipOrderConfirm: boolean;
  showTradeMarks: boolean;
  animateNewOrderBookLevels?: boolean;
  showChartLines: boolean;
  // Unset follows `showChartLines`, which covered the liquidation line before
  // it had a switch of its own.
  showLiquidationLine?: boolean;
  // Unset means enabled.
  enableChartQuickOrder?: boolean;
  // Liquidation map on the chart. Off unless switched on.
  showLiquidationMap?: boolean;
  liquidationMapSettings?: IPerpsLiquidationMapSettings;
  chartPosition?: IPerpsChartPosition;
  chartMode?: 'native' | 'tradingView';
  simpleMarketChartMode?: 'line' | 'candles';
  hideSmallSpotHoldings: boolean;
  lastTriggerOrderType: ETriggerOrderType;
  lastAdvancedOrderType?: IPerpsLastAdvancedOrderType;
  lastUsdcWithdrawDestinationId: IUsdcWithdrawDestinationId;
}
export const {
  target: perpsCustomSettingsAtom,
  use: usePerpsCustomSettingsAtom,
} = globalAtom<IPerpsCustomSettings>({
  name: EAtomNames.perpsCustomSettingsAtom,
  persist: true,
  initialValue: {
    mobileTradingMode: 'pro',
    skipOrderConfirm: false,
    showTradeMarks: true,
    animateNewOrderBookLevels: true,
    showChartLines: true,
    chartPosition: 'bottom',
    chartMode: 'native',
    hideSmallSpotHoldings: true,
    lastTriggerOrderType: ETriggerOrderType.TRIGGER_MARKET,
    lastAdvancedOrderType: ETriggerOrderType.TRIGGER_MARKET,
    lastUsdcWithdrawDestinationId: DEFAULT_USDC_WITHDRAW_DESTINATION_ID,
  },
});

export interface IPerpsTradingPreferences {
  sizeInputUnit: 'token' | 'usd' | 'margin';
  simpleSizeInputUnit?: 'token' | 'usd' | 'margin';
  slippage: number;
}
export const {
  target: perpsTradingPreferencesAtom,
  use: usePerpsTradingPreferencesAtom,
} = globalAtom<IPerpsTradingPreferences>({
  name: EAtomNames.perpsTradingPreferencesAtom,
  persist: true,
  initialValue: {
    sizeInputUnit: 'usd',
    slippage: 8,
  },
});

export type IPerpsLastUsedLeverageAtom = Record<string, number>;

export const {
  target: perpsLastUsedLeverageAtom,
  use: usePerpsLastUsedLeverageAtom,
} = globalAtom<IPerpsLastUsedLeverageAtom>({
  name: EAtomNames.perpsLastUsedLeverageAtom,
  persist: true,
  initialValue: {},
});

// #endregion

export interface IPerpsNetworkStatus {
  connected: boolean | undefined;
  lastMessageAt: number | null;
  pingMs?: number | null;
}

export const {
  target: perpsNetworkStatusAtom,
  use: usePerpsNetworkStatusAtom,
} = globalAtom<IPerpsNetworkStatus>({
  name: EAtomNames.perpsNetworkStatusAtom,
  initialValue: {
    connected: undefined,
    lastMessageAt: null,
  },
});

export const {
  target: perpsWebSocketReadyStateAtom,
  use: usePerpsWebSocketReadyStateAtom,
} = globalAtom<{ readyState: number | undefined } | undefined>({
  name: EAtomNames.perpsWebSocketReadyStateAtom,
  initialValue: undefined,
});

export const {
  target: perpsWebSocketConnectedAtom,
  use: usePerpsWebSocketConnectedAtom,
} = globalAtomComputedR<boolean>({
  read: (get) => {
    const readyState = get(perpsWebSocketReadyStateAtom.atom());
    return readyState?.readyState === WebSocket.OPEN;
  },
});

export const {
  target: perpsTradesHistoryRefreshHookAtom,
  use: usePerpsTradesHistoryRefreshHookAtom,
} = globalAtom<{ refreshHook: number }>({
  name: EAtomNames.perpsTradesHistoryRefreshHookAtom,
  initialValue: { refreshHook: 0 },
});

export interface IPerpsTradesHistoryDataAtom {
  fills: IFill[];
  isLoaded: boolean;
  latestTime: number;
  accountAddress: string | undefined;
}

export const {
  target: perpsTradesHistoryDataAtom,
  use: usePerpsTradesHistoryDataAtom,
} = globalAtom<IPerpsTradesHistoryDataAtom>({
  name: EAtomNames.perpsTradesHistoryDataAtom,
  initialValue: {
    fills: [],
    isLoaded: false,
    latestTime: 0,
    accountAddress: undefined,
  },
});

export const {
  target: perpsCandlesWebviewReloadHookAtom,
  use: usePerpsCandlesWebviewReloadHookAtom,
} = globalAtom<{ reloadHook: number }>({
  name: EAtomNames.perpsCandlesWebviewReloadHookAtom,
  initialValue: { reloadHook: 100 },
});

export const {
  target: perpsCandlesWebviewMountedAtom,
  use: usePerpsCandlesWebviewMountedAtom,
} = globalAtom<{ mounted: boolean }>({
  name: EAtomNames.perpsCandlesWebviewMountedAtom,
  initialValue: { mounted: false },
});

export const {
  target: perpsWebSocketDataUpdateTimesAtom,
  use: usePerpsWebSocketDataUpdateTimesAtom,
} = globalAtom<{
  wsDataReceiveTimes: number;
  wsDataUpdateTimes: number;
}>({
  name: EAtomNames.perpsWebSocketDataUpdateTimesAtom,
  initialValue: { wsDataReceiveTimes: 0, wsDataUpdateTimes: 0 },
});

export interface IPerpsLayoutState {
  marketSidebarCollapsed?: boolean;
  orderBook?: {
    visible: boolean;
  };
  chartHeight?: number;
  chartExpanded?: boolean;
  resetAt?: number;
}

export const DEFAULT_PERPS_LAYOUT_STATE: IPerpsLayoutState = {
  orderBook: { visible: true },
  chartExpanded: false,
};

export const { target: perpsLayoutStateAtom, use: usePerpsLayoutStateAtom } =
  globalAtom<IPerpsLayoutState>({
    name: EAtomNames.perpsLayoutStateAtom,
    persist: true,
    initialValue: DEFAULT_PERPS_LAYOUT_STATE,
  });

export const {
  target: perpsPendingInfoPanelTabAtom,
  use: usePerpsPendingInfoPanelTabAtom,
} = globalAtom<'Positions' | 'Balances' | undefined>({
  name: EAtomNames.perpsPendingInfoPanelTabAtom,
  initialValue: undefined,
});

// #region Footer Ticker
export type IPerpsFooterTickerMode = 'popular' | 'favorites' | 'none';

export const {
  target: perpsFooterTickerModePersistAtom,
  use: usePerpsFooterTickerModePersistAtom,
} = globalAtom<{ mode: IPerpsFooterTickerMode }>({
  name: EAtomNames.perpsFooterTickerModePersistAtom,
  persist: true,
  initialValue: {
    mode: 'popular',
  },
});
// #endregion
