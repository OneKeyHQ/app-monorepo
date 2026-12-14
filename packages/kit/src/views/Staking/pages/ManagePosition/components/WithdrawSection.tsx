import type { ReactElement, ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import { YStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useNetworkLogoUri } from '@onekeyhq/kit/src/hooks/useNetworkLogoUri';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  getBorrowBalanceAmount,
  hasPositiveBorrowBalance,
} from '@onekeyhq/kit/src/views/Borrow/components/borrowBalance.utils';
import {
  filterUnsupportedAaveNativeReserveAssets,
  isUnsupportedAaveNativeReserve,
  shouldUseAaveNativeGateway,
} from '@onekeyhq/kit/src/views/Borrow/components/borrowNativeReserve.utils';
import {
  BorrowRepayPosition,
  type IRepayWithCollateralConfirmParams,
} from '@onekeyhq/kit/src/views/Borrow/components/BorrowRepayPosition';
import {
  getBorrowRepayDebtBalance,
  getBorrowRepayMaxInputBalance,
  getBorrowRepayWalletBalance,
} from '@onekeyhq/kit/src/views/Borrow/components/borrowRepayPosition.utils';
import {
  buildAaveNativeGatewayReceiveToken,
  buildBorrowTokenFromAsset,
  getBorrowAssetByReserveAddress,
  getValidBorrowSelectedAsset,
  resolveBorrowTokenApproveSpenderAddress,
} from '@onekeyhq/kit/src/views/Borrow/components/borrowReserve.utils';
import { ManagePosition } from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition';
import type { IManagePositionConfirmParams } from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition/types';
import { resolveBorrowRepayAllBalance } from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition/utils';
import {
  useUniversalBorrowRepay,
  useUniversalBorrowRepayWithCollateral,
  useUniversalBorrowWithdraw,
} from '@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowHooks';
import { EarnAprSuffixText } from '@onekeyhq/kit/src/views/Earn/components/EarnAprSuffixText';
import { EarnFundingUnknownNotice } from '@onekeyhq/kit/src/views/Earn/components/EarnFundingUnknownNotice';
import {
  getEarnAnalyticsLayout,
  useIsEarnDesktopDesign,
} from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import {
  EApproveType,
  type EBorrowActionsEnum,
  EEarnLabels,
  EStakingActionType,
  type IBorrowAsset,
  type IBorrowAssetsList,
  type IEarnTokenInfo,
  type IEarnTokenItem,
  type IEarnUtmParams,
  type IEarnWithdrawType,
  type IProtocolInfo,
} from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

import { EarnWithdrawForm } from '../../../components/EarnProtocolForms/Withdraw';
import {
  EarnWithdrawOrderForm,
  type IEarnWithdrawOrderDone,
} from '../../../components/EarnWithdrawOrderForm';
import { useWithdrawOrderInWindow } from '../../../components/EarnWithdrawOrderForm.utils';
import { ProtocolSwitchRow } from '../../../components/UniversalStake/ProtocolSwitchRow';
import { useWithdrawSendHold } from '../../../earnWithdrawTask/useWithdrawSendHold';
import { useBorrowApiParams } from '../../../hooks/useBorrowApiParams';
import { useEarnWithdrawAssets } from '../../../hooks/useEarnWithdrawAssets';
import { useUniversalWithdraw } from '../../../hooks/useUniversalHooks';
import { buildBorrowTag, resolveStakeTokenAddress } from '../../../utils/utils';
import { resolveWithdrawShareToken } from '../../Withdraw/withdrawShareTokenUtils';
import { buildManagePageApproveInfo } from '../hooks/useManagePage.utils';

import {
  type IScopedBorrowManagePageResult,
  buildSelectedBorrowManagePageRequestKey,
  resolveBorrowManageApproveType,
  resolveBorrowManageTokenInfo,
  resolveScopedBorrowManagePageResult,
  settleScopedBorrowManagePageRequest,
} from './WithdrawSection.utils';

import type { IManagePositionFooterAction } from './ManagePositionContent';
import type { IManagePageV2ReceiveInputConfig } from '../../../components/ManagePageV2ReceiveInput';
import type { IEarnOutcome } from '../../../components/UniversalStake/EarnFormSummary';
import type { IUniversalWithdrawWorkflowHandoff } from '../../../earnWithdrawTask/types';
import type { IUniversalWithdrawResult } from '../../../hooks/useUniversalHooks';

// What a withdrawal took, for whoever opened the form
export type IWithdrawSuccessInfo = {
  amount?: string;
  receiptOutcome?: IEarnOutcome;
  // The token, for a deposit's done view
  symbol?: string;
  logoURI?: string;
  // It waits out a cooldown or a queue, so the tokens are not in the wallet yet
  isQueued?: boolean;
  // ms; when a queued withdrawal can be claimed, where the server said (B7)
  claimableAt?: number;
  isShareAmount?: boolean;
  // What reaches the wallet where the way taken charges a fee (an instant
  // withdrawal's): the form's You receive
  receivedAmount?: string;
  // A loan's Repay or Withdraw collateral, for its done view
  borrowAction?: 'repay' | 'withdraw';
};

type IBorrowSelectedAssetState = {
  asset: IBorrowAsset;
  scopeKey: string;
};

export const WithdrawSection = ({
  accountId,
  networkId,
  tokenInfo: suppliedTokenInfo,
  protocolInfo,
  isDisabled,
  onSuccess,
  onLegacyApprovalCleared,
  isLegacyApprovalBlocked,
  beforeFooter,
  footerActionOverride,
  showApyDetail,
  isInModalContext,
  fallbackTokenImageUri,
  utm,
  useBorrowApi,
  borrowMarketAddress,
  borrowReserveAddress,
  borrowAction,
  defaultCollateralReserveAddress,
  borrowActionLabel,
  receiveInputConfig,
  pendleSlippage,
  isQuoteExpired,
  onQuoteReset,
  refreshKey,
  onQuoteRefreshingChange,
  repayWithCollateralSetupReadyProgressKey,
  onRepayWithCollateralSetupReadyProgressKeyChange,
  offerSwitch,
  isEarnLending,
  actionLabel,
  onRefreshTokenInfo,
}: {
  accountId: string;
  networkId: string;
  tokenInfo?: IEarnTokenInfo;
  protocolInfo?: IProtocolInfo;
  isDisabled?: boolean;
  onSuccess?: (info?: IWithdrawSuccessInfo) => void;
  onLegacyApprovalCleared?: () => void;
  isLegacyApprovalBlocked?: boolean;
  beforeFooter?: ReactElement | null;
  footerActionOverride?: IManagePositionFooterAction;
  showApyDetail?: boolean;
  isInModalContext?: boolean;
  fallbackTokenImageUri?: string;
  utm?: IEarnUtmParams;
  useBorrowApi?: boolean;
  borrowMarketAddress?: string;
  borrowReserveAddress?: string;
  // The Earn lending details page's form: the withdrawal is of the page's
  // asset alone, in the Earn forms' look
  isEarnLending?: boolean;
  // The side's verb as its tab names it, for the button
  actionLabel?: string;
  borrowAction?: 'supply' | 'withdraw' | 'borrow' | 'repay';
  defaultCollateralReserveAddress?: string;
  borrowActionLabel?: string;
  receiveInputConfig?: IManagePageV2ReceiveInputConfig;
  pendleSlippage?: number;
  isQuoteExpired?: boolean;
  onQuoteReset?: () => void;
  refreshKey?: number;
  onQuoteRefreshingChange?: (loading: boolean) => void;
  repayWithCollateralSetupReadyProgressKey?: string;
  onRepayWithCollateralSetupReadyProgressKeyChange?: (
    progressKey: string,
  ) => void;
  // The position's protocol, named in a row under the amount box (a modal
  // for one side of a position)
  offerSwitch?: ReactNode;
  // Reads the position again (a Recheck of a withdrawal whose send is unknown)
  onRefreshTokenInfo?: () => void;
}) => {
  const intl = useIntl();
  // Early return if no tokenInfo or protocolInfo
  // This happens when there's no account or no address
  const navigation = useAppNavigation();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const isOrderInWindow = useWithdrawOrderInWindow();
  const providerName = useMemo(
    () => protocolInfo?.provider ?? '',
    [protocolInfo?.provider],
  );
  const earnProtocol = useMemo(
    () => getEarnProtocol(providerName),
    [providerName],
  );
  const vaultShares = earnProtocol.getWithdrawShareSource() === 'vault';
  const shareInput = useMemo(
    () =>
      vaultShares
        ? resolveWithdrawShareToken({
            accountId,
            networkId,
            provider: providerName,
            protocolInfo,
            tokenInfo: suppliedTokenInfo,
          })
        : undefined,
    [
      vaultShares,
      accountId,
      networkId,
      providerName,
      protocolInfo,
      suppliedTokenInfo,
    ],
  );
  const tokenInfo = shareInput ? shareInput.tokenInfo : suppliedTokenInfo;
  const hasRequiredData = tokenInfo && protocolInfo;
  const withdrawUiPolicy = earnProtocol.getWithdrawUiPolicy();
  const amountUnit =
    earnProtocol.getWithdrawAmountUnit() === 'shares' ? 'shares' : undefined;
  const supportsReceiveAssetSelection =
    withdrawUiPolicy.receiveAssetSelection === 'enabled';
  const hasWithdrawApprove = Boolean(
    !vaultShares &&
    protocolInfo?.withdrawApprove?.approveTarget &&
    protocolInfo.withdrawApprove.tokenAddress,
  );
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
  // In a modal or on the withdraw page the card names what the withdrawal
  // takes from: the caller's offer card, else one from the position's own
  // details (Lido, which the token's offers don't list)
  const networkLogoURI = useNetworkLogoUri({ networkId });
  const apyText = protocolInfo?.apyDetail?.description?.text;
  const shownOfferSwitch = useMemo(() => {
    if (offerSwitch || !isInModalContext || !protocolInfo) {
      return offerSwitch;
    }
    return (
      <ProtocolSwitchRow
        logoURI={protocolInfo.providerDetail.logoURI}
        networkLogoURI={networkLogoURI}
        name={borrowProviderDisplayName}
        aprElement={
          // A loan's withdraw names its market alone (D473, P271)
          apyText && !useBorrowApi ? (
            <EarnAprSuffixText text={apyText} size="$headingLg" />
          ) : null
        }
        isSwitchEnabled={false}
        showChevron={false}
        onPress={noop}
      />
    );
  }, [
    apyText,
    borrowProviderDisplayName,
    isInModalContext,
    networkLogoURI,
    offerSwitch,
    protocolInfo,
    useBorrowApi,
  ]);

  const token = useMemo(
    () => (tokenInfo?.token ? (tokenInfo.token as IToken) : undefined),
    [tokenInfo],
  );
  const borrowAssetSelectionScopeKey = useMemo(
    () =>
      [
        useBorrowApi ? 'borrow' : 'earn',
        accountId,
        networkId,
        providerName,
        borrowMarketAddress,
        borrowAction,
        borrowReserveAddress,
      ].join('|'),
    [
      accountId,
      borrowAction,
      borrowMarketAddress,
      borrowReserveAddress,
      networkId,
      providerName,
      useBorrowApi,
    ],
  );
  const [selectedAssetState, setSelectedAssetState] =
    useState<IBorrowSelectedAssetState | null>(null);
  const selectedAsset = useMemo(
    () =>
      selectedAssetState?.scopeKey === borrowAssetSelectionScopeKey
        ? selectedAssetState.asset
        : null,
    [borrowAssetSelectionScopeKey, selectedAssetState],
  );
  const selectedAssetReserveAddress = selectedAsset?.reserveAddress;
  const selectedBorrowManagePageType = useMemo(() => {
    if (
      selectedAssetReserveAddress === undefined ||
      !useBorrowApi ||
      (borrowAction !== 'withdraw' && borrowAction !== 'repay')
    ) {
      return undefined;
    }

    return borrowAction;
  }, [borrowAction, selectedAssetReserveAddress, useBorrowApi]);
  const selectedBorrowManagePageRequestKey = useMemo(
    () =>
      buildSelectedBorrowManagePageRequestKey({
        accountId,
        networkId,
        provider: providerName,
        marketAddress: borrowMarketAddress,
        reserveAddress: selectedAssetReserveAddress,
        action: selectedBorrowManagePageType,
      }),
    [
      accountId,
      borrowMarketAddress,
      networkId,
      providerName,
      selectedAssetReserveAddress,
      selectedBorrowManagePageType,
    ],
  );
  const {
    result: selectedBorrowManagePageResult,
    isLoading: selectedBorrowManagePageRequestLoading,
  } = usePromiseResult<IScopedBorrowManagePageResult | undefined>(
    async () => {
      if (
        !selectedBorrowManagePageRequestKey ||
        !selectedBorrowManagePageType ||
        selectedAssetReserveAddress === undefined ||
        !accountId ||
        !networkId ||
        !providerName ||
        !borrowMarketAddress ||
        !useBorrowApi
      ) {
        return undefined;
      }
      return settleScopedBorrowManagePageRequest({
        requestKey: selectedBorrowManagePageRequestKey,
        request: () =>
          backgroundApiProxy.serviceStaking.getBorrowManagePage({
            accountId,
            networkId,
            provider: providerName,
            marketAddress: borrowMarketAddress,
            reserveAddress: selectedAssetReserveAddress,
            type: selectedBorrowManagePageType,
          }),
      });
    },
    [
      accountId,
      borrowMarketAddress,
      networkId,
      providerName,
      selectedAssetReserveAddress,
      selectedBorrowManagePageType,
      selectedBorrowManagePageRequestKey,
      useBorrowApi,
    ],
    {
      watchLoading: true,
      undefinedResultIfReRun: true,
    },
  );
  const {
    data: selectedBorrowManagePageData,
    isPending: selectedBorrowManagePageLoading,
  } = resolveScopedBorrowManagePageResult({
    requestKey: selectedBorrowManagePageRequestKey,
    result: selectedBorrowManagePageResult,
    isLoading: selectedBorrowManagePageRequestLoading,
  });
  const selectedBorrowManagePageApproveInfo = useMemo(
    () =>
      selectedBorrowManagePageData
        ? buildManagePageApproveInfo(selectedBorrowManagePageData)
        : undefined,
    [selectedBorrowManagePageData],
  );
  const effectiveBorrowTokenInfo = useMemo(
    () =>
      resolveBorrowManageTokenInfo({
        action: borrowAction,
        hasSelectedAsset: !!selectedAsset,
        selectedManagePageData: selectedBorrowManagePageData,
        fallbackTokenInfo: tokenInfo,
      }),
    [borrowAction, selectedAsset, selectedBorrowManagePageData, tokenInfo],
  );
  const effectiveBorrowApproveInfo = useMemo(() => {
    if (selectedBorrowManagePageType) {
      return selectedBorrowManagePageApproveInfo;
    }
    return protocolInfo?.approve;
  }, [
    protocolInfo?.approve,
    selectedBorrowManagePageApproveInfo,
    selectedBorrowManagePageType,
  ]);
  const borrowTokenApproveNeeded =
    !!useBorrowApi &&
    (borrowAction === 'repay' ||
      (borrowAction === 'withdraw' &&
        !!effectiveBorrowApproveInfo?.approveTarget));
  const effectiveToken = useMemo<IToken | undefined>(
    () =>
      selectedAsset
        ? buildBorrowTokenFromAsset({ asset: selectedAsset, networkId })
        : token,
    [networkId, selectedAsset, token],
  );
  const approveAssetFallbackBaseToken = effectiveToken ?? token;
  const fallbackApproveAssetToken = useMemo<IToken | undefined>(() => {
    if (
      !effectiveBorrowApproveInfo?.approveAsset ||
      !approveAssetFallbackBaseToken
    ) {
      return undefined;
    }
    return {
      ...approveAssetFallbackBaseToken,
      address: effectiveBorrowApproveInfo.approveAsset,
      isNative: false,
      networkId,
    };
  }, [
    approveAssetFallbackBaseToken,
    effectiveBorrowApproveInfo?.approveAsset,
    networkId,
  ]);
  const { result: fetchedApproveAssetToken } = usePromiseResult<
    IToken | undefined
  >(
    async () => {
      if (
        !effectiveBorrowApproveInfo?.approveAsset ||
        !accountId ||
        !networkId
      ) {
        return undefined;
      }
      const approveAssetToken = await backgroundApiProxy.serviceToken.getToken({
        accountId,
        networkId,
        tokenIdOnNetwork: effectiveBorrowApproveInfo.approveAsset,
        tokenInfoOnly: true,
      });
      return approveAssetToken ?? undefined;
    },
    [accountId, networkId, effectiveBorrowApproveInfo?.approveAsset],
    {
      undefinedResultIfReRun: true,
    },
  );
  const approveAssetToken =
    fetchedApproveAssetToken ?? fallbackApproveAssetToken;
  const withdrawApproveToken = useMemo(() => {
    const withdrawApprove = protocolInfo?.withdrawApprove;
    if (!withdrawApprove?.tokenAddress || !token) {
      return token;
    }
    return {
      ...token,
      address: withdrawApprove.tokenAddress,
      isNative: false,
      ...(amountUnit !== 'shares' &&
        withdrawApprove.inputToken && {
          symbol: withdrawApprove.inputToken.symbol,
          displaySymbol: undefined,
          name: withdrawApprove.inputToken.symbol,
          logoURI: withdrawApprove.inputToken.logoURI ?? '',
          decimals: protocolInfo?.protocolInputDecimals ?? token.decimals,
        }),
    };
  }, [
    amountUnit,
    protocolInfo?.protocolInputDecimals,
    protocolInfo?.withdrawApprove,
    token,
  ]);
  const approvalToken = useMemo(() => {
    if (borrowTokenApproveNeeded) {
      if (effectiveBorrowApproveInfo?.approveAsset) {
        return approveAssetToken;
      }
      return effectiveToken;
    }
    if (hasWithdrawApprove) {
      return withdrawApproveToken;
    }
    return token;
  }, [
    approveAssetToken,
    borrowTokenApproveNeeded,
    effectiveBorrowApproveInfo?.approveAsset,
    effectiveToken,
    hasWithdrawApprove,
    token,
    withdrawApproveToken,
  ]);
  const useApproveTarget =
    withdrawUiPolicy.allowNonQueuedApproval ||
    hasWithdrawApprove ||
    borrowTokenApproveNeeded;

  const approveSpenderAddress = useMemo(() => {
    if (!useApproveTarget) {
      return '';
    }

    if (useBorrowApi) {
      return resolveBorrowTokenApproveSpenderAddress({
        providerName,
        marketAddress: borrowMarketAddress,
        backendApproveTarget: effectiveBorrowApproveInfo?.approveTarget,
        tokenIsNative: approvalToken?.isNative,
      });
    }

    if (hasWithdrawApprove) {
      return protocolInfo?.withdrawApprove?.approveTarget ?? '';
    }

    return getEarnProtocol(providerName).resolveApproveSpenderAddress({
      protocolVault: protocolInfo?.vault,
      backendApproveTarget: effectiveBorrowApproveInfo?.approveTarget,
    });
  }, [
    approvalToken?.isNative,
    borrowMarketAddress,
    effectiveBorrowApproveInfo?.approveTarget,
    hasWithdrawApprove,
    protocolInfo?.withdrawApprove?.approveTarget,
    useApproveTarget,
    useBorrowApi,
    providerName,
    protocolInfo?.vault,
  ]);
  const backendApproveType = hasWithdrawApprove
    ? EApproveType.Legacy
    : effectiveBorrowApproveInfo?.approveType;
  const effectiveApproveType = useMemo(() => {
    const resolvedApproveType = getEarnProtocol(
      providerName,
    ).resolveApproveType({
      networkId,
      tokenIsNative: approvalToken?.isNative,
      approveSpenderAddress,
      backendApproveType,
    });
    return resolveBorrowManageApproveType({
      isBorrowTokenApproval: !!useBorrowApi && borrowTokenApproveNeeded,
      approveType: resolvedApproveType,
    });
  }, [
    approvalToken?.isNative,
    approveSpenderAddress,
    backendApproveType,
    borrowTokenApproveNeeded,
    networkId,
    providerName,
    useBorrowApi,
  ]);

  const hasApprovalToken = Boolean(approvalToken);
  const approvalTokenAddress = approvalToken?.address;
  const approvalTokenIsNative = approvalToken?.isNative;
  const { result: initialAllowanceResult } = usePromiseResult(
    async () => {
      if (
        !effectiveApproveType ||
        !approveSpenderAddress ||
        !accountId ||
        !networkId ||
        !hasApprovalToken ||
        approvalTokenIsNative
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
          spenderAddress: getEarnProtocol(
            providerName,
          ).resolveAllowanceSpenderAddress({
            networkId,
            approveType: effectiveApproveType,
            approveSpenderAddress,
          }),
          tokenAddress: approvalTokenAddress || '',
        });
      return { allowanceParsed };
    },
    [
      effectiveApproveType,
      approveSpenderAddress,
      accountId,
      networkId,
      providerName,
      hasApprovalToken,
      approvalTokenAddress,
      approvalTokenIsNative,
      footerActionOverride?.loading,
    ],
    { watchLoading: true, undefinedResultIfReRun: true },
  );

  const approveTarget = useMemo(() => {
    if (!effectiveApproveType || !approveSpenderAddress || !approvalToken) {
      return undefined;
    }
    return {
      accountId,
      networkId,
      spenderAddress: approveSpenderAddress,
      token: approvalToken,
    };
  }, [
    accountId,
    approvalToken,
    approveSpenderAddress,
    effectiveApproveType,
    networkId,
  ]);

  // Fetch selectable assets for Withdraw/Repay popover
  const { result: assetsList, isLoading: assetsListLoading } =
    usePromiseResult<IBorrowAssetsList>(
      async () => {
        if (
          !accountId ||
          !networkId ||
          !providerName ||
          !borrowMarketAddress ||
          !useBorrowApi ||
          (borrowAction !== 'withdraw' && borrowAction !== 'repay')
        ) {
          return { assets: [] };
        }
        return backgroundApiProxy.serviceStaking.getBorrowAssetsList({
          accountId,
          networkId,
          provider: providerName,
          marketAddress: borrowMarketAddress,
          action: borrowAction as EBorrowActionsEnum,
        });
      },
      [
        accountId,
        networkId,
        providerName,
        borrowMarketAddress,
        useBorrowApi,
        borrowAction,
      ],
      {
        initResult: { assets: [] },
        watchLoading: true,
      },
    );
  const selectableBorrowAssets = useMemo(() => {
    const assets = filterUnsupportedAaveNativeReserveAssets({
      assets: assetsList.assets,
      networkId,
      providerName,
    });
    if (borrowAction === 'withdraw') {
      return assets.filter((asset) => hasPositiveBorrowBalance(asset.supplied));
    }
    if (borrowAction === 'repay') {
      return assets.filter((asset) => hasPositiveBorrowBalance(asset.borrowed));
    }
    return assets;
  }, [assetsList.assets, borrowAction, networkId, providerName]);
  useEffect(() => {
    setSelectedAssetState((prev) => {
      if (!prev) {
        return null;
      }
      if (prev.scopeKey !== borrowAssetSelectionScopeKey) {
        return null;
      }
      if (assetsListLoading) {
        return prev;
      }
      const matchedAsset = getValidBorrowSelectedAsset({
        assets: selectableBorrowAssets,
        selectedAsset: prev.asset,
      });
      if (!matchedAsset) {
        return null;
      }
      if (matchedAsset === prev.asset) {
        return prev;
      }
      return {
        ...prev,
        asset: matchedAsset,
      };
    });
  }, [assetsListLoading, borrowAssetSelectionScopeKey, selectableBorrowAssets]);

  const {
    assets: selectableReceiveAssets,
    selectedAsset: selectedReceiveAsset,
    selectAsset: setSelectedReceiveAsset,
    status: withdrawAssetsStatus,
    retry: retryWithdrawAssets,
  } = useEarnWithdrawAssets({
    enabled: Boolean(
      hasRequiredData && supportsReceiveAssetSelection && !useBorrowApi,
    ),
    accountId,
    networkId,
    provider: providerName,
    symbol: protocolInfo?.symbol ?? '',
    vault: protocolInfo?.vault || undefined,
  });

  const handleOpenReceiveTokenSelector = useCallback(() => {
    if (!accountId || !protocolInfo?.symbol) return;
    const currentAddress = selectedReceiveAsset?.info?.isNative
      ? 'native'
      : selectedReceiveAsset?.info?.address;
    navigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.EarnTokenSelect,
      params: {
        networkId,
        accountId,
        provider: providerName,
        symbol: protocolInfo.symbol,
        vault: protocolInfo.vault || undefined,
        action: 'unstake' as const,
        currentTokenAddress: currentAddress,
        onSelect: (item: IEarnTokenItem) => {
          setSelectedReceiveAsset(item);
        },
      },
    });
  }, [
    accountId,
    networkId,
    providerName,
    protocolInfo?.symbol,
    protocolInfo?.vault,
    selectedReceiveAsset?.info,
    setSelectedReceiveAsset,
    navigation,
  ]);

  const receiveTokenSelectorTriggerProps = useMemo(() => {
    if (
      !supportsReceiveAssetSelection ||
      useBorrowApi ||
      !selectableReceiveAssets.length
    ) {
      return undefined;
    }

    return {
      disabled: selectableReceiveAssets.length <= 1,
      onPress:
        selectableReceiveAssets.length > 1
          ? handleOpenReceiveTokenSelector
          : undefined,
    };
  }, [
    supportsReceiveAssetSelection,
    useBorrowApi,
    selectableReceiveAssets.length,
    handleOpenReceiveTokenSelector,
  ]);

  const effectiveReceiveInputConfig = useMemo<
    IManagePageV2ReceiveInputConfig | undefined
  >(() => {
    if (!supportsReceiveAssetSelection || useBorrowApi) {
      return receiveInputConfig;
    }

    const selectedToken = selectedReceiveAsset?.info;
    const selectedTokenAddress = resolveStakeTokenAddress({
      address: selectedToken?.address,
      isNative: selectedToken?.isNative,
    });
    const hasSelectedToken = !!selectedToken;
    const fallbackTokenAddress =
      amountUnit === 'shares' ? '' : (receiveInputConfig?.tokenAddress ?? '');

    return {
      ...receiveInputConfig,
      enabled: (receiveInputConfig?.enabled ?? false) || hasSelectedToken,
      tokenImageUri:
        selectedToken?.logoURI ?? receiveInputConfig?.tokenImageUri,
      tokenSymbol: selectedToken?.symbol ?? receiveInputConfig?.tokenSymbol,
      tokenAddress: hasSelectedToken
        ? selectedTokenAddress
        : fallbackTokenAddress,
      balance:
        selectedReceiveAsset?.balanceParsed ?? receiveInputConfig?.balance,
      price: selectedReceiveAsset?.price ?? receiveInputConfig?.price,
      tokenSelectorTriggerProps: receiveTokenSelectorTriggerProps,
    };
  }, [
    supportsReceiveAssetSelection,
    amountUnit,
    useBorrowApi,
    receiveInputConfig,
    selectedReceiveAsset?.balanceParsed,
    selectedReceiveAsset?.price,
    selectedReceiveAsset?.info,
    receiveTokenSelectorTriggerProps,
  ]);

  const selectedReceiveTokenAddress = useMemo(() => {
    return effectiveReceiveInputConfig?.tokenAddress ?? '';
  }, [effectiveReceiveInputConfig?.tokenAddress]);

  // Determine the effective reserve address (selected or default)
  const effectiveReserveAddress = useMemo(
    () => selectedAsset?.reserveAddress ?? borrowReserveAddress,
    [selectedAsset, borrowReserveAddress],
  );
  const isSelectedBorrowAssetValid = useMemo(
    () =>
      !selectedAsset ||
      !!getValidBorrowSelectedAsset({
        assets: selectableBorrowAssets,
        selectedAsset,
      }),
    [selectableBorrowAssets, selectedAsset],
  );

  // Handle token selection from popover
  const handleTokenSelect = useCallback(
    (item: IBorrowAsset) => {
      setSelectedAssetState({
        asset: item,
        scopeKey: borrowAssetSelectionScopeKey,
      });
    },
    [borrowAssetSelectionScopeKey],
  );

  const borrowApiCtx = useBorrowApiParams({
    useBorrowApi,
    networkId,
    provider: providerName,
    marketAddress: borrowMarketAddress,
    reserveAddress: effectiveReserveAddress,
    accountId,
    action: borrowAction,
  });
  const isBorrowWithdraw =
    borrowApiCtx.isBorrow &&
    (borrowApiCtx.borrowApiParams.action === 'withdraw' ||
      borrowApiCtx.borrowApiParams.action === 'repay');
  const unsupportedAaveNativeReserve = useMemo(
    () =>
      isUnsupportedAaveNativeReserve({
        networkId,
        providerName,
        reserveAddress: effectiveReserveAddress,
      }),
    [effectiveReserveAddress, networkId, providerName],
  );

  // Determine the effective token info (from selected asset or default)
  const effectiveTokenSymbol = useMemo(
    () => selectedAsset?.token?.symbol ?? token?.symbol ?? '',
    [selectedAsset, token],
  );
  const effectiveTokenImageUri = useMemo(
    () =>
      selectedAsset?.token?.logoURI ?? token?.logoURI ?? fallbackTokenImageUri,
    [selectedAsset, token, fallbackTokenImageUri],
  );
  const effectiveDecimals = useMemo(
    () =>
      selectedAsset?.token?.decimals ??
      protocolInfo?.protocolInputDecimals ??
      token?.decimals,
    [selectedAsset, protocolInfo?.protocolInputDecimals, token?.decimals],
  );

  const selectedRepayManagePageData =
    borrowAction === 'repay' ? selectedBorrowManagePageData : undefined;
  const selectedRepayLoading =
    borrowAction === 'repay' ? selectedBorrowManagePageLoading : false;

  const currentRepayAsset = useMemo(() => {
    if (borrowAction !== 'repay' || selectedAsset) {
      return undefined;
    }

    return getBorrowAssetByReserveAddress({
      assets: selectableBorrowAssets,
      reserveAddress: borrowReserveAddress,
    });
  }, [
    borrowAction,
    borrowReserveAddress,
    selectableBorrowAssets,
    selectedAsset,
  ]);

  const repayDebtAsset = useMemo(
    () => selectedAsset ?? currentRepayAsset,
    [currentRepayAsset, selectedAsset],
  );

  const effectiveDebtBalance = useMemo(() => {
    if (borrowAction !== 'repay') {
      return undefined;
    }
    if (selectedAsset && selectedRepayManagePageData?.debt?.data?.balance) {
      return selectedRepayManagePageData.debt.data.balance;
    }
    return getBorrowRepayDebtBalance({
      selectedAsset: repayDebtAsset,
      fallbackDebtBalance: protocolInfo?.debtBalance,
    });
  }, [
    borrowAction,
    protocolInfo?.debtBalance,
    repayDebtAsset,
    selectedAsset,
    selectedRepayManagePageData?.debt?.data?.balance,
  ]);

  const selectedRepayWalletBalance = useMemo(() => {
    if (borrowAction !== 'repay') {
      return {
        balance: '0',
        missingWalletBalance: false,
      };
    }
    if (!selectedAsset) {
      return {
        balance: protocolInfo?.activeBalance ?? '0',
        missingWalletBalance: false,
      };
    }
    if (selectedRepayManagePageData?.repay?.data?.balance !== undefined) {
      return {
        balance: selectedRepayManagePageData.repay.data.balance,
        missingWalletBalance: false,
      };
    }
    return getBorrowRepayWalletBalance({
      selectedAsset,
    });
  }, [
    borrowAction,
    protocolInfo?.activeBalance,
    selectedAsset,
    selectedRepayManagePageData?.repay?.data?.balance,
  ]);

  const isMissingSelectedRepayWalletBalance = useMemo(
    () =>
      borrowAction === 'repay' &&
      !!selectedAsset &&
      !selectedRepayLoading &&
      selectedRepayWalletBalance.missingWalletBalance,
    [
      borrowAction,
      selectedAsset,
      selectedRepayLoading,
      selectedRepayWalletBalance.missingWalletBalance,
    ],
  );
  const isMissingSelectedBorrowTokenInfo =
    !!selectedAsset && !effectiveBorrowTokenInfo;
  const isBorrowRepayInputDisabled =
    isDisabled ||
    unsupportedAaveNativeReserve ||
    !isSelectedBorrowAssetValid ||
    isMissingSelectedBorrowTokenInfo ||
    (!!selectedAsset &&
      !!selectedBorrowManagePageType &&
      !!selectedBorrowManagePageLoading) ||
    isMissingSelectedRepayWalletBalance;

  // Determine the effective balance (from selected asset or default)
  const effectiveBalance = useMemo(() => {
    if (borrowAction === 'repay' && selectedAsset) {
      return selectedRepayWalletBalance.balance;
    }
    if (borrowAction === 'withdraw' && selectedAsset) {
      return (
        selectedBorrowManagePageData?.withdraw?.data?.balance ??
        getBorrowBalanceAmount(selectedAsset.supplied)
      );
    }
    if (selectedAsset) {
      return getBorrowBalanceAmount(selectedAsset.supplied);
    }
    return protocolInfo?.activeBalance ?? '0';
  }, [
    selectedAsset,
    borrowAction,
    selectedBorrowManagePageData?.withdraw?.data?.balance,
    selectedRepayWalletBalance.balance,
    protocolInfo?.activeBalance,
  ]);

  // Determine the effective max input balance for repay (min of wallet and debt)
  const effectiveMaxBalance = useMemo(() => {
    if (borrowAction !== 'repay') {
      return undefined;
    }
    if (selectedAsset) {
      const selectedMaxBalance =
        selectedRepayManagePageData?.repay?.data?.maxBalance;
      if (selectedMaxBalance !== undefined) {
        return selectedMaxBalance;
      }
      if (selectedRepayWalletBalance.missingWalletBalance) {
        return undefined;
      }
      return getBorrowRepayMaxInputBalance({
        walletBalance: selectedRepayWalletBalance.balance,
        debtBalance: effectiveDebtBalance,
      });
    }
    return protocolInfo?.maxRepayBalance;
  }, [
    borrowAction,
    selectedAsset,
    selectedRepayWalletBalance.balance,
    selectedRepayWalletBalance.missingWalletBalance,
    effectiveDebtBalance,
    protocolInfo?.maxRepayBalance,
    selectedRepayManagePageData?.repay?.data?.maxBalance,
  ]);

  const withdrawRequestSymbol = useMemo(
    () => protocolInfo?.symbol || token?.symbol || '',
    [protocolInfo?.symbol, token?.symbol],
  );
  const vault = useMemo(() => protocolInfo?.vault || '', [protocolInfo?.vault]);
  const handleWithdraw = useUniversalWithdraw({ accountId, networkId });
  const withdrawAbortRef = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      withdrawAbortRef.current?.abort();
    },
    [],
  );
  const borrowAccountAddress =
    protocolInfo?.earnAccount?.accountId === accountId &&
    protocolInfo.earnAccount.networkId === networkId
      ? protocolInfo.earnAccount.accountAddress
      : undefined;
  const handleBorrowWithdraw = useUniversalBorrowWithdraw({
    accountId,
    networkId,
    accountAddress: borrowAccountAddress,
  });
  const handleBorrowRepay = useUniversalBorrowRepay({
    accountId,
    networkId,
    accountAddress: borrowAccountAddress,
  });
  const handleBorrowRepayWithCollateral = useUniversalBorrowRepayWithCollateral(
    {
      accountId,
      networkId,
      accountAddress: borrowAccountAddress,
    },
  );

  const onConfirm = useCallback(
    async ({
      amount,
      withdrawAll,
      isTaskIntentCurrent,
      effectiveApy,
      useEthenaCooldown,
      resumeEthenaCooldownUnstake,
      onStepChange,
      onEthenaCooldownUnstakeReady,
      onEthenaCooldownUnstakeCompleted,
      withdrawType,
      isActionCurrent,
      isSendCurrent,
      isResultCurrent,
      taskAccountAddress,
      workflowHandoff,
      receiveAmount,
    }: {
      amount: string;
      withdrawAll: boolean;
      isTaskIntentCurrent?: () => boolean;
      effectiveApy?: string | number;
      useEthenaCooldown?: boolean;
      resumeEthenaCooldownUnstake?: boolean;
      onStepChange?: (step: number) => void;
      onEthenaCooldownUnstakeReady?: () => void;
      onEthenaCooldownUnstakeCompleted?: () => void;
      withdrawType?: IEarnWithdrawType;
      isActionCurrent?: () => boolean;
      isSendCurrent?: () => boolean;
      isResultCurrent?: () => boolean;
      taskAccountAddress?: string;
      workflowHandoff?: IUniversalWithdrawWorkflowHandoff;
      // The selected way's You receive, net of its fee
      receiveAmount?: string;
    }) => {
      // Nothing was started, so the form keeps what the user typed.
      if (!hasRequiredData) return false;

      if (borrowApiCtx.isBorrow) return false;

      withdrawAbortRef.current?.abort();
      const abortController = new AbortController();
      withdrawAbortRef.current = abortController;
      const isQueued = Boolean(useEthenaCooldown) || withdrawType === 'queued';
      const isShareTokenWithdraw = amountUnit === 'shares';
      const notifySuccess = (result?: IUniversalWithdrawResult) => {
        onSuccess?.({
          amount,
          symbol:
            (isShareTokenWithdraw
              ? undefined
              : protocolInfo?.withdrawApprove?.inputToken?.symbol) ??
            effectiveTokenSymbol,
          logoURI: token?.logoURI,
          isQueued,
          claimableAt: isQueued ? result?.claimableAt : undefined,
          isShareAmount: isShareTokenWithdraw,
          receivedAmount: isShareTokenWithdraw ? undefined : receiveAmount,
        });
        defaultLogger.staking.page.unstaking({
          token,
          stakingProtocol: providerName,
          layout: getEarnAnalyticsLayout(isEarnDesktopDesign),
        });
      };

      return handleWithdraw({
        amount,
        // identity,
        protocolVault: earnUtils.shouldSendEarnProtocolVault({
          providerName,
        })
          ? vault
          : undefined,
        symbol: withdrawRequestSymbol,
        provider: providerName,
        inputTokenAddress: tokenInfo?.token?.isNative
          ? ''
          : (tokenInfo?.token?.address ?? ''),
        outputTokenAddress: selectedReceiveTokenAddress,
        slippage: pendleSlippage,
        effectiveApy,
        utm,
        useEthenaCooldown,
        resumeEthenaCooldownUnstake,
        withdrawType,
        onStepChange,
        onEthenaCooldownUnstakeReady,
        onEthenaCooldownUnstakeCompleted: () => {
          onEthenaCooldownUnstakeCompleted?.();
          notifySuccess();
        },
        signal: abortController.signal,
        isActionCurrent,
        isSendCurrent,
        isResultCurrent,
        taskAccountAddress:
          taskAccountAddress ??
          (protocolInfo?.earnAccount?.accountId === accountId &&
          protocolInfo.earnAccount.networkId === networkId
            ? protocolInfo.earnAccount.accountAddress
            : undefined),
        workflowHandoff,
        stakingInfo: {
          label:
            withdrawUiPolicy.action === 'swap'
              ? EEarnLabels.Sell
              : EEarnLabels.Withdraw,
          protocol: earnUtils.getEarnProviderName({
            providerName,
          }),
          protocolLogoURI: protocolInfo?.providerDetail.logoURI,
          tags: [protocolInfo?.stakeTag || ''],
          send:
            withdrawUiPolicy.action === 'swap' && token
              ? { token, amount }
              : undefined,
        },
        withdrawAll,
        isTaskIntentCurrent,
        onSuccess: (_txs, result) => notifySuccess(result),
      });
    },
    [
      hasRequiredData,
      amountUnit,
      effectiveTokenSymbol,
      protocolInfo?.withdrawApprove?.inputToken?.symbol,
      handleWithdraw,
      protocolInfo?.earnAccount,
      accountId,
      networkId,
      utm,
      // identity,
      providerName,
      vault,
      protocolInfo?.providerDetail.logoURI,
      onSuccess,
      token,
      protocolInfo?.stakeTag,
      withdrawRequestSymbol,
      tokenInfo?.token?.address,
      tokenInfo?.token?.isNative,
      selectedReceiveTokenAddress,
      borrowApiCtx.isBorrow,
      pendleSlippage,
      withdrawUiPolicy.action,
      isEarnDesktopDesign,
    ],
  );

  const onBorrowConfirm = useCallback(
    async ({
      amount,
      withdrawAll,
      repayAll,
      accountAddress: approvalAccountAddress,
      workflowHandoff,
    }: IManagePositionConfirmParams) => {
      if (
        !borrowApiCtx.isBorrow ||
        unsupportedAaveNativeReserve ||
        !isSelectedBorrowAssetValid
      ) {
        // Nothing was started, so the form keeps what the user typed.
        return false;
      }

      const { provider, marketAddress, action } = borrowApiCtx.borrowApiParams;
      // Use effective reserve address (from selected asset or default)
      const reserveAddress = effectiveReserveAddress ?? '';
      const shouldUnwrapNativeAaveReserve =
        action === 'withdraw' &&
        shouldUseAaveNativeGateway({
          networkId,
          providerName: provider,
          reserveAddress,
        });
      const receiveToken = shouldUnwrapNativeAaveReserve
        ? buildAaveNativeGatewayReceiveToken({
            token: effectiveToken,
            nativeToken: tokenInfo?.nativeToken?.info,
            networkId,
          })
        : effectiveToken;

      // Build tags array with both new borrow tag and legacy stakeTag for backward compatibility
      const buildTags = (actionType: 'withdraw' | 'repay'): string[] => {
        const tags: string[] = [
          EEarnLabels.Borrow,
          buildBorrowTag({ provider, action: actionType }),
        ];
        // Keep legacy stakeTag for backward compatibility
        if (protocolInfo?.stakeTag) {
          tags.push(protocolInfo.stakeTag);
        }
        return tags;
      };

      if (action === 'repay') {
        return handleBorrowRepay({
          amount,
          accountAddress: approvalAccountAddress,
          workflowHandoff,
          provider,
          marketAddress,
          reserveAddress,
          repayAll,
          stakingInfo: effectiveToken
            ? {
                label: EEarnLabels.Repay,
                protocol: borrowProviderDisplayName,
                protocolLogoURI: protocolInfo?.providerDetail.logoURI,
                send: { token: effectiveToken, amount },
                tags: buildTags('repay'),
              }
            : undefined,
          onSuccess: () => {
            onSuccess?.({
              amount,
              symbol: effectiveToken?.symbol,
              logoURI: effectiveToken?.logoURI,
              borrowAction: 'repay',
            });
          },
        });
      }

      return handleBorrowWithdraw({
        amount,
        accountAddress: approvalAccountAddress,
        workflowHandoff,
        provider,
        marketAddress,
        reserveAddress,
        withdrawAll,
        ...(shouldUnwrapNativeAaveReserve ? { unwrap: true } : {}),
        stakingInfo: effectiveToken
          ? {
              label: EEarnLabels.Withdraw,
              protocol: borrowProviderDisplayName,
              protocolLogoURI: protocolInfo?.providerDetail.logoURI,
              receive: { token: receiveToken ?? effectiveToken, amount },
              tags: buildTags('withdraw'),
            }
          : undefined,
        onSuccess: () => {
          onSuccess?.({
            amount,
            symbol: (receiveToken ?? effectiveToken)?.symbol,
            logoURI: (receiveToken ?? effectiveToken)?.logoURI,
            borrowAction: 'withdraw',
          });
        },
      });
    },
    [
      borrowApiCtx,
      borrowProviderDisplayName,
      effectiveReserveAddress,
      effectiveToken,
      handleBorrowRepay,
      handleBorrowWithdraw,
      isSelectedBorrowAssetValid,
      networkId,
      onSuccess,
      protocolInfo?.providerDetail.logoURI,
      protocolInfo?.stakeTag,
      tokenInfo?.nativeToken?.info,
      unsupportedAaveNativeReserve,
    ],
  );

  // Fetch fresh collateral positions from API instead of using stale props
  const { result: freshBorrowReserves, isLoading: collateralLoading } =
    usePromiseResult(
      async () => {
        if (
          !useBorrowApi ||
          !borrowMarketAddress ||
          !accountId ||
          !providerName ||
          borrowApiCtx.borrowApiParams?.action !== 'repay'
        ) {
          return undefined;
        }
        return backgroundApiProxy.serviceStaking.getBorrowReserves({
          provider: providerName,
          networkId,
          marketAddress: borrowMarketAddress,
          accountId,
        });
      },
      [
        useBorrowApi,
        borrowMarketAddress,
        accountId,
        networkId,
        providerName,
        borrowApiCtx.borrowApiParams?.action,
      ],
      { watchLoading: true },
    );

  const effectiveRepayAllBalance = useMemo(() => {
    if (borrowAction !== 'repay') {
      return undefined;
    }
    return resolveBorrowRepayAllBalance({
      selectedDebtBalance: selectedAsset ? effectiveDebtBalance : undefined,
      protocolDebtBalance: protocolInfo?.debtBalance,
      reserveAddress: effectiveReserveAddress,
      tokenAddress: token?.address,
      repayTokenSymbol: effectiveTokenSymbol,
      borrowedAssets: freshBorrowReserves?.borrowed?.assets,
    });
  }, [
    borrowAction,
    effectiveDebtBalance,
    effectiveReserveAddress,
    effectiveTokenSymbol,
    freshBorrowReserves?.borrowed?.assets,
    protocolInfo?.debtBalance,
    selectedAsset,
    token?.address,
  ]);

  const collateralAssets = useMemo(() => {
    const suppliedAssets = freshBorrowReserves?.supplied?.assets ?? [];
    return suppliedAssets
      .filter((item) => item.canBeCollateral)
      .map((item) => ({
        reserveAddress: item.reserveAddress,
        token: item.token,
        supplied: {
          title: item.suppliedAmount.title,
          description: item.suppliedAmount.description,
        },
      }));
  }, [freshBorrowReserves?.supplied?.assets]);

  const onBorrowRepayWithCollateralConfirm = useCallback(
    async ({
      amount,
      collateralReserveAddress,
      repayAll,
      slippageBps,
      routeKey,
      collateralAmount,
      collateralAsset,
      needsSetupLut,
      onSetupReadyForRepay,
      isActionCurrent,
    }: IRepayWithCollateralConfirmParams) => {
      if (!borrowApiCtx.isBorrow) {
        return false;
      }

      const { provider, marketAddress } = borrowApiCtx.borrowApiParams;
      const reserveAddress = effectiveReserveAddress ?? '';

      const tags: string[] = [
        EEarnLabels.Borrow,
        buildBorrowTag({ provider, action: 'repay' }),
      ];
      if (protocolInfo?.stakeTag) {
        tags.push(protocolInfo.stakeTag);
      }

      return handleBorrowRepayWithCollateral({
        amount,
        provider,
        marketAddress,
        reserveAddress,
        collateralReserveAddress,
        needsSetupLut,
        isActionCurrent,
        repayAll,
        slippageBps,
        routeKey,
        stakingInfo: {
          label: EEarnLabels.Repay,
          protocol: borrowProviderDisplayName,
          protocolLogoURI: protocolInfo?.providerDetail.logoURI,
          send: {
            token: {
              ...collateralAsset.token,
              isNative: false,
              networkId,
            } as IToken,
            amount: collateralAmount || '0',
          },
          tags,
        },
        onSetupLutReadyForRepay: onSetupReadyForRepay,
        onSuccess: () => {
          onSuccess?.({
            amount,
            symbol: effectiveToken?.symbol,
            logoURI: effectiveToken?.logoURI,
            borrowAction: 'repay',
          });
        },
      });
    },
    [
      borrowApiCtx,
      borrowProviderDisplayName,
      effectiveReserveAddress,
      effectiveToken,
      handleBorrowRepayWithCollateral,
      networkId,
      onSuccess,
      protocolInfo?.providerDetail.logoURI,
      protocolInfo?.stakeTag,
    ],
  );

  // A withdrawal from this position whose send may have gone out without a
  // result holds the form in place until a Recheck finds it on record or the
  // user lets it go (T5). History stays on the title bar's clock.
  const withdrawHold = useWithdrawSendHold(
    !isBorrowWithdraw && accountId && networkId && providerName
      ? { accountId, networkId, provider: providerName, vault }
      : undefined,
    onRefreshTokenInfo,
  );
  const unknownWithdrawNotice = withdrawHold.notice ? (
    <EarnFundingUnknownNotice {...withdrawHold.notice} />
  ) : null;
  const withdrawBeforeFooter =
    unknownWithdrawNotice && beforeFooter ? (
      <YStack gap="$3">
        {beforeFooter}
        {unknownWithdrawNotice}
      </YStack>
    ) : (
      (unknownWithdrawNotice ?? beforeFooter)
    );

  // A provider that withdraws per stake lists its stakes where the amount
  // box is: in the window, on the details page's form (STAKE-03) and in the
  // phone's withdraw sheet once it ships (P252)
  const showsWithdrawOrders =
    !isBorrowWithdraw &&
    protocolInfo?.withdrawAction?.type === EStakingActionType.WithdrawOrder &&
    isOrderInWindow(providerName);
  const handleWithdrawOrderDone = useCallback(
    ({ amount, claimableAt }: IEarnWithdrawOrderDone) => {
      onSuccess?.({
        amount,
        symbol: effectiveTokenSymbol,
        logoURI: token?.logoURI,
        // The stake waits out its unbonding, then is claimed
        isQueued: true,
        claimableAt,
      });
      defaultLogger.staking.page.unstaking({
        token,
        stakingProtocol: providerName,
        layout: getEarnAnalyticsLayout(isEarnDesktopDesign),
      });
    },
    [effectiveTokenSymbol, isEarnDesktopDesign, onSuccess, providerName, token],
  );

  // If no required data, render placeholder to maintain layout
  if (!hasRequiredData) {
    if (
      useBorrowApi &&
      borrowMarketAddress &&
      borrowReserveAddress !== undefined &&
      (borrowAction === 'withdraw' || borrowAction === 'repay')
    ) {
      return (
        <ManagePosition
          offerSwitch={shownOfferSwitch}
          accountId={accountId}
          networkId={networkId}
          providerName=""
          action={borrowAction}
          balance="0"
          price="0"
          isDisabled
          borrowMarketAddress={borrowMarketAddress}
          borrowReserveAddress={borrowReserveAddress}
          beforeFooter={beforeFooter}
          tokenImageUri={fallbackTokenImageUri}
          tokenSymbol={tokenInfo?.token.symbol}
          actionLabel={borrowActionLabel}
          inputTitle={intl.formatMessage({ id: ETranslations.content__amount })}
          isInModalContext={isInModalContext}
          isEarnForm={isEarnLending}
        />
      );
    }
    return (
      <EarnWithdrawForm
        onLegacyApprovalCleared={onLegacyApprovalCleared}
        isLegacyApprovalBlocked={isLegacyApprovalBlocked}
        offerSwitch={shownOfferSwitch}
        accountAddress=""
        price="0"
        balance="0"
        accountId={accountId}
        networkId={networkId}
        providerName=""
        onConfirm={async () => false}
        protocolVault=""
        isDisabled
        isInModalContext={isInModalContext}
        beforeFooter={beforeFooter}
        footerActionOverride={footerActionOverride}
        tokenImageUri={fallbackTokenImageUri}
        tokenSymbol={tokenInfo?.token.symbol}
        inputTitle={intl.formatMessage({ id: ETranslations.content__amount })}
      />
    );
  }

  if (showsWithdrawOrders && tokenInfo && protocolInfo) {
    return (
      <EarnWithdrawOrderForm
        accountId={accountId}
        networkId={networkId}
        protocolInfo={protocolInfo}
        tokenInfo={tokenInfo}
        isDisabled={isDisabled || withdrawHold.isBlocked}
        isInModalContext={isInModalContext}
        offerSwitch={shownOfferSwitch}
        beforeFooter={withdrawBeforeFooter}
        footerActionOverride={footerActionOverride}
        showApyDetail={showApyDetail}
        actionLabel={actionLabel}
        utm={utm}
        onDone={handleWithdrawOrderDone}
      />
    );
  }

  let borrowWithdrawContent: ReactElement | null = null;

  if (isBorrowWithdraw) {
    if (borrowApiCtx.borrowApiParams.action === 'repay') {
      borrowWithdrawContent = (
        <BorrowRepayPosition
          accountId={accountId}
          networkId={networkId}
          accountAddress={
            protocolInfo?.earnAccount?.accountId === accountId &&
            protocolInfo.earnAccount.networkId === networkId
              ? protocolInfo.earnAccount.accountAddress
              : undefined
          }
          providerName={providerName}
          price={
            effectiveBorrowTokenInfo?.price
              ? String(effectiveBorrowTokenInfo.price)
              : '0'
          }
          decimals={effectiveDecimals}
          balance={effectiveBalance}
          maxBalance={effectiveMaxBalance}
          repayAllBalance={effectiveRepayAllBalance}
          tokenSymbol={effectiveTokenSymbol}
          tokenImageUri={effectiveTokenImageUri}
          onWalletConfirm={onBorrowConfirm}
          onRepayWithCollateralConfirm={onBorrowRepayWithCollateralConfirm}
          tokenInfo={effectiveBorrowTokenInfo}
          isDisabled={isBorrowRepayInputDisabled}
          approveType={effectiveApproveType}
          currentAllowance={initialAllowanceResult?.allowanceParsed}
          approveTarget={approveTarget}
          borrowMarketAddress={
            borrowApiCtx.borrowApiParams?.marketAddress ?? ''
          }
          borrowReserveAddress={effectiveReserveAddress ?? ''}
          beforeFooter={beforeFooter}
          showApyDetail={showApyDetail}
          actionLabel={borrowActionLabel}
          selectableAssets={selectableBorrowAssets}
          selectableAssetsLoading={assetsListLoading}
          onTokenSelect={handleTokenSelect}
          isInModalContext={isInModalContext}
          collateralAssets={collateralAssets}
          collateralLoading={!!collateralLoading}
          defaultCollateralReserveAddress={defaultCollateralReserveAddress}
          needsSetupLut={protocolInfo?.needsSetupLut}
          repayWithCollateralSetupReadyProgressKey={
            repayWithCollateralSetupReadyProgressKey
          }
          onRepayWithCollateralSetupReadyProgressKeyChange={
            onRepayWithCollateralSetupReadyProgressKeyChange
          }
          debtBalance={effectiveDebtBalance}
          // A loan's one-action window keeps the amount while the wallet is
          // open: closed without signing, the form is as it was
          preserveSubmittedAmount={Boolean(isEarnLending)}
        />
      );
    } else {
      borrowWithdrawContent = (
        <ManagePosition
          offerSwitch={shownOfferSwitch}
          accountId={accountId}
          networkId={networkId}
          providerName={providerName}
          action={borrowApiCtx.borrowApiParams.action as 'withdraw' | 'repay'}
          price={
            effectiveBorrowTokenInfo?.price
              ? String(effectiveBorrowTokenInfo.price)
              : '0'
          }
          decimals={effectiveDecimals}
          balance={effectiveBalance}
          maxBalance={effectiveMaxBalance}
          tokenSymbol={effectiveTokenSymbol}
          tokenImageUri={effectiveTokenImageUri}
          onConfirm={onBorrowConfirm}
          tokenInfo={effectiveBorrowTokenInfo}
          isDisabled={isBorrowRepayInputDisabled}
          approveType={effectiveApproveType}
          currentAllowance={initialAllowanceResult?.allowanceParsed}
          approveTarget={approveTarget}
          borrowMarketAddress={
            borrowApiCtx.borrowApiParams?.marketAddress ?? ''
          }
          borrowReserveAddress={effectiveReserveAddress ?? ''}
          beforeFooter={beforeFooter}
          showApyDetail={showApyDetail}
          actionLabel={borrowActionLabel}
          inputTitle={intl.formatMessage({ id: ETranslations.content__amount })}
          selectableAssets={isEarnLending ? undefined : selectableBorrowAssets}
          selectableAssetsLoading={assetsListLoading}
          onTokenSelect={isEarnLending ? undefined : handleTokenSelect}
          isInModalContext={isInModalContext}
          isEarnForm={isEarnLending}
          preserveSubmittedAmount={Boolean(isEarnLending)}
        />
      );
    }
  }

  return (
    <>
      {isBorrowWithdraw ? (
        borrowWithdrawContent
      ) : (
        <EarnWithdrawForm
          onLegacyApprovalCleared={onLegacyApprovalCleared}
          isLegacyApprovalBlocked={isLegacyApprovalBlocked}
          offerSwitch={shownOfferSwitch}
          accountAddress={protocolInfo?.earnAccount?.accountAddress || ''}
          price={tokenInfo?.price ? String(tokenInfo.price) : '0'}
          decimals={
            vaultShares
              ? token?.decimals
              : (protocolInfo?.protocolInputDecimals ?? token?.decimals)
          }
          balance={shareInput?.balance ?? (protocolInfo?.activeBalance || '0')}
          accountId={accountId}
          networkId={networkId}
          tokenSymbol={effectiveTokenSymbol}
          requestSymbol={withdrawRequestSymbol}
          amountUnit={amountUnit}
          withdrawAssetsReady={
            shareInput ? shareInput.ready : !!selectedReceiveAsset
          }
          withdrawAssetsStatus={withdrawAssetsStatus}
          onRetryWithdrawAssets={() => void retryWithdrawAssets()}
          tokenImageUri={token?.logoURI || fallbackTokenImageUri}
          providerLogo={protocolInfo?.providerDetail.logoURI}
          providerName={providerName}
          protocolInfo={protocolInfo}
          tokenInfo={tokenInfo}
          onConfirm={onConfirm}
          // The box says what it takes; the action's name is on the tab and
          // the button
          inputTitle={intl.formatMessage({ id: ETranslations.content__amount })}
          actionLabel={actionLabel}
          minAmount={
            Number(protocolInfo?.minUnstakeAmount) > 0
              ? String(protocolInfo?.minUnstakeAmount)
              : undefined
          }
          protocolVault={protocolInfo?.vault ?? ''}
          isDisabled={isDisabled || withdrawHold.isBlocked}
          beforeFooter={withdrawBeforeFooter}
          footerActionOverride={footerActionOverride}
          showApyDetail={showApyDetail}
          isInModalContext={isInModalContext}
          receiveInputConfig={effectiveReceiveInputConfig}
          transactionInputTokenAddress={
            tokenInfo?.token?.isNative ? '' : (tokenInfo?.token?.address ?? '')
          }
          transactionOutputTokenAddress={selectedReceiveTokenAddress}
          isQuoteExpired={isQuoteExpired}
          onQuoteReset={onQuoteReset}
          refreshKey={refreshKey}
          onQuoteRefreshingChange={onQuoteRefreshingChange}
          approveType={effectiveApproveType}
          approveTarget={approveTarget}
          currentAllowance={initialAllowanceResult?.allowanceParsed}
          receiptTokenRate={
            protocolInfo?.withdrawApprove?.receiptTokenRate ??
            protocolInfo?.receiptTokenRate ??
            protocolInfo?.morphoTokenRate
          }
          pendleSlippage={pendleSlippage}
        />
      )}
    </>
  );
};
