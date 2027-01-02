import type { ComponentProps, ReactElement, ReactNode } from 'react';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Notice, Spinner, Toast, YStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { preloadEarnPayWithTokenSelect } from '@onekeyhq/kit/src/routes/lazyEarnPayWithTokenSelect';
import { useEarnActions } from '@onekeyhq/kit/src/states/jotai/contexts/earn/actions';
import { validateAmountInputForStaking } from '@onekeyhq/kit/src/utils/validateAmountInput';
import {
  isUnsupportedAaveNativeReserve,
  shouldUseAaveNativeGateway,
} from '@onekeyhq/kit/src/views/Borrow/components/borrowNativeReserve.utils';
import {
  buildAaveNativeGatewayReceiveToken,
  resolveBorrowTokenApproveSpenderAddress,
} from '@onekeyhq/kit/src/views/Borrow/components/borrowReserve.utils';
import {
  type IManagePositionConfirmParams,
  ManagePosition,
} from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition';
import { buildBorrowTokenApproveTarget } from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition/borrowApproval.utils';
import {
  useUniversalBorrowBorrow,
  useUniversalBorrowSupply,
} from '@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowHooks';
import { EarnAccountMarketsError } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/EarnAccountMarketsError';
import { useEarnDesktopHomeCopy } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy';
import { buildKeyboardPressProps } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable';
import { isEarnOwnerGuardedAccount } from '@onekeyhq/kit/src/views/Earn/hooks/earnOwnerGuard';
import {
  getEarnAnalyticsLayout,
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
} from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { useVerifiedExternalWalletOwner } from '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner';
import { EarnServerOrderDepositContext } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFormRunning';
import {
  reconcileEarnFundingContinuation,
  reserveEarnFundingContinuation,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFundingContinuation';
import {
  readHeldEarnFunding,
  refreshEarnFunding,
  useEarnFunding,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFundingRegistry';
import { createEarnRpcReader } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFundingTxReaders';
import {
  readPayWithPickerAccountAddress,
  readPayWithPickerNetwork,
  warmPayWithPickerTokens,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnPayWithPickerData';
import {
  buildEarnSwapToken,
  checkEarnVaultQuote,
  findOffer,
  findPayToken,
  getEarnPaymentAssetId,
  getEarnSwapDepositPreviewAmount,
  getPayTokenAddress,
  isOmittedEarnQuoteMinToAmount,
  normalizeEarnPayTokenAddress,
  pickDefaultPayTokenAcrossNetworks,
  resolveEarnQuoteExpectedAmount,
  resolvePayMode,
  toPayTokenSwapToken,
  toPickedPayToken,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouter.utils';
import type { IEarnRouterPayToken } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouter.utils';
import { useEarnRouterOffers } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnRouterOffer';
import {
  PAY_WITH_TRIGGER_TEST_ID,
  refreshPickedPayToken,
  rememberPickedPayToken,
  usePayTokens,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnRouterPayWith';
import { readEarnSwapBalance } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouterSwap';
import { EarnRouterSwapDepositForm } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnRouterSwapDepositForm';
import type { IEarnRouterSummaryRequest } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnRouterSwapDepositForm';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import {
  USD_AI_USDC_PAY_KEY,
  getUSDaiPaymentToken,
  getUSDaiUsdcToken,
} from '@onekeyhq/kit/src/views/Earn/utils/usdAiOtherStrategy';
import type { IEarnStakeConfirmParams } from '@onekeyhq/kit/src/views/Staking/earnDepositTask/types';
import {
  useSettingsPersistAtom,
  useTokenSelectorFilterPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type { IEarnPayWithToken } from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IFeeUTXO } from '@onekeyhq/shared/types/fee';
import {
  EApproveType,
  ECheckAmountActionType,
  EEarnLabels,
} from '@onekeyhq/shared/types/staking';
import type {
  IEarnSelectField,
  IEarnTokenInfo,
  IEarnTokenItem,
  IEarnUtmParams,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

import { RetainedTaskFallback } from '../../../components/EarnProtocolForms/RetainedTaskFallback';
import { EarnStakeForm } from '../../../components/EarnProtocolForms/Stake';
import { useEarnRiskWarningGate } from '../../../components/EarnRiskWarningDialog';
import { ProtocolSwitcher } from '../../../components/UniversalStake';
import { depositTaskRegistry } from '../../../earnDepositTask/registry';
import {
  findRetainedDepositAsset,
  isRetainedDepositToken,
} from '../../../earnDepositTask/retainedAsset';
import { hasUncertainTransaction } from '../../../earnDepositTask/useDepositTask';
import {
  getDepositTaskOwnerKey,
  useRetainedDepositTask,
} from '../../../earnDepositTask/useRetainedDepositTask';
import { useBorrowApiParams } from '../../../hooks/useBorrowApiParams';
import { useCommittedEarnScopeGuard } from '../../../hooks/useCommittedEarnScopeGuard';
import { useEtherFiStakeApproval } from '../../../hooks/useEtherFiStakeApproval';
import { easeModalHeightChanges } from '../../../hooks/useFitModalHeight';
import { useStakeAssets } from '../../../hooks/useStakeAssets';
import { useUniversalStake } from '../../../hooks/useUniversalHooks';
import { USDaiUsdcDepositForm } from '../../../usdAiFunding/USDaiUsdcDepositForm';
import {
  getWrappedStakeTokenSpec,
  isValidWrappedStakeToken,
  resolveEarnStakeRequestSymbol,
  resolveEarnStakeType,
  resolveWrappedStakeAsset,
} from '../../../utils/stakeProtocolPolicy';
import {
  buildBorrowTag,
  buildStakeTokenUniqueKey,
  isEarnSuccessCode,
  normalizeStakeTokenAddress,
  resolveSelectedStakeAsset,
  resolveStakeTokenAddress,
} from '../../../utils/utils';
import { isVerifiedEarnBalance } from '../hooks/verifiedBalance';

import {
  canFundEtherFiVault,
  canFundSparkVault,
  canFundUnitasUsdtVault,
  getLastSignedTxid,
  resolveStakeInitialAllowanceTarget,
} from './StakeSection.utils';

import type {
  IManagePositionFooterAction,
  IManagePositionPayWith,
  IManagePositionProtocolSwitchConfig,
} from './ManagePositionContent';
import type { IWithdrawSuccessInfo } from './WithdrawSection';
import type { IManagePageV2ReceiveInputConfig } from '../../../components/ManagePageV2ReceiveInput';
import type { IUSDaiStakeInput } from '../../../usdAiFunding/types';

function isSameStakeAsset(a: IEarnTokenItem, b: IEarnTokenItem) {
  return (
    normalizeStakeTokenAddress(a.info) === normalizeStakeTokenAddress(b.info) &&
    a.info.symbol.toLowerCase() === b.info.symbol.toLowerCase()
  );
}

const StakeSectionContent = ({
  accountId,
  networkId,
  tokenInfo,
  protocolInfo,
  isDisabled,
  onSuccess,
  onTaskRecoveryComplete,
  onLegacyApprovalCleared,
  isLegacyApprovalBlocked,
  beforeFooter,
  footerActionOverride,
  showApyDetail,
  suppressPlatformBonus,
  isInModalContext,
  fallbackTokenImageUri,
  utm,
  protocolSwitchConfig,
  payWith,
  initialAmount,
  offerSwitch,
  onAmountChange,
  ongoingValidator,
  useBorrowApi,
  borrowMarketAddress,
  borrowReserveAddress,
  borrowAction,
  borrowActionLabel,
  receiveInputConfig,
  pendleSlippage,
  isQuoteExpired,
  onQuoteReset,
  refreshKey,
  onQuoteRefreshingChange,
  onRefreshTokenInfo,
  isEarnLending,
}: {
  accountId: string;
  networkId: string;
  tokenInfo?: IEarnTokenInfo;
  protocolInfo?: IProtocolInfo;
  isDisabled?: boolean;
  onSuccess?: (info?: IWithdrawSuccessInfo) => void;
  onTaskRecoveryComplete?: () => void;
  onLegacyApprovalCleared?: () => void;
  isLegacyApprovalBlocked?: boolean;
  beforeFooter?: ReactElement | null;
  footerActionOverride?: IManagePositionFooterAction;
  showApyDetail?: boolean;
  suppressPlatformBonus?: boolean;
  isInModalContext?: boolean;
  fallbackTokenImageUri?: string;
  utm?: IEarnUtmParams;
  protocolSwitchConfig?: IManagePositionProtocolSwitchConfig;
  payWith?: IManagePositionPayWith;
  initialAmount?: string;
  // The caller's own protocol selector (the Earn deposit modal's offers),
  // drawn where the form's protocol switcher goes
  offerSwitch?: ReactNode;
  // What is typed, so a caller that starts the form over can carry it
  onAmountChange?: (amount: string) => void;
  ongoingValidator?: IEarnSelectField;
  useBorrowApi?: boolean;
  borrowMarketAddress?: string;
  borrowReserveAddress?: string;
  borrowAction?: 'supply' | 'withdraw' | 'borrow' | 'repay';
  borrowActionLabel?: string;
  receiveInputConfig?: IManagePageV2ReceiveInputConfig;
  pendleSlippage?: number;
  isQuoteExpired?: boolean;
  onQuoteReset?: () => void;
  refreshKey?: number;
  onQuoteRefreshingChange?: (loading: boolean) => void;
  // Asks the page for the token's balance again, as a swap brought some in
  onRefreshTokenInfo?: () => void;
  // A loan's one-action window (BorrowManagePosition's Supply)
  isEarnLending?: boolean;
}) => {
  // Early return if no tokenInfo or protocolInfo
  // This happens when there's no account or no address
  const intl = useIntl();
  const serverOrderDepositHost = useContext(EarnServerOrderDepositContext);
  const copy = useEarnDesktopHomeCopy();
  const navigation = useAppNavigation();
  const isExternalForm = isEarnOwnerGuardedAccount(accountId);
  const formOwner = useVerifiedExternalWalletOwner(
    isExternalForm ? accountId : undefined,
  );
  const formOwnerCapability = useMemo(
    () =>
      isExternalForm
        ? {
            isCurrent: formOwner.isCurrent,
            verifyCurrent: formOwner.verifyCurrent,
          }
        : undefined,
    [isExternalForm, formOwner.isCurrent, formOwner.verifyCurrent],
  );
  const hasRequiredData = tokenInfo && protocolInfo;
  const providerName = useMemo(
    () => protocolInfo?.provider ?? '',
    [protocolInfo?.provider],
  );
  const retainedOwnerKey = getDepositTaskOwnerKey({
    accountId,
    accountAddress: protocolInfo?.earnAccount?.accountAddress,
    networkId,
    provider: providerName,
    vault: protocolInfo?.vault,
  });
  const retained = useRetainedDepositTask(
    retainedOwnerKey,
    onTaskRecoveryComplete,
  );
  const isEtherFiProvider = earnUtils.isEtherFiProvider({ providerName });
  const retainedTask =
    retained.status === 'ready' &&
    (!isEtherFiProvider || hasUncertainTransaction(retained.value.task))
      ? retained.value
      : null;
  const earnProtocol = useMemo(
    () => getEarnProtocol(providerName),
    [providerName],
  );
  const stakeAssetPolicy = earnProtocol.getStakeAssetPolicy();
  const stakePresentation = earnProtocol.getStakePresentation();
  const isPendleProvider = stakePresentation.transactionLayout === 'market';
  const stakeTracking = earnProtocol.getOrderTrackingPolicy();
  const borrowProviderDisplayName = useMemo(() => {
    if (
      protocolInfo?.providerDetail.name &&
      protocolInfo.providerDetail.name !== providerName
    ) {
      return protocolInfo.providerDetail.name;
    }
    return earnUtils.getEarnProviderName({
      providerName,
    });
  }, [protocolInfo?.providerDetail.name, providerName]);
  // The token Pendle's form last bought with, or picked in its own list
  const [selectedStakeAsset, setSelectedStakeAsset] = useState<
    IEarnTokenItem | undefined
  >(undefined);
  const stakeAssetsSymbol = useMemo(
    () =>
      earnProtocol.resolveStakeRequestSymbol({
        protocolSymbol: protocolInfo?.symbol,
      }),
    [earnProtocol, protocolInfo?.symbol],
  );
  const borrowApiCtx = useBorrowApiParams({
    useBorrowApi,
    networkId,
    provider: providerName,
    marketAddress: borrowMarketAddress,
    reserveAddress: borrowReserveAddress,
    accountId,
    action: borrowAction,
  });
  const isBorrowStake =
    borrowApiCtx.isBorrow &&
    (borrowApiCtx.borrowApiParams.action === 'supply' ||
      borrowApiCtx.borrowApiParams.action === 'borrow');
  // Direct supply renders Borrow's own footer. Keep the receipt mounted, but
  // remove the submit handler too in case a pending amount check completes.
  const catalogSupplyBlocked =
    borrowAction === 'supply' &&
    footerActionOverride?.isCatalogOfferUnavailable;
  const borrowDelegationApproveTarget = useMemo(() => {
    if (
      !borrowApiCtx.isBorrow ||
      borrowApiCtx.borrowApiParams.action !== 'borrow' ||
      protocolInfo?.borrowAllowance === undefined
    ) {
      return undefined;
    }

    const { provider, marketAddress, reserveAddress } =
      borrowApiCtx.borrowApiParams;
    return {
      accountId,
      networkId,
      provider,
      marketAddress,
      reserveAddress,
      allowance: protocolInfo.borrowAllowance,
    };
  }, [accountId, borrowApiCtx, networkId, protocolInfo?.borrowAllowance]);

  const nativeWrapSelectedRef = useRef(false);
  const {
    result: stakeAssetsList,
    isLoading: isStakeAssetsLoading,
    run: retryStakeAssets,
    scopeKey: stakeAssetsScopeKey,
    wrappedToken,
    isWrappedTokenLoading,
    retryWrappedToken,
    trackSubmittedTransaction,
  } = useStakeAssets({
    enabled: Boolean(hasRequiredData && stakeAssetPolicy.selection !== 'fixed'),
    accountId,
    networkId,
    providerName,
    symbol: stakeAssetsSymbol,
    vault: protocolInfo?.vault,
    nativeWrapSelectedRef,
  });

  const selectableStakeAssets = useMemo(() => {
    return stakeAssetsList?.scopeKey === stakeAssetsScopeKey &&
      stakeAssetsList.isCurrentScope()
      ? stakeAssetsList.assets
      : [];
  }, [stakeAssetsList, stakeAssetsScopeKey]);
  const hasCurrentStakeAssets = Boolean(
    stakeAssetsList?.scopeKey === stakeAssetsScopeKey &&
    stakeAssetsList.isCurrentScope(),
  );
  const isStakeAssetRefreshing = Boolean(
    hasCurrentStakeAssets &&
    stakeAssetsList?.status === 'success' &&
    isStakeAssetsLoading === true,
  );
  const stakeAssetsError =
    stakeAssetPolicy.assetError === 'always' &&
    isStakeAssetsLoading !== true &&
    stakeAssetsList?.scopeKey === stakeAssetsScopeKey &&
    stakeAssetsList.isCurrentScope() &&
    stakeAssetsList.status === 'error';

  const reconciledStakeAssetsRef = useRef(selectableStakeAssets);

  const isWaitingForStakeAsset =
    Boolean(hasRequiredData && accountId && stakeAssetsSymbol) &&
    !isBorrowStake &&
    stakeAssetPolicy.selection !== 'fixed' &&
    (stakeAssetPolicy.assetResolution === 'initial-token'
      ? (isStakeAssetsLoading !== false && !isStakeAssetRefreshing) ||
        Boolean(
          stakeAssetsList &&
          (stakeAssetsList.scopeKey !== stakeAssetsScopeKey ||
            !stakeAssetsList.isCurrentScope()),
        )
      : (!selectedStakeAsset && isStakeAssetsLoading !== false) ||
        (selectableStakeAssets.length > 0 &&
          (!selectedStakeAsset ||
            (reconciledStakeAssetsRef.current !== selectableStakeAssets &&
              !selectableStakeAssets.some((asset) =>
                isSameStakeAsset(asset, selectedStakeAsset),
              )))));

  // Pay with, for deposits and supplies (not borrowing)
  const canPayWith =
    Boolean(payWith) &&
    !(
      borrowApiCtx.isBorrow && borrowApiCtx.borrowApiParams.action === 'borrow'
    );
  // Pay with's picker read ahead while the form shows (its code, the
  // network, the wallet's address there and the network's tokens), so its
  // first open is complete. The currency and the DeFi tokens switch as the
  // form opens: the switch changing in the picker is the picker's to read
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ swapShowLpTokensOnly }] = useTokenSelectorFilterPersistAtom();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const pickerPrefsRef = useRef({
    currencyId: currencyInfo.id,
    showLpTokensOnly: swapShowLpTokensOnly,
    // The picker's own test for its two-column layout
    isWide: isEarnDesktopDesign,
  });
  // The page's token: Pendle's form token is the one its buy side starts on
  // (USDC for PT-sUSD3), which isn't the token the page is for
  const depositSymbol = protocolInfo?.symbol || tokenInfo?.token.symbol || '';
  // The Earn window's Pay with lists every network's tokens (11-05)
  const isPayAcrossNetworks = canPayWith && Boolean(payWith?.acrossNetworks);
  const payWithDepositToken =
    tokenInfo?.token &&
    tokenInfo.token.symbol.toLowerCase() === depositSymbol.toLowerCase()
      ? tokenInfo.token
      : undefined;
  const protocolExecutesStake = earnUtils.isProtocolExecutedStake({
    providerName,
  });
  const confirmedWrappedStakeAsset = useMemo(
    () =>
      hasCurrentStakeAssets &&
      stakeAssetsList?.status === 'success' &&
      stakeAssetPolicy.selection === 'wrapped'
        ? resolveWrappedStakeAsset({
            assets: selectableStakeAssets,
            networkId,
            providerName,
          })
        : undefined,
    [
      hasCurrentStakeAssets,
      networkId,
      providerName,
      selectableStakeAssets,
      stakeAssetPolicy.selection,
      stakeAssetsList?.status,
    ],
  );
  const wrappedStakeAsset = useMemo(() => {
    if (stakeAssetPolicy.selection !== 'wrapped') {
      return undefined;
    }
    return (
      resolveWrappedStakeAsset({
        assets: selectableStakeAssets,
        networkId,
        providerName,
      }) ?? (wrappedToken ? { info: wrappedToken } : undefined)
    );
  }, [
    stakeAssetPolicy.selection,
    selectableStakeAssets,
    networkId,
    providerName,
    wrappedToken,
  ]);
  const canonicalWrappedSpec = useMemo(
    () =>
      !isBorrowStake
        ? getWrappedStakeTokenSpec({ providerName, networkId })
        : undefined,
    [isBorrowStake, networkId, providerName],
  );
  const [isSwapFundingHeld, setIsSwapFundingHeld] = useState(false);
  const wrappedAssetScopeKey = JSON.stringify([
    accountId,
    networkId,
    providerName.toLowerCase(),
    normalizeTaskAccountAddress(networkId, protocolInfo?.vault),
    Boolean(tokenInfo?.token.isNative),
  ]);
  const lastConfirmedSelectableAssetsRef = useRef<
    { scopeKey: string; assets: IEarnTokenItem[] } | undefined
  >(undefined);
  const lastConfirmedWrappedAssetRef = useRef<
    { scopeKey: string; asset: IEarnTokenItem } | undefined
  >(undefined);
  if (hasCurrentStakeAssets && stakeAssetsList?.status === 'success') {
    lastConfirmedSelectableAssetsRef.current = {
      scopeKey: wrappedAssetScopeKey,
      assets: selectableStakeAssets,
    };
    if (confirmedWrappedStakeAsset) {
      lastConfirmedWrappedAssetRef.current = {
        scopeKey: wrappedAssetScopeKey,
        asset: confirmedWrappedStakeAsset,
      };
    } else if (!isSwapFundingHeld) {
      lastConfirmedWrappedAssetRef.current = undefined;
    }
  } else {
    if (
      lastConfirmedSelectableAssetsRef.current?.scopeKey !==
      wrappedAssetScopeKey
    ) {
      lastConfirmedSelectableAssetsRef.current = undefined;
    }
    if (
      lastConfirmedWrappedAssetRef.current?.scopeKey !== wrappedAssetScopeKey
    ) {
      lastConfirmedWrappedAssetRef.current = undefined;
    }
  }
  const retainedSelectableStakeAssets = useMemo(
    () =>
      selectableStakeAssets.length > 0 ||
      stakeAssetsList?.status === 'success' ||
      lastConfirmedSelectableAssetsRef.current?.scopeKey !==
        wrappedAssetScopeKey
        ? selectableStakeAssets
        : lastConfirmedSelectableAssetsRef.current.assets,
    [selectableStakeAssets, stakeAssetsList?.status, wrappedAssetScopeKey],
  );
  const retainedConfirmedWrappedAsset =
    confirmedWrappedStakeAsset ??
    (lastConfirmedWrappedAssetRef.current?.scopeKey === wrappedAssetScopeKey &&
    (stakeAssetsList?.status !== 'success' || isSwapFundingHeld)
      ? lastConfirmedWrappedAssetRef.current.asset
      : undefined);
  const wrappedSwapSpec = useMemo(
    () => (tokenInfo?.token.isNative ? canonicalWrappedSpec : undefined),
    [canonicalWrappedSpec, tokenInfo?.token.isNative],
  );
  const wrappedSwapToken = useMemo<IEarnTokenInfo['token'] | undefined>(() => {
    if (
      !wrappedSwapSpec ||
      !tokenInfo?.token ||
      !retainedConfirmedWrappedAsset?.info
    ) {
      return undefined;
    }
    return {
      ...tokenInfo.token,
      ...retainedConfirmedWrappedAsset.info,
      address: wrappedSwapSpec.address,
      symbol: wrappedSwapSpec.symbol,
      decimals: wrappedSwapSpec.decimals,
      isNative: false,
    };
  }, [retainedConfirmedWrappedAsset?.info, tokenInfo?.token, wrappedSwapSpec]);
  // The tokens Pendle and wrapped-ETH staking take in themselves, as the form's
  // pay mode reads them
  const takesSelectableAssets =
    isPendleProvider || stakeAssetPolicy.selection === 'wrapped';
  const payZapInputs = useMemo(
    () =>
      takesSelectableAssets
        ? retainedSelectableStakeAssets.map((asset) => ({
            address: asset.info.address,
            isNative: asset.info.isNative,
          }))
        : undefined,
    [retainedSelectableStakeAssets, takesSelectableAssets],
  );
  const pay = usePayTokens({
    accountId,
    indexedAccountId: tokenInfo?.indexedAccountId,
    networkId,
    depositSymbol,
    depositToken: payWithDepositToken,
    swapOutputToken: wrappedSwapToken,
    enabled: canPayWith && Boolean(depositSymbol),
    acrossNetworks: isPayAcrossNetworks,
    zapInputs: payZapInputs,
    supportsSwapFunding: !protocolExecutesStake,
    supportsStandaloneSwap:
      isEarnDesktopDesignPlatform() || isPayAcrossNetworks,
  });
  // Where the deposit's own token is the only one that pays (a protocol that
  // runs the stake itself; on one network, a swap whose output the form
  // can't check), Pay with shows it with no picker to open. Across networks
  // every other token stays a pick: the form bridges it over first
  const canPickPayToken = pay.canPickOtherTokens;
  const payPickerScope = useCommittedEarnScopeGuard(
    JSON.stringify([
      accountId,
      networkId,
      providerName,
      protocolInfo?.vault,
      borrowMarketAddress,
      borrowReserveAddress,
      pay.owner?.token,
      pay.owner?.revision,
    ]),
  );
  const payPickerRevision = useRef(0);
  const [paySelection, setPaySelection] = useState<{
    scope: typeof payPickerScope;
    isAccepted: boolean;
  }>();
  const isPaymentSelectionBlocked =
    paySelection?.scope === payPickerScope && !paySelection.isAccepted;
  const isPaymentIntentCurrent = useMemo(() => {
    const isCurrent = payPickerScope.capture();
    return () =>
      isCurrent() &&
      !(paySelection?.scope === payPickerScope && !paySelection.isAccepted);
  }, [payPickerScope, paySelection]);
  // Pay with's own tokens by address, which the picker lists also where
  // Swap files them under DeFi tokens. Joined, so a balance refresh that
  // keeps the same tokens changes nothing
  const payTokenAddressesKey = useMemo(
    () =>
      pay.heldTokens
        .filter((item) => item.networkId === networkId)
        .map(getPayTokenAddress)
        .filter(Boolean)
        .join(','),
    [networkId, pay.heldTokens],
  );
  useEffect(() => {
    if (!canPayWith) {
      return;
    }
    void preloadEarnPayWithTokenSelect();
    void readPayWithPickerNetwork(networkId);
    if (pay.isExternalOwner) return;
    void readPayWithPickerAccountAddress({ accountId, networkId });
    void warmPayWithPickerTokens({
      accountId,
      networkId,
      ...pickerPrefsRef.current,
      payTokenAddresses: payTokenAddressesKey
        ? payTokenAddressesKey.split(',')
        : [],
    });
  }, [
    accountId,
    canPayWith,
    networkId,
    pay.isExternalOwner,
    payTokenAddressesKey,
  ]);
  // The start amount goes to the first form shown. One opened by picking
  // another token in Pay with starts empty, as before
  const [startAmount, setStartAmount] = useState(initialAmount);
  // Under the deposit modal's protocol slot, another protocol remounts the
  // input below; it starts from what was typed, so the amount stays put
  const typedAmountRef = useRef(initialAmount);
  const typedAmountPaySymbolRef = useRef<string | undefined>(
    initialAmount ? payWith?.initialAmountPaySymbol?.toUpperCase() : undefined,
  );
  const currentActualPaySymbolRef = useRef<string | undefined>(
    payWith?.initialAmountPaySymbol?.toUpperCase(),
  );
  const isPayAuthoritativeRef = useRef(true);
  const startAmountRef = useRef(initialAmount);
  startAmountRef.current = startAmount;
  const [payCurrencyResetEpoch, setPayCurrencyResetEpoch] = useState(0);
  const handleAmountChange = useCallback(
    (value: string) => {
      if (
        (isExternalForm && !formOwnerCapability?.isCurrent()) ||
        (canPayWith && pay.isExternalOwner && !pay.owner?.isCurrent())
      ) {
        return;
      }
      const previousAmount =
        typedAmountRef.current ?? startAmountRef.current ?? '';
      // The amount input normalizes trailing zeroes on mount.
      const isMountEcho =
        value !== '' &&
        !!previousAmount &&
        new BigNumber(value).eq(previousAmount);
      typedAmountRef.current = value;
      if (value === '') {
        setStartAmount(undefined);
        typedAmountPaySymbolRef.current = undefined;
      } else {
        setStartAmount((prev) => (prev === undefined ? prev : value));
        if (
          isMountEcho &&
          !isPayAuthoritativeRef.current &&
          typedAmountPaySymbolRef.current
        ) {
          // Keep restored draft currency across mount echoes until fresh
          // wallet balances confirm the actual payment token.
        } else {
          typedAmountPaySymbolRef.current = currentActualPaySymbolRef.current;
        }
      }
      onAmountChange?.(value);
    },
    [
      canPayWith,
      formOwnerCapability,
      isExternalForm,
      onAmountChange,
      pay.isExternalOwner,
      pay.owner,
    ],
  );
  const rawInputStartAmount = offerSwitch
    ? typedAmountRef.current
    : startAmount;
  const [ownPayKey, setOwnPayKey] = useState<string>();
  const payKey = payWith?.onSelectedKeyChange ? payWith.selectedKey : ownPayKey;
  const setPayKey = payWith?.onSelectedKeyChange ?? setOwnPayKey;
  // A whole payment across on its way keeps what it pays with, whatever its
  // balance or the default now, so the form stays to hand over what lands
  // (12-10)
  const [heldPayToken, setHeldPayToken] = useState<IEarnRouterPayToken>();
  const isUSDai = earnUtils.isUSDaiProvider({ providerName });
  const prefersUsdAiUsdc =
    payKey === USD_AI_USDC_PAY_KEY &&
    networkId === getNetworkIdsMap().arbitrum &&
    isUSDai;
  const payToken = useMemo(() => {
    if (!canPayWith) {
      return undefined;
    }
    if (heldPayToken) {
      return (
        findPayToken(pay.tokens, heldPayToken.key) ?? {
          ...heldPayToken,
          amount: '0',
          fiatValueUsd: '0',
          isHoldingFallback: true,
        }
      );
    }
    if (prefersUsdAiUsdc) {
      return toPickedPayToken({
        token: getUSDaiUsdcToken(),
        tokens: pay.tokens,
        accountId,
        depositSymbol,
        depositNetworkId: networkId,
      });
    }
    const picked = findPayToken(pay.tokens, payKey);
    if (picked) {
      return picked;
    }
    // Comparing a kind: the token Pay with stays on. Across networks, where
    // the wallet holds most of it, as a token's own default is (11-05)
    const preferSymbol = payWith?.preferSymbol?.toLowerCase();
    if (isUSDai) {
      const deposit = pay.tokens.find((item) => item.isDepositToken);
      const usdc = pay.heldTokens.find(
        (item) =>
          item.networkId === networkId &&
          getUSDaiPaymentToken({
            networkId: item.networkId,
            address: item.token.address,
            isNative: item.token.isNative,
          }) === 'USDC',
      );
      if (payWith?.preferDepositToken) return deposit;
      return preferSymbol === 'usdc' ? (usdc ?? deposit) : (deposit ?? usdc);
    }
    const preferred = preferSymbol
      ? pay.heldTokens.find(
          (item) => item.token.symbol.toLowerCase() === preferSymbol,
        )
      : undefined;
    if (preferred && isPayAcrossNetworks && preferSymbol) {
      return (
        pickDefaultPayTokenAcrossNetworks(
          pay.heldTokens.filter(
            (item) => item.token.symbol.toLowerCase() === preferSymbol,
          ),
          preferSymbol,
          pay.funding,
        ) ?? preferred
      );
    }
    if (preferred) {
      return preferred;
    }
    if (!payWith?.preferDepositToken) {
      return pay.defaultToken;
    }
    // The deposit's own token; across networks, else the same token where
    // the wallet holds most of it (the list's next), bridged over
    const depositKey = depositSymbol.toLowerCase();
    return (
      pay.heldTokens.find((item) => item.isDepositToken) ??
      (isPayAcrossNetworks && depositKey
        ? pay.heldTokens.find(
            (item) => item.token.symbol.toLowerCase() === depositKey,
          )
        : undefined)
    );
  }, [
    canPayWith,
    depositSymbol,
    heldPayToken,
    isPayAcrossNetworks,
    isUSDai,
    pay.defaultToken,
    pay.funding,
    pay.heldTokens,
    pay.tokens,
    accountId,
    networkId,
    prefersUsdAiUsdc,
    payKey,
    payWith?.preferDepositToken,
    payWith?.preferSymbol,
  ]);
  // The amount box says what it takes, so the action's name stays on the tab
  // and the button: with Pay with on, the deposit itself on its own token,
  // what is paid on another (12-10). A lending market's is a supply, in its
  // button's own word: the server's for the market where it sends one (its
  // Chinese is not the app's "Supply"), so the box and the button under it
  // never say two things (12-11)
  let payInputTitle = intl.formatMessage({ id: ETranslations.content__amount });
  if (canPayWith) {
    let ownTitle = intl.formatMessage({ id: ETranslations.earn_deposit });
    if (isBorrowStake) {
      ownTitle =
        borrowActionLabel ??
        intl.formatMessage({ id: ETranslations.defi_supply });
    }
    payInputTitle =
      payToken && !payToken.isDepositToken
        ? intl.formatMessage({ id: ETranslations.global_pay })
        : ownTitle;
  }
  // Told to the deposit modal, which marks the protocols a swap comes before
  const onPayTokenChange = payWith?.onTokenChange;
  const payTokenNetworkId = payToken?.networkId || networkId;
  const isPayTokenPicked =
    prefersUsdAiUsdc ||
    Boolean(heldPayToken && payKey === heldPayToken.key) ||
    Boolean(findPayToken(pay.tokens, payKey));
  const hasResolvedSelectableAssets =
    takesSelectableAssets &&
    ((hasCurrentStakeAssets && stakeAssetsList?.status === 'success') ||
      retainedSelectableStakeAssets.length > 0);
  const directPayInputs = hasResolvedSelectableAssets
    ? payZapInputs
    : undefined;
  // After a swap paid for the deposit: the deposit form takes over on the
  // tokens it brought in, filled with them and pressed once by itself, as
  // the swap's press asked. Only for the provider the swap was for; picking
  // another token in Pay with ends it
  const [storedHandoff, setHandoff] = useState<{
    amount: string;
    balance?: string;
    target: string;
    autoSubmitKey?: number;
    fundingKey: string;
    fundingTxId: string;
    funding?: Parameters<
      ComponentProps<typeof EarnRouterSwapDepositForm>['onSwapped']
    >[0]['funding'];
    ownerScope?: string;
    ownerRevision?: string;
    stakeToken?: IEarnTokenInfo['token'];
  }>();
  const rawPayMode = resolvePayMode({
    payToken,
    takesOtherTokens: Boolean(payZapInputs?.length),
    zapInputs: payZapInputs,
    depositNetworkId: isPayAcrossNetworks ? networkId : undefined,
  });
  const zapSelectedStakeAsset = useMemo(() => {
    if (
      rawPayMode !== 'zap' ||
      !payToken ||
      (payToken.networkId || networkId) !== networkId ||
      stakeAssetPolicy.selection === 'fixed'
    ) {
      return undefined;
    }
    const selectedPayAddress = normalizeEarnPayTokenAddress({
      networkId,
      address: payToken.token.address,
      isNative: payToken.token.isNative,
    });
    return retainedSelectableStakeAssets.find(
      (asset) =>
        Boolean(asset.info.isNative) === Boolean(payToken.token.isNative) &&
        (Boolean(payToken.token.isNative) || Boolean(selectedPayAddress)) &&
        normalizeEarnPayTokenAddress({
          networkId,
          address: asset.info.address,
          isNative: asset.info.isNative,
        }) === selectedPayAddress,
    );
  }, [
    networkId,
    payToken,
    rawPayMode,
    retainedSelectableStakeAssets,
    stakeAssetPolicy.selection,
  ]);
  const hasValidStoredWrappedStakeToken = Boolean(
    storedHandoff?.stakeToken &&
    isValidWrappedStakeToken({
      providerName,
      networkId,
      token: storedHandoff.stakeToken,
    }),
  );
  const usesWrappedSwapFunding =
    hasValidStoredWrappedStakeToken ||
    (Boolean(wrappedSwapToken) &&
      !storedHandoff &&
      rawPayMode === 'swapThenDeposit');
  // Keep tracking a sent order, but invalidate its preflight if the vault
  // stops accepting the target asset, even if it returns before the quote.
  const checkFundingAsset =
    usesWrappedSwapFunding || (isEtherFiProvider && !isBorrowStake);
  const fundingToken = usesWrappedSwapFunding
    ? wrappedSwapToken
    : payWithDepositToken;
  const fundingAssetId = checkFundingAsset
    ? getEarnPaymentAssetId({
        networkId,
        address: fundingToken?.address,
        isNative: fundingToken?.isNative,
      })
    : undefined;
  const canFundAsset = usesWrappedSwapFunding
    ? Boolean(confirmedWrappedStakeAsset)
    : Boolean(
        fundingAssetId &&
        hasCurrentStakeAssets &&
        stakeAssetsList?.status === 'success' &&
        selectableStakeAssets.some(
          ({ info }) =>
            getEarnPaymentAssetId({
              networkId: info.networkId || networkId,
              address: info.address,
              isNative: info.isNative,
            }) === fundingAssetId,
        ),
      );
  const fundingAssetScope = useCommittedEarnScopeGuard(
    JSON.stringify([
      wrappedAssetScopeKey,
      usesWrappedSwapFunding,
      fundingAssetId,
      canFundAsset,
    ]),
  );
  const fundingAssetGuard = useMemo(
    () => ({
      available: canFundAsset,
      isCurrent: () => canFundAsset && fundingAssetScope.isCurrent(),
    }),
    [canFundAsset, fundingAssetScope],
  );
  const resolvedWrappedSwapToken = hasValidStoredWrappedStakeToken
    ? storedHandoff?.stakeToken
    : wrappedSwapToken;
  const fundingDepositToken = usesWrappedSwapFunding
    ? resolvedWrappedSwapToken
    : (zapSelectedStakeAsset?.info ?? tokenInfo?.token);
  const buildHandoffTargetForToken = useCallback(
    (targetToken?: Pick<IToken, 'address' | 'isNative'>) =>
      JSON.stringify([
        accountId,
        networkId,
        normalizeTaskAccountAddress(
          networkId,
          protocolInfo?.earnAccount?.accountAddress,
        ),
        providerName.toLowerCase(),
        normalizeTaskAccountAddress(networkId, protocolInfo?.vault),
        normalizeTaskAccountAddress(networkId, borrowMarketAddress),
        normalizeTaskAccountAddress(networkId, borrowReserveAddress),
        normalizeTaskAccountAddress(networkId, targetToken?.address),
        Boolean(targetToken?.isNative),
      ]),
    [
      accountId,
      borrowMarketAddress,
      borrowReserveAddress,
      networkId,
      protocolInfo?.earnAccount?.accountAddress,
      protocolInfo?.vault,
      providerName,
    ],
  );
  const handoffTarget = buildHandoffTargetForToken(fundingDepositToken);
  const handoffOwnerScope = pay.isExternalOwner ? pay.owner?.token : 'legacy';
  const handoffOwnerRevision = pay.isExternalOwner
    ? pay.owner?.revision
    : undefined;
  const handoffScope = useCommittedEarnScopeGuard(
    JSON.stringify([handoffTarget, handoffOwnerScope, handoffOwnerRevision]),
  );
  const earnAccount = protocolInfo?.earnAccount;
  const destinationAccountAddress =
    earnAccount?.accountId === accountId && earnAccount.networkId === networkId
      ? earnAccount.accountAddress
      : undefined;
  const primaryDestinationKey =
    canPayWith && destinationAccountAddress && fundingDepositToken
      ? JSON.stringify(['earn-deposit', handoffTarget])
      : undefined;
  const alternateRecoveryToken = useMemo<
    Pick<IToken, 'address' | 'isNative'> | undefined
  >(() => {
    if (!canonicalWrappedSpec || !fundingDepositToken) return undefined;
    if (fundingDepositToken.isNative) {
      return { address: canonicalWrappedSpec.address, isNative: false };
    }
    const normalizedFunding = normalizeEarnPayTokenAddress({
      networkId,
      address: fundingDepositToken.address,
      isNative: false,
    });
    const normalizedWrapped = normalizeEarnPayTokenAddress({
      networkId,
      address: canonicalWrappedSpec.address,
      isNative: false,
    });
    return normalizedFunding === normalizedWrapped
      ? { address: '', isNative: true }
      : undefined;
  }, [canonicalWrappedSpec, fundingDepositToken, networkId]);
  const secondaryDestinationKey = useMemo(() => {
    if (!canPayWith || !destinationAccountAddress || !alternateRecoveryToken) {
      return undefined;
    }
    const candidate = JSON.stringify([
      'earn-deposit',
      buildHandoffTargetForToken(alternateRecoveryToken),
    ]);
    return candidate !== primaryDestinationKey ? candidate : undefined;
  }, [
    alternateRecoveryToken,
    buildHandoffTargetForToken,
    canPayWith,
    destinationAccountAddress,
    primaryDestinationKey,
  ]);
  const destinationKeysToCheck = useMemo(
    () =>
      [primaryDestinationKey, secondaryDestinationKey].filter(
        (key): key is string => Boolean(key),
      ),
    [primaryDestinationKey, secondaryDestinationKey],
  );
  const primaryDestination = useEarnFunding(primaryDestinationKey);
  const secondaryDestination = useEarnFunding(secondaryDestinationKey);
  const destinationKey =
    !primaryDestination && secondaryDestination
      ? secondaryDestinationKey
      : primaryDestinationKey;
  const destination = primaryDestination ?? secondaryDestination;
  const [consumedHandoffs, setConsumedHandoffs] = useState<
    Set<NonNullable<typeof storedHandoff>>
  >(() => new Set());
  const handoffSequenceRef = useRef(0);
  const handoff = useMemo(() => {
    if (
      !storedHandoff ||
      storedHandoff.target !== handoffTarget ||
      storedHandoff.ownerScope !== handoffOwnerScope ||
      (pay.isExternalOwner && !pay.owner?.isCurrent())
    )
      return undefined;
    return storedHandoff.ownerRevision === handoffOwnerRevision
      ? storedHandoff
      : { ...storedHandoff, autoSubmitKey: undefined, funding: undefined };
  }, [
    handoffOwnerRevision,
    handoffOwnerScope,
    handoffTarget,
    pay.isExternalOwner,
    pay.owner,
    storedHandoff,
  ]);
  useEffect(() => {
    setHandoff((prev) =>
      prev && prev.target !== handoffTarget ? undefined : prev,
    );
  }, [handoffTarget]);
  const handleAutoSubmit = useCallback(() => {
    if (!storedHandoff) return;
    setConsumedHandoffs((previous) => {
      if (previous.has(storedHandoff)) return previous;
      return new Set(previous).add(storedHandoff);
    });
  }, [storedHandoff]);
  const [isCheckingDestination, setIsCheckingDestination] = useState(false);
  const destinationCheckRef = useRef<
    { key: string; promise?: Promise<void> } | undefined
  >(undefined);
  const captureDestinationScope = useCallback(() => {
    const scopeIsCurrent = handoffScope.capture();
    return () =>
      scopeIsCurrent() &&
      (!pay.isExternalOwner || Boolean(pay.owner?.isCurrent()));
  }, [handoffScope, pay.isExternalOwner, pay.owner]);
  const reconcileDestination = useCallback(
    async (targetDepositKey = destinationKey) => {
      if (!targetDepositKey || !destinationAccountAddress) return;
      const checkKey = JSON.stringify([
        targetDepositKey,
        accountId,
        networkId,
        handoffOwnerScope,
        handoffOwnerRevision,
        normalizeTaskAccountAddress(networkId, destinationAccountAddress),
      ]);
      // A Recheck joins the check already running for the same record
      const running = destinationCheckRef.current;
      if (running?.key === checkKey) return running.promise;
      const request: { key: string; promise?: Promise<void> } = {
        key: checkKey,
      };
      destinationCheckRef.current = request;
      const isCurrent = captureDestinationScope();
      setIsCheckingDestination(true);
      request.promise = (async () => {
        try {
          await reconcileEarnFundingContinuation({
            depositKey: targetDepositKey,
            accountId,
            networkId,
            accountAddress: destinationAccountAddress,
          });
        } catch (error) {
          defaultLogger.staking.page.workflowDiagnostic(
            {
              flow: 'funding',
              step: 'recheckDestinationContinuation',
              reason: 'failed',
              networkId,
            },
            error,
          );
          if (isCurrent()) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.global_an_error_occurred,
              }),
            });
          }
        } finally {
          if (destinationCheckRef.current === request) {
            destinationCheckRef.current = undefined;
            if (isCurrent()) setIsCheckingDestination(false);
          }
        }
      })();
      return request.promise;
    },
    [
      accountId,
      captureDestinationScope,
      destinationAccountAddress,
      destinationKey,
      handoffOwnerScope,
      handoffOwnerRevision,
      intl,
      networkId,
    ],
  );
  useEffect(
    () => setIsCheckingDestination(false),
    [destinationKey, handoffOwnerScope, handoffOwnerRevision],
  );
  // A claim with no hash is looked up by its uuid: a send whose result was
  // lost is found there, and goes on as the pending deposit it is
  const trackedDestinationTxId =
    (destination && 'txId' in destination ? destination.txId : undefined) ??
    (destination?.status === 'unknown'
      ? destination.destinationRecovery?.uuid
      : undefined);
  useEffect(() => {
    if (trackedDestinationTxId && !handoff) void reconcileDestination();
  }, [handoff, reconcileDestination, trackedDestinationTxId]);
  const isRecoveryBlocked = Boolean(destination && !handoff);
  let pendingDestinationNotice: ReactElement | undefined;
  if (
    destination?.status === 'submitted' ||
    destination?.status === 'funded' ||
    (destination?.status === 'unknown' && destination.destinationRecovery)
  ) {
    pendingDestinationNotice = (
      <Notice
        type="warning"
        title={intl.formatMessage({
          id: ETranslations.earn_pending_transactions_data_out_of_sync,
        })}
        action={{
          primary: intl.formatMessage({
            id: ETranslations.global_refresh,
          }),
          onPrimaryPress: () => {
            if (!isCheckingDestination) void reconcileDestination();
          },
        }}
      />
    );
  }
  const stakeBeforeFooter = pendingDestinationNotice ? (
    <>
      {beforeFooter}
      {pendingDestinationNotice}
    </>
  ) : (
    beforeFooter
  );
  // What a swap buys: the provider form's own token. Pendle's is its buy
  // side's (USDC for PT-sUSDe), not the page's, so the swap path names it by
  // itself and the hand-off pays with it
  const swapTokenAddress = fundingDepositToken
    ? normalizeEarnPayTokenAddress({
        networkId,
        address: fundingDepositToken.address,
        isNative: fundingDepositToken.isNative,
      })
    : undefined;
  // Pay with moves to the token the swap brought once the wallet lists it
  const handoffPayKey = pay.heldTokens.find((item) =>
    isPendleProvider || usesWrappedSwapFunding
      ? item.networkId === networkId &&
        getPayTokenAddress(item) === swapTokenAddress
      : item.isDepositToken,
  )?.key;
  const isFormOwnerReady =
    !isExternalForm || Boolean(formOwnerCapability?.isCurrent());
  useEffect(() => {
    if (
      handoff &&
      handoffPayKey &&
      payKey !== handoffPayKey &&
      isFormOwnerReady &&
      (!isExternalForm || formOwnerCapability?.isCurrent())
    ) {
      setPayKey(handoffPayKey);
    }
  }, [
    formOwnerCapability,
    handoff,
    handoffPayKey,
    isExternalForm,
    isFormOwnerReady,
    payKey,
    setPayKey,
  ]);
  const activeHandoffToken = handoff
    ? (handoff.stakeToken ?? fundingDepositToken ?? tokenInfo?.token)
    : undefined;
  // Pay with's picker: Swap's, kept to this network, in a modal over the
  // form. Picking another token starts the amount over, as an amount of the
  // last token means nothing in this one
  const handlePickPayToken = useCallback(
    async (token: IEarnPayWithToken, isSelectionCurrent: () => boolean) => {
      const isPickCurrent = () =>
        isSelectionCurrent() &&
        (!isExternalForm || Boolean(formOwnerCapability?.isCurrent())) &&
        (!pay.isExternalOwner || Boolean(pay.owner?.isCurrent())) &&
        (!pay.owner || pay.owner.isCurrent());
      if (!isPickCurrent()) return;
      // A pick on another network pays from the wallet's account there
      const pickNetworkId = token.networkId || networkId;
      let sourceAccountId =
        token.payWithAccountId ??
        (pickNetworkId === networkId
          ? accountId
          : pay.heldTokens.find(
              (held) => held.networkId === pickNetworkId && held.accountId,
            )?.accountId);
      if (!sourceAccountId) {
        const owner = pay.owner;
        if (
          (pay.isExternalOwner &&
            (!owner ||
              !owner.isCurrent() ||
              !(await owner.verifyCurrent()) ||
              !owner.isCurrent())) ||
          !isPickCurrent()
        )
          return;
        const source = await backgroundApiProxy.serviceStaking
          .getEarnAccount({
            accountId,
            networkId: pickNetworkId,
            indexedAccountId: tokenInfo?.indexedAccountId,
          })
          .catch(() => undefined);
        if (
          (owner &&
            (!owner.isCurrent() ||
              !(await owner.verifyCurrent()) ||
              !owner.isCurrent())) ||
          !isPickCurrent()
        )
          return;
        if (
          !source?.accountId ||
          (pay.isExternalOwner && source.accountId !== accountId)
        ) {
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.global_failed }),
          });
          return;
        }
        sourceAccountId = source.accountId;
      }
      if (!isPickCurrent()) return;
      const item = toPickedPayToken({
        token:
          token.payWithAccountId || pickNetworkId === networkId
            ? token
            : { ...token, balanceParsed: '0', fiatValue: '0' },
        tokens: pay.heldTokens,
        depositToken: payWithDepositToken,
        depositSymbol,
        depositNetworkId: isPayAcrossNetworks ? networkId : undefined,
        accountId: sourceAccountId,
      });
      if (!pay.heldTokens.some((held) => held.key === item.key)) {
        rememberPickedPayToken(
          pickNetworkId,
          item,
          undefined,
          pay.owner,
          pay.pickerOwnerKey,
        );
        if (!isPickCurrent()) return;
        void refreshPickedPayToken({
          accountId: sourceAccountId,
          networkId: pickNetworkId,
          item,
          owner: pay.owner,
          pickerOwnerKey: pay.pickerOwnerKey,
        });
      }
      if (!isPickCurrent()) return;
      const isSameAsActiveToken = activeHandoffToken
        ? item.networkId === networkId &&
          Boolean(item.token.isNative) ===
            Boolean(activeHandoffToken.isNative) &&
          normalizeEarnPayTokenAddress({
            networkId,
            address: item.token.address,
            isNative: item.token.isNative,
          }) ===
            normalizeEarnPayTokenAddress({
              networkId,
              address: activeHandoffToken.address,
              isNative: activeHandoffToken.isNative,
            })
        : item.key === payToken?.key;
      if (isSameAsActiveToken) {
        if (handoff && payKey !== item.key) {
          setPayKey(item.key);
        }
        return true;
      }
      // The form is built again for the new token (another path, its own
      // rows): the modal's height eases through it, as for another protocol
      if (payWith?.onHandoffAmount) {
        payWith.onHandoffAmount({ amount: '', symbol: '' });
      } else {
        onAmountChange?.('');
      }
      if (!isPickCurrent()) return;
      easeModalHeightChanges();
      setHeldPayToken(undefined);
      setStartAmount(undefined);
      typedAmountRef.current = undefined;
      typedAmountPaySymbolRef.current = undefined;
      setHandoff(undefined);
      setPayKey(item.key);
      return true;
    },
    [
      accountId,
      activeHandoffToken,
      depositSymbol,
      formOwnerCapability,
      handoff,
      isPayAcrossNetworks,
      isExternalForm,
      intl,
      networkId,
      onAmountChange,
      pay.heldTokens,
      pay.isExternalOwner,
      pay.owner,
      pay.pickerOwnerKey,
      payKey,
      payToken?.key,
      payWith,
      setPayKey,
      payWithDepositToken,
      tokenInfo?.indexedAccountId,
    ],
  );
  const handleOpenPayWith = useCallback(() => {
    if (!canPickPayToken) return;
    if (pay.isExternalOwner && (!pay.owner || !pay.owner.isCurrent())) return;
    payPickerRevision.current += 1;
    const pickerRevision = payPickerRevision.current;
    const isPickerCurrent = payPickerScope.capture();
    const acrossNetworks = isPayAcrossNetworks && !isUSDai;
    navigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.EarnPayWithTokenSelect,
      params: {
        accountId,
        networkId,
        payTokenAddresses: payTokenAddressesKey
          ? payTokenAddressesKey.split(',')
          : [],
        selectedToken:
          (activeHandoffToken ?? payToken?.token)
            ? {
                address: (activeHandoffToken ?? payToken?.token)?.address ?? '',
                isNative: Boolean(
                  (activeHandoffToken ?? payToken?.token)?.isNative,
                ),
                networkId: activeHandoffToken
                  ? networkId
                  : payToken?.networkId || networkId,
                ...(acrossNetworks
                  ? {
                      payWithAccountId: activeHandoffToken
                        ? accountId
                        : payToken?.accountId,
                    }
                  : undefined),
              }
            : undefined,
        acrossNetworks,
        usdAiOnly: isUSDai,
        externalOwner: pay.owner,
        ...(acrossNetworks
          ? {
              heldTokens: pay.heldTokens.map((item) => ({
                ...toPayTokenSwapToken(item),
                payWithAccountId: item.accountId,
              })),
              accountIdByNetwork: Object.fromEntries(
                pay.heldTokens.flatMap((item) =>
                  item.accountId ? [[item.networkId, item.accountId]] : [],
                ),
              ),
            }
          : {}),
        onSelect: (token: IEarnPayWithToken) => {
          if (
            (isUSDai &&
              !getUSDaiPaymentToken({
                networkId: token.networkId,
                address: token.contractAddress,
                isNative: token.isNative,
              })) ||
            payPickerRevision.current !== pickerRevision ||
            !isPickerCurrent() ||
            (isExternalForm && !formOwnerCapability?.isCurrent()) ||
            (pay.isExternalOwner && !pay.owner?.isCurrent())
          )
            return;
          payPickerRevision.current += 1;
          const selectionRevision = payPickerRevision.current;
          // A picker commit revokes earlier deposit callbacks before any lookup.
          payPickerScope.invalidate();
          handoffSequenceRef.current += 1;
          const isSelectionScopeCurrent = payPickerScope.capture();
          const isSelectionCurrent = () =>
            payPickerRevision.current === selectionRevision &&
            isSelectionScopeCurrent();
          const selection = { scope: payPickerScope, isAccepted: false };
          setPaySelection(selection);
          void handlePickPayToken(token, isSelectionCurrent)
            .then((isAccepted) => {
              if (isAccepted && isSelectionCurrent()) {
                setPaySelection((current) =>
                  current === selection
                    ? { ...selection, isAccepted: true }
                    : current,
                );
              }
            })
            .catch(() => {
              if (isSelectionCurrent())
                Toast.error({
                  title: intl.formatMessage({
                    id: ETranslations.global_failed,
                  }),
                });
            });
        },
      },
    });
  }, [
    accountId,
    activeHandoffToken,
    canPickPayToken,
    formOwnerCapability,
    handlePickPayToken,
    intl,
    isExternalForm,
    isPayAcrossNetworks,
    isUSDai,
    navigation,
    networkId,
    pay.heldTokens,
    pay.isExternalOwner,
    pay.owner,
    payPickerScope,
    payToken,
    payTokenAddressesKey,
  ]);
  // Laid over each form's own token chip
  const payWithTrigger = useMemo(
    () => ({
      testID: PAY_WITH_TRIGGER_TEST_ID,
      ...(canPickPayToken ? undefined : { disabled: true }),
    }),
    [canPickPayToken],
  );
  const payMode = handoff ? 'direct' : rawPayMode;
  // A swap first, or a bridge (a swap on the way where it's another token):
  // both are the swap path's form
  const isSwapPath =
    payMode === 'swapThenDeposit' || payMode === 'bridgeThenDeposit';
  // The form shown before this one: paying with another token brings the
  // swap form's line under the box (it grows in), and paying with the token
  // itself again takes it away (its room closes); the same form drawn again
  // for another protocol keeps it as it was. Pendle's own form has the line
  // too ("You receive"), so between its two forms the line stays
  const lastPayModeRef = useRef(payMode);
  const wasSwapPath =
    lastPayModeRef.current === 'swapThenDeposit' ||
    lastPayModeRef.current === 'bridgeThenDeposit';
  const revealsDepositLine = !isPendleProvider && isSwapPath && !wasSwapPath;
  const collapsesDepositLine = !isPendleProvider && !isSwapPath && wasSwapPath;
  useEffect(() => {
    lastPayModeRef.current = payMode;
  }, [payMode]);
  const { refresh: refreshPayTokens } = pay;
  // Swap's refresh beside a zero balance: the page's balance and Pay with's
  // list, for a token that just came in
  const handleRefreshPayBalance = useCallback(() => {
    onRefreshTokenInfo?.();
    return refreshPayTokens();
  }, [onRefreshTokenInfo, refreshPayTokens]);
  const handleSwapped = useCallback(
    ({
      amount,
      balance,
      fundingKey,
      fundingTxId,
      funding,
    }: Parameters<
      ComponentProps<typeof EarnRouterSwapDepositForm>['onSwapped']
    >[0]) => {
      if (
        !isPaymentIntentCurrent() ||
        (pay.isExternalOwner && !pay.owner?.isCurrent())
      )
        return;
      handoffSequenceRef.current += 1;
      const sequence = handoffSequenceRef.current;
      const landedSymbol = (
        (usesWrappedSwapFunding
          ? resolvedWrappedSwapToken?.symbol
          : fundingDepositToken?.symbol) || depositSymbol
      ).toUpperCase();
      typedAmountPaySymbolRef.current =
        amount && landedSymbol ? landedSymbol : undefined;
      if (landedSymbol) {
        currentActualPaySymbolRef.current = landedSymbol;
      }
      const onHandoffAmount = payWith?.onHandoffAmount;
      if (onHandoffAmount) {
        onHandoffAmount({
          amount,
          symbol: landedSymbol,
          payKey: handoffPayKey,
        });
      } else {
        onAmountChange?.(amount);
      }
      if (
        handoffSequenceRef.current !== sequence ||
        !isPaymentIntentCurrent() ||
        (pay.isExternalOwner && !pay.owner?.isCurrent())
      )
        return;
      setHeldPayToken(undefined);
      setStartAmount(amount);
      typedAmountRef.current = amount;
      typedAmountPaySymbolRef.current =
        amount && landedSymbol ? landedSymbol : undefined;
      setHandoff({
        amount,
        balance,
        target: handoffTarget,
        fundingKey,
        fundingTxId,
        funding,
        ownerScope: handoffOwnerScope,
        ownerRevision: handoffOwnerRevision,
        autoSubmitKey: amount ? sequence : undefined,
        stakeToken: usesWrappedSwapFunding ? wrappedSwapToken : undefined,
      });
      // The page's balance and Pay with's list, as the swap moved both; a
      // bridge moved its own network's too
      onRefreshTokenInfo?.();
      void refreshPayTokens(
        payTokenNetworkId === networkId ? undefined : [payTokenNetworkId],
      );
    },
    [
      depositSymbol,
      fundingDepositToken?.symbol,
      handoffPayKey,
      handoffTarget,
      handoffOwnerScope,
      handoffOwnerRevision,
      isPaymentIntentCurrent,
      networkId,
      onAmountChange,
      onRefreshTokenInfo,
      payTokenNetworkId,
      payWith?.onHandoffAmount,
      refreshPayTokens,
      pay.isExternalOwner,
      pay.owner,
      resolvedWrappedSwapToken?.symbol,
      usesWrappedSwapFunding,
      wrappedSwapToken,
    ],
  );
  // The rate the swap path estimates with: this provider's among the
  // token's offers on the network
  const { offers: payOffers } = useEarnRouterOffers({
    symbol: depositSymbol,
    networkId,
    enabled: isSwapPath,
  });
  const payOfferApr = useMemo(
    () =>
      findOffer({
        offers: payOffers,
        provider: providerName,
        vault: protocolInfo?.vault || undefined,
        marketAddress: borrowMarketAddress,
      })?.apr,
    [borrowMarketAddress, payOffers, protocolInfo?.vault, providerName],
  );

  useEffect(() => {
    reconciledStakeAssetsRef.current = selectableStakeAssets;
    if (stakeAssetPolicy.assetResolution === 'initial-token') return;
    if (!selectableStakeAssets.length) {
      setSelectedStakeAsset(undefined);
      return;
    }

    setSelectedStakeAsset((prev) => {
      if (prev) {
        const matchedPrev = selectableStakeAssets.find((asset) =>
          isSameStakeAsset(asset, prev),
        );
        if (matchedPrev) {
          return matchedPrev;
        }
      }

      return selectableStakeAssets[0];
    });
  }, [stakeAssetPolicy.assetResolution, selectableStakeAssets]);

  let activeStakeAsset = selectedStakeAsset;
  if (stakeAssetPolicy.assetResolution === 'initial-token') {
    activeStakeAsset = resolveSelectedStakeAsset({
      assets: selectableStakeAssets,
      selectedToken: selectedStakeAsset?.info,
      initialToken: tokenInfo?.token,
    });
  } else if (reconciledStakeAssetsRef.current !== selectableStakeAssets) {
    activeStakeAsset =
      selectableStakeAssets.find(
        (asset) =>
          selectedStakeAsset && isSameStakeAsset(asset, selectedStakeAsset),
      ) ?? selectedStakeAsset;
  }
  // A Pay With selection must resolve against the same scope-checked list
  // used by the approval target, or the UI could describe another asset.
  if (
    !retainedTask &&
    canPayWith &&
    !isSwapPath &&
    payToken &&
    (payToken.networkId || networkId) === networkId &&
    stakeAssetPolicy.selection !== 'fixed'
  ) {
    const selectedPayAddress = normalizeEarnPayTokenAddress({
      networkId,
      address: payToken.token.address,
      isNative: payToken.token.isNative,
    });
    activeStakeAsset = selectableStakeAssets.find(
      (asset) =>
        Boolean(asset.info.isNative) === Boolean(payToken.token.isNative) &&
        (Boolean(payToken.token.isNative) || Boolean(selectedPayAddress)) &&
        normalizeEarnPayTokenAddress({
          networkId,
          address: asset.info.address,
          isNative: asset.info.isNative,
        }) === selectedPayAddress,
    );
  }
  const hasValidHandoffWrappedStakeToken = Boolean(
    !retainedTask &&
    handoff?.stakeToken &&
    isValidWrappedStakeToken({
      providerName,
      networkId,
      token: handoff.stakeToken,
    }),
  );
  if (hasValidHandoffWrappedStakeToken) {
    activeStakeAsset = confirmedWrappedStakeAsset;
  }
  if (retainedTask) {
    activeStakeAsset = findRetainedDepositAsset({
      assets: selectableStakeAssets,
      networkId,
      inputTokenAddress: retainedTask.task.identity.inputTokenAddress,
    });
  }

  const effectiveStakeTokenInfo = useMemo(() => {
    if (!tokenInfo) {
      return tokenInfo;
    }
    if (activeStakeAsset) {
      return {
        ...tokenInfo,
        balanceParsed: activeStakeAsset.balanceParsed || '0',
        price: activeStakeAsset.price || '0',
        token: {
          ...tokenInfo.token,
          ...activeStakeAsset.info,
        } as IEarnTokenInfo['token'],
      };
    }
    if (hasValidHandoffWrappedStakeToken && handoff?.stakeToken) {
      return {
        ...tokenInfo,
        balanceParsed: handoff.balance || '0',
        token: {
          ...tokenInfo.token,
          ...handoff.stakeToken,
        },
      };
    }
    if (!isSwapPath && zapSelectedStakeAsset) {
      return {
        ...tokenInfo,
        balanceParsed:
          payToken?.amount || zapSelectedStakeAsset.balanceParsed || '0',
        price: zapSelectedStakeAsset.price || '0',
        token: {
          ...tokenInfo.token,
          ...zapSelectedStakeAsset.info,
        } as IEarnTokenInfo['token'],
      };
    }
    return tokenInfo;
  }, [
    activeStakeAsset,
    handoff?.balance,
    handoff?.stakeToken,
    hasValidHandoffWrappedStakeToken,
    isSwapPath,
    payToken?.amount,
    tokenInfo,
    zapSelectedStakeAsset,
  ]);

  const reportedPayToken = handoff
    ? effectiveStakeTokenInfo?.token
    : payToken?.token;
  const reportedPaySymbol = reportedPayToken?.symbol;
  const reportedPayAddress = reportedPayToken?.address;
  const reportedPayIsNative = Boolean(reportedPayToken?.isNative);
  const reportedPayNetworkId = handoff ? networkId : payTokenNetworkId;
  const reportedPayIsPicked = handoff ? true : isPayTokenPicked;
  const resolveDefaultPaySymbol = pay.resolveDefaultPaySymbol;
  const onDefaultPayResolverChange = payWith?.onDefaultPayResolverChange;
  const reportedDepositToken = useMemo(
    () =>
      tokenInfo?.token
        ? {
            address: tokenInfo.token.address,
            isNative: Boolean(tokenInfo.token.isNative),
            decimals: tokenInfo.token.decimals,
          }
        : undefined,
    [tokenInfo?.token],
  );
  useEffect(() => {
    onDefaultPayResolverChange?.(resolveDefaultPaySymbol, reportedDepositToken);
  }, [
    onDefaultPayResolverChange,
    reportedDepositToken,
    resolveDefaultPaySymbol,
  ]);
  const isPayAuthoritative =
    !canPayWith || Boolean(pay.isFreshLoaded ?? pay.isLoaded);
  isPayAuthoritativeRef.current = isPayAuthoritative;
  let comparisonPaySymbol = '';
  if (reportedPaySymbol && (reportedPayIsPicked || isPayAuthoritative)) {
    comparisonPaySymbol = reportedPaySymbol.toUpperCase();
  } else if (isPayAuthoritative) {
    comparisonPaySymbol = (
      effectiveStakeTokenInfo?.token.symbol || depositSymbol
    ).toUpperCase();
  }
  const provisionalPaySymbol = (
    reportedPaySymbol ||
    effectiveStakeTokenInfo?.token.symbol ||
    depositSymbol
  ).toUpperCase();
  currentActualPaySymbolRef.current =
    comparisonPaySymbol || provisionalPaySymbol;
  const expectedAmountPaySymbol =
    typedAmountPaySymbolRef.current ??
    payWith?.initialAmountPaySymbol?.toUpperCase();
  const incomingAsset = payWith?.initialAmountPayAsset;
  const differentSource = Boolean(
    incomingAsset &&
    incomingAsset !==
      getEarnPaymentAssetId({
        networkId: reportedPayNetworkId,
        address: reportedPayToken
          ? reportedPayAddress
          : effectiveStakeTokenInfo?.token.address,
        isNative: reportedPayToken
          ? reportedPayIsNative
          : effectiveStakeTokenInfo?.token.isNative,
      }),
  );
  const isPendingDraftCurrencyConfirm = Boolean(
    !handoff &&
    rawInputStartAmount &&
    !isPayAuthoritative &&
    !reportedPayIsPicked &&
    expectedAmountPaySymbol &&
    (differentSource || expectedAmountPaySymbol !== provisionalPaySymbol),
  );
  const isUsdAiUsdcActualPay =
    isUSDai &&
    networkId === getNetworkIdsMap().arbitrum &&
    comparisonPaySymbol === 'USDC';
  const isAmountIncompatibleWithActualPay = Boolean(
    !handoff &&
    rawInputStartAmount &&
    comparisonPaySymbol &&
    (differentSource ||
      (expectedAmountPaySymbol &&
        expectedAmountPaySymbol !== comparisonPaySymbol) ||
      (isUsdAiUsdcActualPay &&
        !validateAmountInputForStaking(rawInputStartAmount, 6))),
  );
  const inputStartAmount = isAmountIncompatibleWithActualPay
    ? undefined
    : rawInputStartAmount;
  useLayoutEffect(() => {
    if (!isAmountIncompatibleWithActualPay) return;
    typedAmountRef.current = undefined;
    typedAmountPaySymbolRef.current = undefined;
    setStartAmount(undefined);
    setPayCurrencyResetEpoch((epoch) => epoch + 1);
    onAmountChange?.('');
  }, [isAmountIncompatibleWithActualPay, onAmountChange]);

  const selectedStakeTokenAddress = useMemo(
    () =>
      resolveStakeTokenAddress({
        address: effectiveStakeTokenInfo?.token.address,
        isNative: effectiveStakeTokenInfo?.token.isNative,
      }),
    [
      effectiveStakeTokenInfo?.token.address,
      effectiveStakeTokenInfo?.token.isNative,
    ],
  );
  const stakeType = useMemo(
    () =>
      resolveEarnStakeType({
        providerName,
        tokenSymbol: effectiveStakeTokenInfo?.token.symbol,
        vaultSymbol: stakeAssetsSymbol,
        tokenIsNative: effectiveStakeTokenInfo?.token?.isNative,
      }),
    [
      effectiveStakeTokenInfo?.token?.isNative,
      effectiveStakeTokenInfo?.token.symbol,
      providerName,
      stakeAssetsSymbol,
    ],
  );
  useLayoutEffect(() => {
    nativeWrapSelectedRef.current =
      stakeAssetPolicy.assetError === 'selected-wrap' &&
      !borrowApiCtx.isBorrow &&
      stakeType === 'wrap';
  }, [borrowApiCtx.isBorrow, stakeAssetPolicy.assetError, stakeType]);
  const stakeRequestSymbol = useMemo(
    () =>
      resolveEarnStakeRequestSymbol({
        providerName,
        protocolSymbol: stakeAssetsSymbol || protocolInfo?.symbol,
        tokenSymbol:
          effectiveStakeTokenInfo?.token.symbol || tokenInfo?.token.symbol,
        tokenIsNative: effectiveStakeTokenInfo?.token?.isNative,
        wrappedTokenSymbol: wrappedStakeAsset?.info.symbol,
      }),
    [
      effectiveStakeTokenInfo?.token?.isNative,
      effectiveStakeTokenInfo?.token.symbol,
      providerName,
      wrappedStakeAsset?.info.symbol,
      protocolInfo?.symbol,
      stakeAssetsSymbol,
      tokenInfo?.token.symbol,
    ],
  );
  const selectedStakeApproval = useEtherFiStakeApproval({
    enabled: stakeAssetPolicy.approval === 'selected-asset',
    networkId,
    provider: providerName,
    symbol:
      stakeType === 'wrap'
        ? wrappedStakeAsset && activeStakeAsset?.info.symbol
        : activeStakeAsset?.info.symbol,
    vault: protocolInfo?.vault,
    wrappedNative: stakeType === 'wrap',
  });
  const stakeApprove =
    stakeAssetPolicy.approval === 'selected-asset'
      ? selectedStakeApproval.approve
      : protocolInfo?.approve;
  const missingWrappedStakeAsset = Boolean(
    stakeAssetPolicy.selection === 'wrapped' &&
    !borrowApiCtx.isBorrow &&
    (stakeType === 'wrap' || hasValidHandoffWrappedStakeToken) &&
    isStakeAssetsLoading !== true &&
    !isWrappedTokenLoading &&
    stakeAssetsList?.scopeKey === stakeAssetsScopeKey &&
    stakeAssetsList.isCurrentScope() &&
    stakeAssetsList.status === 'success' &&
    (hasValidHandoffWrappedStakeToken
      ? !confirmedWrappedStakeAsset
      : !wrappedStakeAsset),
  );
  const wrappedStakeAssetsError = Boolean(
    stakeAssetPolicy.assetError === 'selected-wrap' &&
    !borrowApiCtx.isBorrow &&
    (stakeType === 'wrap' || hasValidHandoffWrappedStakeToken) &&
    isStakeAssetsLoading !== true &&
    stakeAssetsList?.scopeKey === stakeAssetsScopeKey &&
    stakeAssetsList.isCurrentScope() &&
    stakeAssetsList.status === 'error',
  );
  const isStakeAssetReady =
    earnProtocol.supportsStakeAsset({
      networkId,
      vault: protocolInfo?.vault,
      token: effectiveStakeTokenInfo?.token,
    }) &&
    (!canPayWith ||
      isSwapPath ||
      stakeAssetPolicy.selection === 'fixed' ||
      Boolean(activeStakeAsset)) &&
    (borrowApiCtx.isBorrow ||
      stakeType !== 'wrap' ||
      Boolean(
        wrappedStakeAsset &&
        stakeAssetsList?.scopeKey === stakeAssetsScopeKey &&
        stakeAssetsList.isCurrentScope() &&
        stakeAssetsList.status === 'success' &&
        (isStakeAssetsLoading !== true || isStakeAssetRefreshing),
      )) &&
    (stakeAssetPolicy.approval !== 'selected-asset' ||
      Boolean(
        activeStakeAsset &&
        stakeApprove?.approveTarget &&
        stakeApprove.approveType,
      ));
  const isPaySourceHeld = Boolean(heldPayToken && !handoff);
  // An empty wallet can still show a direct deposit. Report its identity
  // without inventing a wallet holding or making a manual selection.
  const directPaymentAsset =
    !reportedPayToken &&
    !payKey &&
    payMode === 'direct' &&
    canPayWith &&
    hasRequiredData &&
    isPayAuthoritative &&
    !pay.hasError &&
    isStakeAssetReady &&
    !isWaitingForStakeAsset
      ? getEarnPaymentAssetId({ ...effectiveStakeTokenInfo?.token, networkId })
      : undefined;
  useEffect(() => {
    if (!reportedPaySymbol) {
      onPayTokenChange?.(undefined, directPaymentAsset);
      return;
    }
    onPayTokenChange?.({
      symbol: reportedPaySymbol,
      networkId: reportedPayNetworkId,
      address: reportedPayAddress,
      isNative: reportedPayIsNative,
      isPicked: reportedPayIsPicked,
      ...(isPaySourceHeld && { isHeld: true }),
      directPayInputs,
      resolveDefaultPaySymbol,
    });
  }, [
    directPaymentAsset,
    directPayInputs,
    isPaySourceHeld,
    onPayTokenChange,
    reportedPayAddress,
    reportedPayIsNative,
    reportedPayIsPicked,
    reportedPayNetworkId,
    reportedPaySymbol,
    resolveDefaultPaySymbol,
  ]);

  // On the swap path, what this provider's own form asks for its card, so
  // the path shows that card for what reaches the provider
  const paySummaryRequest = useMemo<
    IEarnRouterSummaryRequest | undefined
  >(() => {
    if (!isSwapPath) {
      return undefined;
    }
    if (isBorrowStake) {
      const { provider, marketAddress, reserveAddress } =
        borrowApiCtx.borrowApiParams;
      return {
        kind: 'lending',
        provider,
        marketAddress,
        reserveAddress,
        accountId,
      };
    }
    if (!protocolInfo?.provider) {
      return undefined;
    }
    const swapSummaryToken = usesWrappedSwapFunding
      ? wrappedSwapToken
      : undefined;
    const summarySymbol = swapSummaryToken
      ? resolveEarnStakeRequestSymbol({
          providerName,
          protocolSymbol: stakeAssetsSymbol || protocolInfo.symbol,
          tokenSymbol: swapSummaryToken.symbol,
          tokenIsNative: swapSummaryToken.isNative,
          wrappedTokenSymbol:
            wrappedStakeAsset?.info.symbol ?? swapSummaryToken.symbol,
        })
      : stakeRequestSymbol || effectiveStakeTokenInfo?.token.symbol || '';
    const request = {
      provider: protocolInfo.provider,
      symbol: summarySymbol,
      vault: earnUtils.shouldSendEarnProtocolVault({
        providerName: protocolInfo.provider,
      })
        ? protocolInfo.vault || ''
        : '',
      accountAddress: protocolInfo.earnAccount?.accountAddress || '',
    };
    if (isPendleProvider) {
      // Pendle's buy with the token the swap brings, quoted as its own form
      // quotes a buy
      if (!tokenInfo?.token || !receiveInputConfig?.tokenAddress) {
        return undefined;
      }
      return {
        kind: 'pendle',
        ...request,
        inputTokenAddress: resolveStakeTokenAddress({
          address: tokenInfo.token.address,
          isNative: tokenInfo.token.isNative,
        }),
        outputTokenAddress: receiveInputConfig.tokenAddress,
        receiveSymbol: receiveInputConfig.tokenSymbol ?? '',
        slippage: pendleSlippage,
      };
    }
    return {
      kind: 'staking',
      ...request,
      inputTokenAddress: swapSummaryToken
        ? resolveStakeTokenAddress({
            address: swapSummaryToken.address,
            isNative: swapSummaryToken.isNative,
          })
        : selectedStakeTokenAddress,
      outputTokenAddress: receiveInputConfig?.tokenAddress ?? '',
    };
  }, [
    accountId,
    borrowApiCtx.borrowApiParams,
    effectiveStakeTokenInfo?.token.symbol,
    isBorrowStake,
    isPendleProvider,
    isSwapPath,
    pendleSlippage,
    protocolInfo?.earnAccount?.accountAddress,
    protocolInfo?.provider,
    protocolInfo?.symbol,
    protocolInfo?.vault,
    providerName,
    receiveInputConfig?.tokenAddress,
    receiveInputConfig?.tokenSymbol,
    selectedStakeTokenAddress,
    stakeAssetsSymbol,
    stakeRequestSymbol,
    tokenInfo?.token,
    usesWrappedSwapFunding,
    wrappedStakeAsset?.info.symbol,
    wrappedSwapToken,
  ]);
  const approveSpenderAddress = useMemo(() => {
    if (borrowApiCtx.isBorrow) {
      return resolveBorrowTokenApproveSpenderAddress({
        providerName: protocolInfo?.provider,
        marketAddress: borrowApiCtx.borrowApiParams.marketAddress,
        backendApproveTarget: stakeApprove?.approveTarget,
        tokenIsNative: effectiveStakeTokenInfo?.token?.isNative,
      });
    }

    return getEarnProtocol(
      protocolInfo?.provider || '',
    ).resolveApproveSpenderAddress({
      protocolVault: protocolInfo?.vault,
      backendApproveTarget: stakeApprove?.approveTarget,
    });
  }, [
    borrowApiCtx,
    effectiveStakeTokenInfo?.token?.isNative,
    protocolInfo?.provider,
    protocolInfo?.vault,
    stakeApprove?.approveTarget,
  ]);
  const effectiveApproveType = useMemo(() => {
    return getEarnProtocol(protocolInfo?.provider || '').resolveApproveType({
      networkId,
      tokenIsNative: effectiveStakeTokenInfo?.token?.isNative,
      approveSpenderAddress,
      backendApproveType: stakeApprove?.approveType,
    });
  }, [
    protocolInfo?.provider,
    stakeApprove?.approveType,
    effectiveStakeTokenInfo?.token?.isNative,
    approveSpenderAddress,
    networkId,
  ]);

  const selectedStakeTokenUniqueKey = useMemo(() => {
    if (activeStakeAsset?.info) {
      return buildStakeTokenUniqueKey({
        uniqueKey: activeStakeAsset.info.uniqueKey,
        address: activeStakeAsset.info.address,
        symbol: activeStakeAsset.info.symbol,
        isNative: activeStakeAsset.info.isNative,
      });
    }
    return buildStakeTokenUniqueKey({
      uniqueKey: effectiveStakeTokenInfo?.token.uniqueKey,
      address: effectiveStakeTokenInfo?.token.address,
      symbol: effectiveStakeTokenInfo?.token.symbol,
      isNative: effectiveStakeTokenInfo?.token.isNative,
    });
  }, [activeStakeAsset?.info, effectiveStakeTokenInfo?.token]);

  const handleOpenStakeTokenSelector = useCallback(() => {
    if (!accountId || !stakeAssetsSymbol) return;
    const currentAddress = activeStakeAsset?.info?.isNative
      ? 'native'
      : activeStakeAsset?.info?.address;
    navigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.EarnTokenSelect,
      params: {
        networkId,
        accountId,
        provider: providerName,
        symbol: stakeAssetsSymbol,
        vault: protocolInfo?.vault || undefined,
        action: 'stake' as const,
        currentTokenAddress: currentAddress,
        onSelect: (item: IEarnTokenItem) => {
          setSelectedStakeAsset(item);
        },
      },
    });
  }, [
    accountId,
    networkId,
    providerName,
    protocolInfo?.vault,
    activeStakeAsset?.info,
    navigation,
    stakeAssetsSymbol,
  ]);

  const stakeTokenSelectorTriggerProps = useMemo(() => {
    // The deposit's own token alone pays: it shows as a fixed token
    if (canPayWith && !canPickPayToken) return undefined;
    if (canPayWith) {
      // Pay with's picker opens from the keyboard too
      return {
        disabled: false,
        onPress: handleOpenPayWith,
        ...buildKeyboardPressProps(handleOpenPayWith),
        ...payWithTrigger,
      };
    }
    if (
      stakeAssetPolicy.selection === 'fixed' ||
      !selectableStakeAssets.length
    ) {
      return undefined;
    }

    return {
      disabled: selectableStakeAssets.length <= 1,
      onPress:
        selectableStakeAssets.length > 1
          ? handleOpenStakeTokenSelector
          : undefined,
    };
  }, [
    stakeAssetPolicy.selection,
    canPayWith,
    canPickPayToken,
    handleOpenPayWith,
    payWithTrigger,
    selectableStakeAssets.length,
    handleOpenStakeTokenSelector,
  ]);

  const { result: estimateFeeUTXO } = usePromiseResult(async () => {
    if (!hasRequiredData || !networkUtils.isBTCNetwork(networkId)) {
      return;
    }
    const account = await backgroundApiProxy.serviceAccount.getAccount({
      accountId,
      networkId,
    });
    const accountAddress = account.address;
    const result = await backgroundApiProxy.serviceGas.estimateFee({
      accountId,
      networkId,
      accountAddress,
    });
    return result.feeUTXO?.filter(
      (o): o is Required<Pick<IFeeUTXO, 'feeRate'>> => o.feeRate !== undefined,
    );
  }, [accountId, networkId, hasRequiredData]);

  const [btcFeeRate, setBtcFeeRate] = useState<string | undefined>();
  const btcFeeRateInit = useRef<boolean>(false);
  const { removePermitCache } = useEarnActions().current;

  const onFeeRateChange = useMemo(() => {
    if (stakePresentation.feeInput === 'utxo') {
      return (value: string) => setBtcFeeRate(value);
    }
  }, [stakePresentation.feeInput]);

  useEffect(() => {
    if (
      estimateFeeUTXO &&
      estimateFeeUTXO.length === 3 &&
      !btcFeeRateInit.current
    ) {
      const [, normalFee] = estimateFeeUTXO;
      setBtcFeeRate(normalFee.feeRate);
      btcFeeRateInit.current = true;
    }
  }, [estimateFeeUTXO]);

  const borrowSupplyApproveToken = useMemo<IToken | undefined>(() => {
    const token = tokenInfo?.token as IToken | undefined;
    if (!token) {
      return undefined;
    }
    if (protocolInfo?.approveAsset) {
      return {
        ...token,
        address: protocolInfo.approveAsset,
        isNative: false,
        networkId,
      };
    }
    return token;
  }, [networkId, protocolInfo?.approveAsset, tokenInfo?.token]);

  const borrowSupplyApproveTarget = useMemo(() => {
    if (!useBorrowApi || borrowAction !== 'supply') {
      return undefined;
    }
    return buildBorrowTokenApproveTarget({
      accountId,
      networkId,
      spenderAddress: approveSpenderAddress,
      token: borrowSupplyApproveToken,
    });
  }, [
    accountId,
    approveSpenderAddress,
    borrowAction,
    borrowSupplyApproveToken,
    networkId,
    useBorrowApi,
  ]);

  const initialAllowanceTarget = resolveStakeInitialAllowanceTarget({
    borrowSupplyApproveTarget,
    approveType: effectiveApproveType,
    spenderAddress: approveSpenderAddress,
    token: effectiveStakeTokenInfo?.token,
  });

  const allowanceScopeKey = [
    accountId,
    networkId,
    destinationAccountAddress,
    initialAllowanceTarget.approveType,
    initialAllowanceTarget.spenderAddress,
    initialAllowanceTarget.token?.address,
    protocolInfo?.allowanceRefreshVersion,
  ].join(':');

  // The preparation form reads the chain itself, even with a seed. Feeding
  // that read back as a new seed also schedules a second reconciliation.
  const isInitialAllowanceReady = Boolean(
    hasRequiredData &&
    (isBorrowStake ||
      earnProtocol.getLegacyApprovalGuardPolicy() !== 'etherfi'),
  );
  const { result: initialAllowanceResult, isLoading: _isLoading = true } =
    usePromiseResult(
      async () => {
        if (
          !isInitialAllowanceReady ||
          !initialAllowanceTarget.approveType ||
          !initialAllowanceTarget.spenderAddress ||
          !initialAllowanceTarget.token?.address ||
          initialAllowanceTarget.token?.isNative
        ) {
          return undefined;
        }
        // While a protocol switch is in flight (confirm button force-loading),
        // networkId is already the new chain but token/spender still come from
        // the previous protocol's stale data — skip to avoid a mismatched
        // allowance request. Re-runs automatically once fresh data lands.
        if (footerActionOverride?.loading) {
          return undefined;
        }
        const { allowanceParsed } =
          await backgroundApiProxy.serviceStaking.fetchTokenAllowance({
            accountId,
            networkId,
            expectedAccountAddress: destinationAccountAddress,
            spenderAddress: getEarnProtocol(
              providerName,
            ).resolveAllowanceSpenderAddress({
              networkId,
              approveType: initialAllowanceTarget.approveType,
              approveSpenderAddress: initialAllowanceTarget.spenderAddress,
            }),
            tokenAddress: initialAllowanceTarget.token.address,
          });

        return { allowanceParsed, scopeKey: allowanceScopeKey };
      },
      [
        allowanceScopeKey,
        isInitialAllowanceReady,
        accountId,
        networkId,
        destinationAccountAddress,
        providerName,
        initialAllowanceTarget.approveType,
        initialAllowanceTarget.spenderAddress,
        initialAllowanceTarget.token?.isNative,
        initialAllowanceTarget.token?.address,
        footerActionOverride?.loading,
      ],
      {
        watchLoading: true,
      },
    );
  const initialAllowance =
    isInitialAllowanceReady &&
    initialAllowanceResult?.scopeKey === allowanceScopeKey
      ? initialAllowanceResult.allowanceParsed
      : undefined;

  const handleStake = useUniversalStake({
    fromDepositCatalog: protocolInfo?.fromDepositCatalog,
    accountId,
    networkId,
    scopeKey: [
      providerName,
      protocolInfo?.vault,
      selectedStakeTokenAddress,
      stakeType,
    ].join('|'),
  });
  const borrowAccountAddress =
    protocolInfo?.earnAccount?.accountId === accountId &&
    protocolInfo.earnAccount.networkId === networkId
      ? protocolInfo.earnAccount.accountAddress
      : undefined;
  const handleBorrowSupply = useUniversalBorrowSupply({
    accountId,
    networkId,
    accountAddress: borrowAccountAddress,
  });
  const handleBorrowBorrow = useUniversalBorrowBorrow({
    accountId,
    networkId,
    accountAddress: borrowAccountAddress,
  });

  const prepareFundingContinuation = useCallback(
    async (
      amount: string,
      token: IToken,
      expectedAddress?: string,
      depositToken = token,
    ) => {
      if (!primaryDestinationKey || !destinationAccountAddress)
        return handoff ? false : undefined;
      const scopeIsCurrent = handoffScope.capture();
      const isCurrent = () =>
        scopeIsCurrent() &&
        (!pay.isExternalOwner || Boolean(pay.owner?.isCurrent()));
      let checkedDestinations: Array<{
        key: string;
        record: Awaited<ReturnType<typeof refreshEarnFunding>>;
      }>;
      try {
        checkedDestinations = await Promise.all(
          destinationKeysToCheck.map(async (key) => ({
            key,
            record: await refreshEarnFunding(key),
          })),
        );
      } catch {
        if (isCurrent()) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            }),
          });
        }
        return false;
      }
      if (!isCurrent()) return false;
      const blocking = checkedDestinations.find((entry) =>
        Boolean(entry.record),
      );
      if (blocking?.record) {
        if (
          blocking.record.status === 'submitted' ||
          blocking.record.status === 'funded' ||
          (blocking.record.status === 'unknown' &&
            blocking.record.destinationRecovery?.uuid)
        )
          void reconcileDestination(blocking.key);
        return false;
      }
      if (!handoff) return undefined;
      const intended = new BigNumber(amount);
      const received = new BigNumber(handoff.amount);
      if (
        handoff.target !== handoffTarget ||
        !intended.isFinite() ||
        intended.lte(0) ||
        !received.isFinite() ||
        intended.gt(received) ||
        normalizeEarnPayTokenAddress({ ...token, networkId }) !==
          swapTokenAddress ||
        (expectedAddress &&
          normalizeTaskAccountAddress(networkId, expectedAddress) !==
            normalizeTaskAccountAddress(networkId, destinationAccountAddress))
      )
        return false;
      const targetAccount = {
        accountId,
        networkId,
        address: destinationAccountAddress,
      };
      const hasAvailableAmount = async (balanceToken: IToken) => {
        const balance = await readEarnSwapBalance({
          token: buildEarnSwapToken({ networkId, token: balanceToken }),
          account: targetAccount,
        });
        const available = new BigNumber(balance ?? '');
        return available.isFinite() && available.gte(intended);
      };
      const source = await refreshEarnFunding(handoff.fundingKey);
      const isAmountCurrent = () =>
        isCurrent() && new BigNumber(typedAmountRef.current ?? '').eq(intended);
      if (
        source?.status !== 'funded' ||
        source.txId !== handoff.fundingTxId ||
        intended.gt(source.receivedAmount) ||
        !isAmountCurrent() ||
        !(await hasAvailableAmount(token)) ||
        !isAmountCurrent()
      )
        return false;
      const guard = reserveEarnFundingContinuation({
        depositKey: primaryDestinationKey,
        amount: intended.toFixed(),
        fundingKey: handoff.fundingKey,
        fundingTxId: handoff.fundingTxId,
        accountId,
        networkId,
        accountAddress: destinationAccountAddress,
      });
      if (!guard) return false;
      const assertCurrentFunding = async () => {
        if (
          !isAmountCurrent() ||
          !(await hasAvailableAmount(depositToken)) ||
          !isAmountCurrent()
        )
          throw new OneKeyLocalError('Earn funding scope changed');
      };
      return {
        ...guard,
        beforeSend: async (
          sendParams: Parameters<typeof guard.beforeSend>[0],
        ) => {
          await assertCurrentFunding();
          await guard.beforeSend(sendParams);
          await assertCurrentFunding();
        },
      };
    },
    [
      accountId,
      destinationAccountAddress,
      destinationKeysToCheck,
      handoff,
      handoffScope,
      handoffTarget,
      intl,
      networkId,
      pay.isExternalOwner,
      pay.owner,
      primaryDestinationKey,
      reconcileDestination,
      swapTokenAddress,
    ],
  );

  const onConfirm = useCallback(
    async (
      {
        amount,
        approveType,
        permitSignature,
        unsignedMessage,
        message,
        effectiveApy,
        receiptOutcome,
        validatorPubkey,
        stakeType: confirmStakeType,
        taskMode,
        taskAccountAddress,
        isSendCurrent,
        isReviewPrecisionCurrent,
        stakefishSignTask,
        workflowHandoff,
        workflowSpenderAddress,
        resumeTaskState,
        directDepositTask,
        prepareWrappedDeposit,
        beforeDepositTaskSend,
        canSendDepositTask,
        onDepositTaskReady,
        onDepositTaskChange,
        onDepositTaskSettled,
        canRecoverDepositRecording,
        onStepChange,
        onWrapStateChange,
      }: IEarnStakeConfirmParams,
      isActionCurrent?: () => boolean,
    ) => {
      // Nothing was started, so the form keeps what the user typed.
      if (
        !hasRequiredData ||
        !isStakeAssetReady ||
        (canPayWith && !isPaymentIntentCurrent())
      )
        return false;

      const isCurrentPaymentAction = canPayWith
        ? () => isPaymentIntentCurrent() && (isActionCurrent?.() ?? true)
        : isActionCurrent;
      const isCurrentPaymentSend = canPayWith
        ? () => isPaymentIntentCurrent() && (isSendCurrent?.() ?? true)
        : isSendCurrent;

      const token = effectiveStakeTokenInfo?.token;
      const effectiveStakeType = confirmStakeType ?? stakeType;

      if (borrowApiCtx.isBorrow || !token) return false;
      const fundingGuard = await prepareFundingContinuation(
        amount,
        token,
        taskAccountAddress,
        effectiveStakeType === 'wrap' ? wrappedStakeAsset?.info : token,
      );
      if (fundingGuard === false) return false;

      let submittedOutcome = receiptOutcome;
      let serverOrderDialogShown = false;
      let serverOrderHandledPortfolio = false;
      const serverOrderReceipt = serverOrderDepositHost?.getReceipt?.();
      try {
        const started = await handleStake({
          isActionCurrent: isCurrentPaymentAction,
          amount,
          ...(serverOrderDepositHost
            ? {
                serverOrderDialogOptions: {
                  amount,
                  symbol: token?.symbol || depositSymbol,
                  outcome: submittedOutcome,
                  target: serverOrderReceipt?.target,
                  targetLogoURI: serverOrderReceipt?.targetLogoURI,
                  portfolioLabel: serverOrderDepositHost.portfolioLabel,
                  onPortfolio: () => {
                    serverOrderHandledPortfolio = true;
                    serverOrderDepositHost.onPortfolio(
                      serverOrderReceipt?.provider ?? providerName,
                    );
                  },
                  onShown: () => {
                    serverOrderDialogShown = true;
                  },
                },
              }
            : undefined),
          approveType,
          permitSignature,
          unsignedMessage,
          message,
          symbol: stakeRequestSymbol,
          provider: providerName,
          inputTokenAddress: selectedStakeTokenAddress,
          outputTokenAddress: receiveInputConfig?.tokenAddress ?? '',
          slippage: pendleSlippage,
          effectiveApy,
          utm,
          stakeType: effectiveStakeType,
          taskMode,
          taskAccountAddress,
          isSendCurrent: isCurrentPaymentSend,
          isReviewPrecisionCurrent,
          stakefishSignTask,
          workflowHandoff,
          workflowSpenderAddress,
          fundingGuard,
          resumeTaskState,
          directDepositTask: directDepositTask
            ? {
                ...directDepositTask,
                prepareDeposit: async (signal) => {
                  const prepared =
                    await directDepositTask.prepareDeposit(signal);
                  if (prepared.type === 'confirm') {
                    submittedOutcome =
                      prepared.receiptOutcome === undefined
                        ? receiptOutcome
                        : (prepared.receiptOutcome ?? undefined);
                  }
                  return prepared;
                },
              }
            : undefined,
          prepareWrappedDeposit,
          beforeDepositTaskSend,
          canSendDepositTask,
          onDepositTaskReady,
          onDepositTaskChange,
          onDepositTaskSettled,
          canRecoverDepositRecording,
          postWrapStakeToken:
            effectiveStakeType === 'wrap' ? wrappedStakeAsset?.info : undefined,
          inputToken: effectiveStakeType === 'wrap' ? token : undefined,
          postWrapApproveSpenderAddress:
            effectiveStakeType === 'wrap' ? approveSpenderAddress : undefined,
          onStepChange,
          onWrapStateChange,
          stakingInfo: {
            label:
              stakePresentation.action === 'swap'
                ? EEarnLabels.Buy
                : EEarnLabels.Stake,
            protocol: earnUtils.getEarnProviderName({
              providerName,
            }),
            protocolLogoURI: protocolInfo?.providerDetail.logoURI,
            send: { token, amount },
            tags: [protocolInfo?.stakeTag || ''],
          },
          // TODO: remove term after babylon remove term
          term: undefined,
          feeRate: Number(btcFeeRate) > 0 ? Number(btcFeeRate) : undefined,
          protocolVault: earnUtils.shouldSendEarnProtocolVault({
            providerName,
          })
            ? protocolInfo?.vault
            : undefined,
          // Stakefish specific param
          validatorPublicKey: validatorPubkey,
          onSubmitted: async (txid) => {
            trackSubmittedTransaction(txid, taskAccountAddress);
            if (
              !workflowHandoff &&
              approveType === EApproveType.Permit &&
              permitSignature
            ) {
              removePermitCache({
                accountId,
                networkId,
                providerName,
                approveSpenderAddress: getEarnProtocol(
                  providerName,
                ).resolveAllowanceSpenderAddress({
                  networkId,
                  approveType,
                  approveSpenderAddress,
                }),
                tokenAddress: effectiveStakeTokenInfo?.token.address || '',
                amount,
                expectedSignature: permitSignature,
                ...(taskAccountAddress
                  ? { expectedAccountAddress: taskAccountAddress }
                  : undefined),
              });
            }
            if (stakeTracking === 'babylon') {
              await backgroundApiProxy.serviceStaking.addBabylonTrackingItem({
                txId: txid,
                action: 'stake',
                createAt: Date.now(),
                accountId,
                networkId,
                amount,
                minStakeTerm: undefined,
              });
            }
          },
          onSuccess: (data) => {
            if (!(isSendCurrent?.() ?? true)) return;
            const txid = getLastSignedTxid(data);
            onSuccess?.({
              amount,
              receiptOutcome: submittedOutcome,
              symbol: token?.symbol,
              logoURI: token?.logoURI,
              ...(accountId ? { accountId } : undefined),
              ...(txid ? { txid } : undefined),
              ...(taskAccountAddress
                ? { expectedAccountAddress: taskAccountAddress }
                : undefined),
              ...(serverOrderDialogShown
                ? {
                    skipDepositDoneDialog: true,
                    serverOrderNavigatedToPortfolio:
                      serverOrderHandledPortfolio,
                  }
                : undefined),
            });
            defaultLogger.staking.page.staking({
              token,
              stakingProtocol: providerName,
              layout: getEarnAnalyticsLayout(isEarnDesktopDesign),
            });
          },
        });
        if (!started) await fundingGuard?.onNotStarted();
        return started;
      } catch (error) {
        await fundingGuard?.onNotStarted();
        throw error;
      }
    },
    [
      canPayWith,
      hasRequiredData,
      effectiveStakeTokenInfo?.token,
      handleStake,
      isStakeAssetReady,
      isPaymentIntentCurrent,
      utm,
      protocolInfo?.providerDetail.logoURI,
      protocolInfo?.vault,
      btcFeeRate,
      onSuccess,
      removePermitCache,
      accountId,
      networkId,
      providerName,
      protocolInfo?.stakeTag,
      selectedStakeTokenAddress,
      stakeRequestSymbol,
      receiveInputConfig?.tokenAddress,
      borrowApiCtx.isBorrow,
      pendleSlippage,
      stakePresentation.action,
      stakeTracking,
      stakeType,
      wrappedStakeAsset?.info,
      approveSpenderAddress,
      trackSubmittedTransaction,
      prepareFundingContinuation,
      isEarnDesktopDesign,
      depositSymbol,
      serverOrderDepositHost,
    ],
  );

  const ensureRiskAccepted = useEarnRiskWarningGate();
  const handleBeforeFunding = useCallback(
    async (isCombinedOrder = true) => {
      if (isCombinedOrder && protocolExecutesStake) {
        Toast.error({
          title: intl.formatMessage({ id: ETranslations.global_not_available }),
        });
        return false;
      }
      if (isCombinedOrder && !primaryDestinationKey) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.earn_pending_transactions_data_out_of_sync,
          }),
        });
        return false;
      }
      if (isCombinedOrder && destinationKeysToCheck.length) {
        let heldRecords: Array<Awaited<ReturnType<typeof readHeldEarnFunding>>>;
        try {
          heldRecords = await Promise.all(
            destinationKeysToCheck.map((key) => readHeldEarnFunding(key)),
          );
        } catch {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.earn_pending_transactions_data_out_of_sync,
            }),
          });
          return false;
        }
        if (heldRecords.some(Boolean)) {
          Toast.message({
            title: intl.formatMessage({ id: ETranslations.global_pending }),
          });
          return false;
        }
      }
      return ensureRiskAccepted({
        provider: providerName,
        symbol: depositSymbol,
        networkId,
      });
    },
    [
      depositSymbol,
      destinationKeysToCheck,
      ensureRiskAccepted,
      intl,
      networkId,
      primaryDestinationKey,
      protocolExecutesStake,
      providerName,
    ],
  );
  const minimumDeposit =
    isEarnDesktopDesignPlatform() &&
    !isBorrowStake &&
    networkId === getNetworkIdsMap().bsc &&
    earnUtils.isUnitasProvider({ providerName }) &&
    (stakeRequestSymbol || depositSymbol) === 'USDT' &&
    depositSymbol === 'USDT'
      ? '1'
      : undefined;
  const vaultLimits = useMemo(() => {
    const decimals = payWithDepositToken?.decimals ?? 0;
    return {
      precision: Math.min(
        decimals,
        protocolInfo?.protocolInputDecimals ?? decimals,
      ),
      minimumDeposit,
      remainingCap: protocolInfo?.remainingCap,
    };
  }, [
    minimumDeposit,
    payWithDepositToken?.decimals,
    protocolInfo?.protocolInputDecimals,
    protocolInfo?.remainingCap,
  ]);
  const validateStakeAmount = useCallback(
    async (
      expectedAmount: string,
      usdAiInput?: IUSDaiStakeInput,
      quotedAmount = expectedAmount,
      standaloneTransfer = false,
      isPreFunding = false,
    ) => {
      // Only the destination balance is expected to be missing before funding.
      // Check the full quote against caps, even when slippage lowers the minimum.
      const isVaultFunding =
        isEarnDesktopDesignPlatform() && !isBorrowStake && !usdAiInput;
      const isMorphoFunding =
        isVaultFunding && earnUtils.isMorphoProvider({ providerName });
      const isSparkFunding =
        isVaultFunding &&
        networkId === getNetworkIdsMap().eth &&
        earnUtils.isSparkProvider({ providerName });
      const isUnitasFunding =
        standaloneTransfer && isVaultFunding && !!vaultLimits.minimumDeposit;
      const isEtherFiFunding =
        !isBorrowStake &&
        !usdAiInput &&
        isPreFunding &&
        earnUtils.isEtherFiProvider({ providerName });
      const checkVault = isMorphoFunding || isSparkFunding || isUnitasFunding;
      const decimals = (
        usesWrappedSwapFunding ? wrappedSwapToken : payWithDepositToken
      )?.decimals;
      // Standalone transfers follow Swap's optional minToAmount contract and
      // fall back to the quoted estimate when a provider omits minToAmount.
      const rawMinimumExpectedAmount = standaloneTransfer
        ? resolveEarnQuoteExpectedAmount(expectedAmount, quotedAmount)
        : expectedAmount;
      let amount = rawMinimumExpectedAmount;
      let minimumArrivalAmount = rawMinimumExpectedAmount;
      if (checkVault || isEtherFiFunding) {
        const checked = checkEarnVaultQuote(
          { minToAmount: amount, toAmount: quotedAmount },
          vaultLimits,
        );
        if (checked.error === 'belowMinimum') {
          Toast.error({
            title: intl.formatMessage(
              { id: ETranslations.swap_page_alert_minimum_amount },
              { number: vaultLimits.minimumDeposit, symbol: depositSymbol },
            ),
          });
          return false;
        }
        if (
          (!isEtherFiFunding && !protocolInfo?.vault) ||
          decimals === undefined ||
          checked.error
        ) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.defi_action_unavailable__msg,
            }),
          });
          return false;
        }
        amount = checked.amount;
        minimumArrivalAmount = isOmittedEarnQuoteMinToAmount(
          rawMinimumExpectedAmount,
        )
          ? checked.amount
          : getEarnSwapDepositPreviewAmount(
              rawMinimumExpectedAmount,
              vaultLimits.precision,
            );
      }
      // USD.AI direct swaps deliver vault shares. Only the mint route deposits,
      // and its provider checks the balance of each actual input after settlement.
      let failure: string | undefined;
      const failureMessage = (value: unknown) =>
        typeof value === 'string' && value.trim()
          ? value
          : intl.formatMessage({ id: ETranslations.global_network_error });
      try {
        if (isBorrowStake) {
          const { provider, marketAddress, reserveAddress } =
            borrowApiCtx.borrowApiParams;
          const response =
            await backgroundApiProxy.serviceStaking.getBorrowCheckAmount({
              networkId,
              provider,
              marketAddress,
              reserveAddress,
              accountId,
              action: 'supply',
              amount,
            });
          const success = isEarnSuccessCode(response.code);
          if (!success) {
            failure = failureMessage(response.message);
          } else if (response.data?.result !== true) {
            failure = failureMessage(response.data?.alerts?.[0]?.text?.text);
          }
        } else {
          const preFundingWrappedToken =
            isPreFunding &&
            !standaloneTransfer &&
            usesWrappedSwapFunding &&
            wrappedSwapToken
              ? wrappedSwapToken
              : undefined;
          let checkSymbol = stakeRequestSymbol || depositSymbol;
          if (usdAiInput) {
            checkSymbol = 'USDai';
          } else if (preFundingWrappedToken) {
            checkSymbol = resolveEarnStakeRequestSymbol({
              providerName,
              protocolSymbol: stakeAssetsSymbol || protocolInfo?.symbol,
              tokenSymbol: preFundingWrappedToken.symbol,
              tokenIsNative: false,
              wrappedTokenSymbol: preFundingWrappedToken.symbol,
            });
          }
          const checkStakeType =
            usdAiInput?.stakeType ??
            (preFundingWrappedToken
              ? resolveEarnStakeType({
                  providerName,
                  vaultSymbol: stakeAssetsSymbol,
                  tokenSymbol: preFundingWrappedToken.symbol,
                  tokenIsNative: false,
                })
              : stakeType);
          const response = await backgroundApiProxy.serviceStaking.checkAmount({
            accountId,
            networkId,
            symbol: checkSymbol,
            provider: providerName,
            action: ECheckAmountActionType.STAKING,
            amount,
            protocolVault: earnUtils.shouldSendEarnProtocolVault({
              providerName,
            })
              ? protocolInfo?.vault || ''
              : undefined,
            withdrawAll: false,
            stakeType: checkStakeType,
            ...(usdAiInput
              ? { inputTokenAddress: usdAiInput.inputTokenAddress }
              : {}),
            ...(preFundingWrappedToken
              ? { inputTokenAddress: preFundingWrappedToken.address }
              : {}),
            // Pendle's buy with the token the swap brings, checked as its own
            // form checks a buy
            ...(isPendleProvider && tokenInfo?.token
              ? {
                  inputTokenAddress: resolveStakeTokenAddress({
                    address: tokenInfo.token.address,
                    isNative: tokenInfo.token.isNative,
                  }),
                  outputTokenAddress: receiveInputConfig?.tokenAddress ?? '',
                  slippage: pendleSlippage,
                }
              : {}),
          });
          // The deposit form holds its button on an alert as on an error
          const success = isEarnSuccessCode(response.code);
          const alerts = response.data?.alerts;
          const verifyEtherFiPreFunding = async () => {
            const etherFiCheckToken =
              preFundingWrappedToken ?? payWithDepositToken;
            if (!fundingAssetGuard.isCurrent()) {
              return intl.formatMessage({
                id: ETranslations.defi_action_unavailable__msg,
              });
            }
            const etherFiCheck = await canFundEtherFiVault({
              readRpc: createEarnRpcReader(networkId),
              networkId,
              vault: protocolInfo?.vault,
              token: etherFiCheckToken,
              amount,
              minimumAmount: minimumArrivalAmount,
            });
            if (etherFiCheck.status === 'belowMinimum') {
              return intl.formatMessage(
                { id: ETranslations.swap_page_alert_minimum_amount },
                {
                  number: etherFiCheck.minimumDeposit,
                  symbol: etherFiCheck.symbol,
                },
              );
            }
            if (etherFiCheck.status !== 'ok') {
              return intl.formatMessage({
                id: ETranslations.defi_action_unavailable__msg,
              });
            }
            return undefined;
          };
          if (alerts !== undefined && !Array.isArray(alerts)) {
            failure = failureMessage(undefined);
          } else if (alerts?.length) {
            failure = failureMessage(alerts[0]?.text?.text);
          } else if (!success) {
            // 70006 is checked again by UniversalStake after delivery.
            const ignoresPreFundingBalance = checkVault || isEtherFiFunding;
            if (response.code !== 70_006 || !ignoresPreFundingBalance) {
              failure = failureMessage(response.message);
            } else if (
              isUnitasFunding &&
              !(await canFundUnitasUsdtVault({
                readRpc: createEarnRpcReader(networkId),
                vault: protocolInfo?.vault,
                token: payWithDepositToken,
              }))
            ) {
              failure = intl.formatMessage({
                id: ETranslations.defi_action_unavailable__msg,
              });
            } else if (
              isSparkFunding &&
              !(await canFundSparkVault({
                readRpc: createEarnRpcReader(networkId),
                vault: protocolInfo?.vault,
                owner: destinationAccountAddress,
                amount,
                decimals,
              }))
            ) {
              failure = intl.formatMessage({
                id: ETranslations.defi_action_unavailable__msg,
              });
            } else if (isEtherFiFunding) {
              failure = await verifyEtherFiPreFunding();
            }
          } else if (isEtherFiFunding && minimumArrivalAmount !== amount) {
            failure = await verifyEtherFiPreFunding();
          }
        }
      } catch {
        failure = failureMessage(undefined);
      }
      if (failure !== undefined) {
        Toast.error({ title: failure });
        return false;
      }
      return true;
    },
    [
      accountId,
      borrowApiCtx.borrowApiParams,
      depositSymbol,
      destinationAccountAddress,
      fundingAssetGuard,
      intl,
      isBorrowStake,
      isPendleProvider,
      stakeType,
      networkId,
      payWithDepositToken,
      pendleSlippage,
      vaultLimits,
      protocolInfo?.symbol,
      protocolInfo?.vault,
      providerName,
      receiveInputConfig?.tokenAddress,
      stakeAssetsSymbol,
      stakeRequestSymbol,
      tokenInfo?.token,
      usesWrappedSwapFunding,
      wrappedSwapToken,
    ],
  );
  const handleBeforeSwap = useCallback(
    async (expectedAmount: string, quotedAmount?: string) =>
      (await handleBeforeFunding()) &&
      validateStakeAmount(expectedAmount, undefined, quotedAmount, false, true),
    [handleBeforeFunding, validateStakeAmount],
  );
  const handleBeforeTransfer = useCallback(
    async (expectedAmount: string, quotedAmount?: string) =>
      !isUSDai &&
      (await handleBeforeFunding(false)) &&
      validateStakeAmount(expectedAmount, undefined, quotedAmount, true, true),
    [isUSDai, handleBeforeFunding, validateStakeAmount],
  );
  // The balance the swap left, read on chain, until the page's own catches up
  const handoffBalance = useMemo(() => {
    if (!handoff?.balance) {
      return undefined;
    }
    const own = new BigNumber(effectiveStakeTokenInfo?.balanceParsed ?? '');
    return BigNumber.min(
      BigNumber.max(own.isFinite() ? own : 0, handoff.balance),
      handoff.amount,
    ).toFixed();
  }, [
    effectiveStakeTokenInfo?.balanceParsed,
    handoff?.amount,
    handoff?.balance,
  ]);
  // Pendle's form presses itself once it is on the token the swap brought,
  // never on another token it takes
  const requiresVerifiedSwappedAsset =
    isPendleProvider || hasValidHandoffWrappedStakeToken;
  const isOnSwappedToken =
    !requiresVerifiedSwappedAsset ||
    (Boolean(activeStakeAsset) &&
      normalizeEarnPayTokenAddress({
        networkId,
        address: effectiveStakeTokenInfo?.token.address,
        isNative: effectiveStakeTokenInfo?.token.isNative,
      }) === swapTokenAddress);
  const handoffSubmitKey =
    handoff?.target === handoffTarget &&
    isOnSwappedToken &&
    storedHandoff &&
    !consumedHandoffs.has(storedHandoff)
      ? handoff.autoSubmitKey
      : undefined;
  const isHandoffAutoSubmitCurrent = useCallback(
    () =>
      Boolean(
        storedHandoff &&
        storedHandoff.autoSubmitKey === handoffSequenceRef.current &&
        storedHandoff.target === handoffTarget &&
        storedHandoff.ownerScope === handoffOwnerScope &&
        storedHandoff.ownerRevision === handoffOwnerRevision,
      ) &&
      handoffScope.isCurrent() &&
      isPaymentIntentCurrent() &&
      (!formOwnerCapability || formOwnerCapability.isCurrent()) &&
      (!pay.isExternalOwner || Boolean(pay.owner?.isCurrent())),
    [
      formOwnerCapability,
      handoffOwnerRevision,
      handoffOwnerScope,
      handoffScope,
      handoffTarget,
      isPaymentIntentCurrent,
      pay.isExternalOwner,
      pay.owner,
      storedHandoff,
    ],
  );

  // Determine the effective max balance for supply
  const effectiveMaxBalance = useMemo(() => {
    if (borrowAction !== 'supply') {
      return undefined;
    }
    return protocolInfo?.maxSupplyBalance;
  }, [borrowAction, protocolInfo?.maxSupplyBalance]);
  const unsupportedAaveNativeReserve = useMemo(
    () =>
      isUnsupportedAaveNativeReserve({
        networkId,
        providerName: providerName || borrowApiCtx.borrowApiParams?.provider,
        reserveAddress: borrowApiCtx.borrowApiParams?.reserveAddress,
      }),
    [
      borrowApiCtx.borrowApiParams?.provider,
      borrowApiCtx.borrowApiParams?.reserveAddress,
      networkId,
      providerName,
    ],
  );

  const onBorrowConfirm = useCallback(
    async (params: IManagePositionConfirmParams) => {
      const {
        amount,
        accountAddress: approvalAccountAddress,
        receiptOutcome,
        workflowHandoff,
        isSubmitCurrent,
      } = params;
      if (
        !hasRequiredData ||
        !borrowApiCtx.isBorrow ||
        (canPayWith && !isPaymentIntentCurrent()) ||
        unsupportedAaveNativeReserve
      ) {
        // Nothing was started, so the form keeps what the user typed.
        return false;
      }

      const token = tokenInfo?.token as IToken;
      const { provider, marketAddress, reserveAddress, action } =
        borrowApiCtx.borrowApiParams;
      if (handoff && handoff.target !== handoffTarget) return false;
      const shouldUnwrapNativeAaveReserve =
        action === 'borrow' &&
        shouldUseAaveNativeGateway({
          networkId,
          providerName: provider,
          reserveAddress,
        });
      const receiveToken = shouldUnwrapNativeAaveReserve
        ? buildAaveNativeGatewayReceiveToken({
            token,
            nativeToken: tokenInfo?.nativeToken?.info,
            networkId,
          })
        : token;

      // Build tags array with both new borrow tag and legacy stakeTag for backward compatibility
      const tags: string[] = [EEarnLabels.Borrow];
      if (action === 'supply' || action === 'borrow') {
        tags.push(buildBorrowTag({ provider, action }));
      }
      // Keep legacy stakeTag for backward compatibility
      if (protocolInfo?.stakeTag) {
        tags.push(protocolInfo.stakeTag);
      }

      if (handoff && action !== 'supply') return false;
      let handedOff = false;
      const isActionCurrent =
        formOwnerCapability || canPayWith
          ? () =>
              (!canPayWith || isPaymentIntentCurrent()) &&
              (!formOwnerCapability ||
                (formOwnerCapability.isCurrent() &&
                  (handedOff || !isSubmitCurrent || isSubmitCurrent())))
          : undefined;
      const fundingGuard =
        action === 'supply' && token
          ? await prepareFundingContinuation(
              amount,
              token,
              approvalAccountAddress,
            )
          : undefined;
      if (fundingGuard === false) return false;
      try {
        const started = await (
          action === 'borrow' ? handleBorrowBorrow : handleBorrowSupply
        )({
          amount,
          fundingGuard,
          isActionCurrent,
          verifyActionCurrent: formOwnerCapability?.verifyCurrent,
          accountAddress: approvalAccountAddress,
          workflowHandoff,
          provider,
          marketAddress,
          reserveAddress,
          ...(shouldUnwrapNativeAaveReserve ? { unwrap: true } : {}),
          stakingInfo: token
            ? {
                label:
                  action === 'borrow' ? EEarnLabels.Borrow : EEarnLabels.Supply,
                protocol: borrowProviderDisplayName,
                protocolLogoURI: protocolInfo?.providerDetail.logoURI,
                ...(action === 'borrow'
                  ? { receive: { token: receiveToken ?? token, amount } }
                  : { send: { token, amount } }),
                tags,
              }
            : undefined,
          onSuccess: async (data) => {
            const txid = getLastSignedTxid(data);
            onSuccess?.({
              amount,
              receiptOutcome,
              symbol: token?.symbol,
              logoURI: token?.logoURI,
              ...(accountId ? { accountId } : undefined),
              ...(txid ? { txid } : undefined),
              ...(approvalAccountAddress
                ? { expectedAccountAddress: approvalAccountAddress }
                : undefined),
            });
          },
        });
        if (!started) await fundingGuard?.onNotStarted();
        else handedOff = true;
        return started;
      } catch (error) {
        await fundingGuard?.onNotStarted();
        throw error;
      }
    },
    [
      accountId,
      borrowApiCtx,
      borrowProviderDisplayName,
      canPayWith,
      formOwnerCapability,
      handoff,
      handoffTarget,
      handleBorrowBorrow,
      handleBorrowSupply,
      hasRequiredData,
      isPaymentIntentCurrent,
      networkId,
      onSuccess,
      prepareFundingContinuation,
      protocolInfo?.providerDetail.logoURI,
      protocolInfo?.stakeTag,
      tokenInfo?.nativeToken?.info,
      tokenInfo?.token,
      unsupportedAaveNativeReserve,
    ],
  );

  // If no required data, render placeholder to maintain layout. With Pay
  // with it also waits for the wallet, so the form doesn't change kind once
  // the token it starts on is known; and where the form buys with one of
  // the tokens it takes (Pendle), for that list and the pick from it: the
  // form is keyed by that token, so starting on its own token and changing
  // a moment later would build it again, restarting what it shows
  const isStakeAssetComing =
    isWaitingForStakeAsset &&
    !hasValidHandoffWrappedStakeToken &&
    !retainedConfirmedWrappedAsset;
  if (canPayWith && pay.hasError) {
    return (
      <YStack px="$5">
        <EarnAccountMarketsError
          testID="earn-deposit-wallet-retry"
          onRetry={() => pay.refresh()}
        />
        {stakeBeforeFooter}
      </YStack>
    );
  }
  if (
    !hasRequiredData ||
    (canPayWith &&
      ((Boolean(depositSymbol) && !pay.isLoaded) || isStakeAssetComing))
  ) {
    if (
      useBorrowApi &&
      borrowMarketAddress &&
      borrowReserveAddress !== undefined &&
      (borrowAction === 'supply' || borrowAction === 'borrow')
    ) {
      return (
        <ManagePosition
          accountId={accountId}
          accountAddress={isExternalForm ? borrowAccountAddress : undefined}
          ownerCapability={formOwnerCapability}
          networkId={networkId}
          providerName=""
          action={borrowAction}
          balance="0"
          price="0"
          tokenImageUri={fallbackTokenImageUri}
          tokenSymbol={tokenInfo?.token.symbol}
          isDisabled
          borrowMarketAddress={borrowMarketAddress}
          borrowReserveAddress={borrowReserveAddress}
          beforeFooter={beforeFooter}
          actionLabel={borrowActionLabel}
          inputTitle={payInputTitle}
          showSwapOrBridge={!canPayWith}
          offerSwitch={offerSwitch}
          isInModalContext={isInModalContext}
          isEarnForm
        />
      );
    }
    // Once the protocol is known, the protocol's own layout (Pendle's line,
    // rows and button) and the token the form is likely to start on: Pay
    // with's pick once the wallet is read, the page's token before that. The
    // form that follows then only fills it in
    const standInToken = hasRequiredData ? payToken?.token : undefined;
    let standInSymbol = tokenInfo?.token.symbol;
    if (standInToken) {
      standInSymbol = standInToken.symbol;
    } else if (canPayWith && hasRequiredData) {
      standInSymbol = depositSymbol;
    }
    // The logo always the symbol's. Pendle's page image is its route's, not
    // the token's, so until the token is known its place holds a
    // placeholder, as in the loading frame before
    let standInImage = standInToken?.logoURI;
    if (!standInToken && tokenInfo?.token.symbol === standInSymbol) {
      standInImage = tokenInfo?.token.logoURI;
    }
    if (!standInImage && !standInToken && !isPendleProvider) {
      standInImage = fallbackTokenImageUri;
    }
    return (
      <EarnStakeForm
        onLegacyApprovalCleared={onLegacyApprovalCleared}
        isLegacyApprovalBlocked={isLegacyApprovalBlocked}
        accountId={accountId}
        networkId={networkId}
        balance={payToken?.amount ?? '0'}
        balanceLoading={canPayWith && hasRequiredData && !payToken}
        tokenImageUri={standInImage}
        tokenImageLoading={!standInImage}
        tokenSymbol={standInSymbol}
        isDisabled
        inputTitle={payInputTitle}
        hideTradeOrBuy={canPayWith}
        offerSwitch={offerSwitch}
        approveTarget={{
          accountId,
          networkId,
          spenderAddress: '',
        }}
        isInModalContext={isInModalContext}
        beforeFooter={beforeFooter}
        footerActionOverride={footerActionOverride}
        protocolSwitchConfig={protocolSwitchConfig}
        providerName={hasRequiredData ? providerName : undefined}
        providerLogo={protocolInfo?.providerDetail.logoURI}
        receiveInputConfig={hasRequiredData ? receiveInputConfig : undefined}
        showApyDetail={showApyDetail}
        approveType={hasRequiredData ? effectiveApproveType : undefined}
        tokenSelectorTriggerProps={
          hasRequiredData ? stakeTokenSelectorTriggerProps : undefined
        }
      />
    );
  }

  let retainedView: ReactElement | undefined;
  const retainedEntry = depositTaskRegistry.find(retainedOwnerKey);
  const needsRetainedValidation =
    !isEtherFiProvider ||
    Boolean(
      retainedEntry && hasUncertainTransaction(retainedEntry.state.getTask()),
    );
  if (needsRetainedValidation && retained.status === 'checking') {
    retainedView = <Spinner />;
  } else if (needsRetainedValidation && retained.status === 'unavailable') {
    retainedView = (
      <Notice
        type="critical"
        title={intl.formatMessage({
          id: ETranslations.global_an_error_occurred,
        })}
        action={{
          primary: intl.formatMessage({ id: ETranslations.global_retry }),
          onPrimaryPress: () => {
            retained.retry();
            void retryStakeAssets();
          },
        }}
      />
    );
  } else if (
    retainedTask &&
    !activeStakeAsset &&
    !(
      stakeAssetPolicy.selection === 'fixed' &&
      isRetainedDepositToken({
        tokenInfo,
        identity: retainedTask.task.identity,
      })
    )
  ) {
    retainedView = (
      <RetainedTaskFallback
        ownerKey={retainedOwnerKey}
        retainedTask={retainedTask}
        assetsLoading={isStakeAssetsLoading !== false}
        onRetryAssets={() => void retryStakeAssets()}
        onFinished={onTaskRecoveryComplete}
      />
    );
  }

  // The swap needs the token it buys: the page's own, once it's known
  if (
    !retainedView &&
    !retainedTask &&
    !isRecoveryBlocked &&
    isSwapPath &&
    payToken
  ) {
    const depositTokenToBuy = fundingDepositToken;
    if (
      !depositTokenToBuy ||
      !Number.isInteger(depositTokenToBuy.decimals) ||
      depositTokenToBuy.decimals < 0
    ) {
      return (
        <Notice
          type="critical"
          title={intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          })}
          action={
            onRefreshTokenInfo
              ? {
                  primary: intl.formatMessage({
                    id: ETranslations.global_retry,
                  }),
                  onPrimaryPress: onRefreshTokenInfo,
                }
              : undefined
          }
        />
      );
    }
    // The wallet's entry for the token the swap buys, for its price
    const heldSwapToken = pay.tokens.find((item) =>
      isPendleProvider || usesWrappedSwapFunding
        ? item.networkId === networkId &&
          getPayTokenAddress(item) === swapTokenAddress
        : item.isDepositToken,
    );
    // The deposit form's own word for it: Supply on a lending market, Buy
    // on Pendle. The line under the box says what that brings, and for
    // Pendle what its own form says: the PT you receive
    let actionLabel = intl.formatMessage({ id: ETranslations.earn_deposit });
    let depositLineLabel = copy.youDeposit;
    if (isBorrowStake) {
      actionLabel =
        borrowActionLabel ??
        intl.formatMessage({ id: ETranslations.defi_supply });
      depositLineLabel = copy.youSupply;
    } else if (isPendleProvider) {
      actionLabel = intl.formatMessage({ id: ETranslations.global_buy });
      depositLineLabel = intl.formatMessage({
        id: ETranslations.swap_review_you_receive,
      });
    }
    if (
      isUSDai &&
      payToken.networkId === networkId &&
      getUSDaiPaymentToken({
        networkId,
        address: payToken.token.address,
        isNative: payToken.token.isNative,
      }) === 'USDC'
    ) {
      return (
        <USDaiUsdcDepositForm
          key={`usd-ai-usdc|${accountId}|${networkId}|${protocolInfo?.vault ?? ''}|${payToken.key}|${payCurrencyResetEpoch}`}
          accountId={accountId}
          networkId={networkId}
          vault={protocolInfo?.vault || undefined}
          protocolLogoURI={protocolInfo?.providerDetail.logoURI}
          depositTokenLogoURI={
            depositTokenToBuy.logoURI || fallbackTokenImageUri
          }
          payToken={payToken}
          onOpenPayWith={handleOpenPayWith}
          payWithTrigger={payWithTrigger}
          initialAmount={inputStartAmount}
          onAmountChange={handleAmountChange}
          onRefreshBalance={handleRefreshPayBalance}
          beforeSwap={handleBeforeFunding}
          validateStakeAmount={validateStakeAmount}
          offerSwitch={offerSwitch}
          isDisabled={
            isDisabled ||
            isPaymentSelectionBlocked ||
            isPendingDraftCurrencyConfirm ||
            (pay.isExternalOwner && !pay.owner?.isCurrent()) ||
            Boolean(payToken.accountId && payToken.accountId !== accountId) ||
            Boolean(footerActionOverride) ||
            (isExternalForm && !formOwnerCapability?.isCurrent())
          }
          isPaymentIntentCurrent={isPaymentIntentCurrent}
          isInModalContext={isInModalContext}
          onSuccess={(result) => {
            onRefreshTokenInfo?.();
            void refreshPayTokens();
            onSuccess?.({
              amount: result.amount,
              symbol: result.symbol,
              logoURI:
                result.symbol === 'USDai'
                  ? depositTokenToBuy.logoURI || fallbackTokenImageUri
                  : payToken.token.logoURI,
              ...(accountId ? { accountId } : undefined),
              ...(result.txId ? { txid: result.txId } : undefined),
            });
            if (isPaymentIntentCurrent()) {
              setStartAmount(undefined);
              handleAmountChange('');
            }
          }}
        />
      );
    }
    return (
      <EarnRouterSwapDepositForm
        // Another provider or token starts the form over
        key={`${providerName}|${protocolInfo?.vault ?? ''}|${payToken.key}|${payCurrencyResetEpoch}`}
        accountId={accountId}
        networkId={networkId}
        externalOwner={pay.owner}
        requiresExternalOwner={pay.isExternalOwner}
        // The whole amount went across and landed on the offer's network
        // (12-10): Pay with moves to it, with what came as the amount
        onBridgeLanded={(landedAmount) => {
          const landed = pay.tokens.find((item) => item.isDepositToken);
          if (!landed) return;
          const landedSymbol = landed.token.symbol.toUpperCase();
          currentActualPaySymbolRef.current = landedSymbol;
          typedAmountRef.current = landedAmount;
          typedAmountPaySymbolRef.current = landedAmount
            ? landedSymbol
            : undefined;
          if (payWith?.onHandoffAmount) {
            payWith.onHandoffAmount({
              amount: landedAmount,
              symbol: landedSymbol,
              payKey: landed.key,
            });
          } else {
            onAmountChange?.(landedAmount);
          }
          setStartAmount(landedAmount);
          setPayKey(landed.key);
        }}
        onTransferHold={setHeldPayToken}
        onSwapHold={setIsSwapFundingHeld}
        // A bridge pays from the token's own network and account
        payNetworkId={
          payMode === 'bridgeThenDeposit' ? payToken.networkId : undefined
        }
        payAccountId={
          payMode === 'bridgeThenDeposit'
            ? payToken.accountId || accountId
            : undefined
        }
        actionLabel={actionLabel}
        depositLineLabel={depositLineLabel}
        // A restored selection can still reconcile an existing order. New
        // USD.AI swaps must go through the verified USDC form above.
        supportsSwapFunding={!protocolExecutesStake && !isUSDai}
        isDisabled={
          isDisabled ||
          isPendingDraftCurrencyConfirm ||
          (isExternalForm && !formOwnerCapability?.isCurrent())
        }
        isPaymentSelectionBlocked={
          isPaymentSelectionBlocked || isPendingDraftCurrencyConfirm
        }
        isPaymentIntentCurrent={isPaymentIntentCurrent}
        fundingAssetGuard={checkFundingAsset ? fundingAssetGuard : undefined}
        apr={payOfferApr}
        payToken={payToken}
        payTokens={pay.heldTokens}
        depositToken={{
          // Pendle's buy side's token (or canonical WETH for wrapped-ETH swaps) is not the page's
          symbol:
            isPendleProvider || usesWrappedSwapFunding
              ? depositTokenToBuy.symbol
              : depositSymbol,
          name: depositTokenToBuy.name,
          logoURI: depositTokenToBuy.logoURI || fallbackTokenImageUri,
          priceUsd:
            heldSwapToken && Number(heldSwapToken.priceUsd) > 0
              ? heldSwapToken.priceUsd
              : String(tokenInfo?.price ?? '0'),
          address: depositTokenToBuy.address,
          decimals: depositTokenToBuy.decimals,
          isNative: depositTokenToBuy.isNative,
          balanceMultiplier: heldSwapToken?.token.balanceMultiplier,
          inputDecimals: protocolInfo?.protocolInputDecimals,
        }}
        onOpenPayWith={handleOpenPayWith}
        payWithTrigger={payWithTrigger}
        onSwapped={handleSwapped}
        onRefreshBalance={handleRefreshPayBalance}
        beforeSwap={handleBeforeSwap}
        beforeTransfer={handleBeforeTransfer}
        transferLimits={minimumDeposit ? vaultLimits : undefined}
        footerActionOverride={footerActionOverride}
        isInModalContext={isInModalContext}
        summaryRequest={paySummaryRequest}
        revealsDepositLine={revealsDepositLine}
        initialAmount={inputStartAmount}
        onAmountChange={handleAmountChange}
        protocolSwitch={
          protocolSwitchConfig ? (
            <ProtocolSwitcher
              tokenSymbol={depositSymbol}
              accountId={accountId}
              fallbackProviderName={providerName}
              fallbackProviderLogoUri={protocolInfo?.providerDetail.logoURI}
              protocolSwitchConfig={protocolSwitchConfig}
            />
          ) : undefined
        }
        offerSwitch={offerSwitch}
      />
    );
  }

  return isBorrowStake ? (
    <ManagePosition
      key={`borrow-input-${providerName}-${borrowApiCtx.borrowApiParams?.marketAddress ?? ''}-${borrowApiCtx.borrowApiParams?.reserveAddress ?? ''}-${payCurrencyResetEpoch}`}
      accountId={accountId}
      accountAddress={isExternalForm ? borrowAccountAddress : undefined}
      ownerCapability={formOwnerCapability}
      networkId={networkId}
      providerName={providerName}
      action={borrowApiCtx.borrowApiParams.action as 'supply' | 'borrow'}
      decimals={
        protocolInfo?.protocolInputDecimals ?? tokenInfo?.token?.decimals
      }
      balance={handoffBalance ?? tokenInfo?.balanceParsed ?? ''}
      maxBalance={effectiveMaxBalance}
      initialAmount={inputStartAmount}
      // A loan's one-action window keeps the amount while the wallet is
      // open too: closed without signing, the form is as it was
      preserveSubmittedAmount={Boolean(handoff) || Boolean(isEarnLending)}
      autoSubmitKey={handoffSubmitKey}
      autoSubmitAmount={handoff?.amount}
      isAutoSubmitCurrent={isHandoffAutoSubmitCurrent}
      onAutoSubmit={handleAutoSubmit}
      offerSwitch={offerSwitch}
      onAmountChange={handleAmountChange}
      onTokenSelectorPress={
        canPayWith && canPickPayToken ? handleOpenPayWith : undefined
      }
      onRefreshBalance={canPayWith ? handleRefreshPayBalance : undefined}
      payWithTrigger={
        canPayWith
          ? {
              ...buildKeyboardPressProps(
                canPickPayToken ? handleOpenPayWith : undefined,
              ),
              ...payWithTrigger,
            }
          : undefined
      }
      inputTitle={payInputTitle}
      showSwapOrBridge={!canPayWith}
      tokenImageUri={tokenInfo?.token.logoURI || fallbackTokenImageUri}
      tokenSymbol={tokenInfo?.token.symbol}
      price={tokenInfo?.price ? String(tokenInfo.price) : '0'}
      onConfirm={
        catalogSupplyBlocked || isPendingDraftCurrencyConfirm
          ? undefined
          : onBorrowConfirm
      }
      approveType={
        borrowApiCtx.borrowApiParams.action === 'supply'
          ? EApproveType.Legacy
          : undefined
      }
      approveTarget={borrowSupplyApproveTarget}
      currentAllowance={
        borrowApiCtx.borrowApiParams.action === 'supply'
          ? (initialAllowance ?? protocolInfo?.approve?.allowance)
          : undefined
      }
      tokenInfo={tokenInfo}
      isDisabled={
        isDisabled ||
        isPendingDraftCurrencyConfirm ||
        isPaymentSelectionBlocked ||
        catalogSupplyBlocked ||
        unsupportedAaveNativeReserve ||
        isRecoveryBlocked ||
        (isExternalForm &&
          (!formOwnerCapability?.isCurrent() || !borrowAccountAddress))
      }
      borrowDelegationApproveTarget={borrowDelegationApproveTarget}
      borrowMarketAddress={borrowApiCtx.borrowApiParams?.marketAddress ?? ''}
      borrowReserveAddress={borrowApiCtx.borrowApiParams?.reserveAddress ?? ''}
      beforeFooter={stakeBeforeFooter}
      showApyDetail={showApyDetail}
      actionLabel={borrowActionLabel}
      isInModalContext={isInModalContext}
      isEarnForm
    />
  ) : (
    retainedView || (
      <EarnStakeForm
        retainedTask={retainedTask}
        onLegacyApprovalCleared={onLegacyApprovalCleared}
        isLegacyApprovalBlocked={isLegacyApprovalBlocked}
        // Include protocol identity (provider/vault) so switching between
        // protocols that share the same deposit token still remounts the
        // form and drops the previous protocol's transactionConfirmation.
        // Sourced from protocolInfo (same origin as the manage data), so the
        // key flips exactly when fresh protocol data lands.
        key={`stake-input-${protocolInfo?.provider ?? ''}-${protocolInfo?.vault ?? ''}-${selectedStakeTokenUniqueKey || tokenInfo?.token?.uniqueKey || 'default'}-${payCurrencyResetEpoch}`}
        accountId={accountId}
        networkId={networkId}
        decimals={
          protocolInfo?.protocolInputDecimals ??
          effectiveStakeTokenInfo?.token?.decimals
        }
        balance={handoffBalance ?? effectiveStakeTokenInfo?.balanceParsed ?? ''}
        isBalanceVerified={Boolean(
          isEarnDesktopDesignPlatform() &&
          stakeAssetPolicy.selection === 'fixed' &&
          !activeStakeAsset &&
          handoffBalance === undefined &&
          !isWaitingForStakeAsset &&
          !isStakeAssetRefreshing &&
          tokenInfo?.balanceVerified &&
          isVerifiedEarnBalance(tokenInfo.balanceParsed) &&
          tokenInfo.accountId === accountId &&
          tokenInfo.networkId === networkId &&
          tokenInfo.token.networkId === networkId &&
          (tokenInfo.token.isNative ||
            normalizeEarnPayTokenAddress({
              networkId,
              address: tokenInfo.token.address,
            })) &&
          protocolInfo?.earnAccount?.accountId === accountId &&
          protocolInfo.earnAccount.networkId === networkId &&
          protocolInfo.earnAccount.accountAddress &&
          (!canPayWith ||
            (payToken &&
              !isSwapPath &&
              payToken.networkId === networkId &&
              payToken.accountId === accountId &&
              Boolean(payToken.token.isNative) ===
                Boolean(tokenInfo.token.isNative) &&
              (tokenInfo.token.isNative ||
                normalizeEarnPayTokenAddress({
                  networkId,
                  address: payToken.token.address,
                }) ===
                  normalizeEarnPayTokenAddress({
                    networkId,
                    address: tokenInfo.token.address,
                  })) &&
              (!pay.isExternalOwner || pay.owner?.isCurrent()))) &&
          (!isExternalForm || formOwnerCapability?.isCurrent()),
        )}
        initialAmount={inputStartAmount}
        autoSubmitKey={handoffSubmitKey}
        completedFunding={
          isEarnDesktopDesignPlatform() ? handoff?.funding : undefined
        }
        isFundedDeposit={Boolean(handoff)}
        isAutoSubmitCurrent={handoff ? isHandoffAutoSubmitCurrent : undefined}
        preserveSubmittedAmount={Boolean(handoff)}
        onAutoSubmit={handleAutoSubmit}
        onAmountChange={handleAmountChange}
        offerSwitch={offerSwitch}
        collapsesDepositLine={collapsesDepositLine}
        onRefreshBalance={canPayWith ? handleRefreshPayBalance : undefined}
        hideTradeOrBuy={canPayWith}
        tokenImageUri={
          effectiveStakeTokenInfo?.token.logoURI || fallbackTokenImageUri
        }
        // Token metadata not in yet and no image came from route params:
        // skeleton the icon rather than flashing the placeholder coin.
        // Guarded on the metadata being absent (not merely on a missing
        // image) so a token that genuinely has no logo still renders its
        // fallback instead of a skeleton that never resolves (OK-59961).
        tokenImageLoading={
          !effectiveStakeTokenInfo?.token && !fallbackTokenImageUri
        }
        tokenSymbol={effectiveStakeTokenInfo?.token.symbol}
        isStakeAssetLoading={isWaitingForStakeAsset}
        isStakeAssetRefreshing={isStakeAssetRefreshing}
        providerLogo={protocolInfo?.providerDetail.logoURI}
        providerName={protocolInfo?.provider}
        onConfirm={isPendingDraftCurrencyConfirm ? undefined : onConfirm}
        approveType={effectiveApproveType}
        currentAllowance={initialAllowance}
        minTransactionFee={protocolInfo?.minTransactionFee}
        estimateFeeUTXO={estimateFeeUTXO}
        onFeeRateChange={onFeeRateChange}
        tokenInfo={effectiveStakeTokenInfo}
        protocolInfo={protocolInfo}
        isDisabled={
          isDisabled ||
          isPendingDraftCurrencyConfirm ||
          isPaymentSelectionBlocked ||
          !isStakeAssetReady ||
          isRecoveryBlocked ||
          (isExternalForm && !formOwnerCapability?.isCurrent())
        }
        approveTarget={{
          accountId,
          networkId,
          spenderAddress: approveSpenderAddress,
          token: effectiveStakeTokenInfo?.token,
        }}
        postWrapApproveTarget={
          stakeType === 'wrap'
            ? {
                spenderAddress: approveSpenderAddress,
                token: wrappedStakeAsset?.info,
              }
            : undefined
        }
        beforeFooter={
          stakeAssetsError ||
          wrappedStakeAssetsError ||
          missingWrappedStakeAsset ||
          selectedStakeApproval.error ? (
            <>
              {stakeBeforeFooter}
              <Notice
                type="critical"
                title={intl.formatMessage({
                  id: ETranslations.global_an_error_occurred,
                })}
                action={{
                  primary: intl.formatMessage({
                    id: ETranslations.global_retry,
                  }),
                  onPrimaryPress: () => {
                    if (
                      stakeAssetsError ||
                      wrappedStakeAssetsError ||
                      missingWrappedStakeAsset
                    ) {
                      void retryStakeAssets();
                      void retryWrappedToken();
                    }
                    if (selectedStakeApproval.error) {
                      void selectedStakeApproval.retry();
                    }
                  },
                }}
              />
            </>
          ) : (
            stakeBeforeFooter
          )
        }
        footerActionOverride={footerActionOverride}
        showApyDetail={showApyDetail}
        suppressPlatformBonus={suppressPlatformBonus}
        isInModalContext={isInModalContext}
        protocolSwitchConfig={protocolSwitchConfig}
        ongoingValidator={ongoingValidator}
        receiveInputConfig={receiveInputConfig}
        inputTitle={
          stakePresentation.transactionLayout === 'market'
            ? intl.formatMessage({ id: ETranslations.content__amount })
            : undefined
        }
        tokenSelectorTriggerProps={stakeTokenSelectorTriggerProps}
        requestSymbol={stakeRequestSymbol}
        transactionInputTokenAddress={selectedStakeTokenAddress}
        transactionOutputTokenAddress={receiveInputConfig?.tokenAddress ?? ''}
        stakeType={stakeType}
        isQuoteExpired={isQuoteExpired}
        onQuoteReset={onQuoteReset}
        onTaskRecoveryComplete={onTaskRecoveryComplete}
        refreshKey={refreshKey}
        onQuoteRefreshingChange={onQuoteRefreshingChange}
        pendleSlippage={pendleSlippage}
      />
    )
  );
};

export function StakeSection(
  props: ComponentProps<typeof StakeSectionContent>,
) {
  const provider = props.protocolInfo?.provider ?? '';
  const needsAssetList =
    !props.useBorrowApi &&
    getEarnProtocol(provider).getStakeAssetPolicy().selection !== 'fixed';
  const key = needsAssetList
    ? JSON.stringify([
        props.accountId,
        props.networkId,
        provider,
        props.protocolInfo?.vault,
        props.protocolInfo?.symbol,
        Boolean(props.tokenInfo),
      ])
    : 'default';

  return <StakeSectionContent key={key} {...props} />;
}
