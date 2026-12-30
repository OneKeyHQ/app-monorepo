import { createContext, memo, useCallback, useContext } from 'react';

import { useIntl } from 'react-intl';

import { Button } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnAvailableAssetV2 } from '@onekeyhq/shared/types/earn';
import {
  EClaimType,
  EEarnLabels,
  EStakingActionType,
  type IEarnActionIcon,
  type IEarnClaimType,
  type IEarnPortfolioInvestment,
  type IEarnText,
} from '@onekeyhq/shared/types/staking';

import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { EarnText } from '../../Staking/components/ProtocolDetails/EarnText';
import { buildLocalTxStatusSyncId } from '../../Staking/utils/utils';
import {
  useIsEarnDesktopDesign,
  usesDesktopEarnReads,
} from '../hooks/useEarnLayout';
import { usePortfolioAction } from '../hooks/usePortfolioAction';
import {
  STAKING_TX_SETTLE_DELAY_MS,
  useStakingPendingTxsByInfo,
} from '../hooks/useStakingPendingTxs';
import { getEarnProtocol } from '../protocols';
import {
  type IPortfolioClaimProtocolIdentity,
  resolvePortfolioClaimProtocolIdentity,
} from '../utils/portfolioClaimUtils';

import type { IRefreshOptions } from '../hooks/useEarnPortfolio';
import type { IStakePendingTx } from '../hooks/useStakingPendingTxs';

type IPortfolioAssetStatusItem =
  IEarnPortfolioInvestment['assets'][number]['assetsStatus'][number];
type IPortfolioActionableAssetStatusItem = Omit<
  IPortfolioAssetStatusItem,
  'button'
> & {
  button: IEarnActionIcon;
};
type IPortfolioRewardAsset =
  IEarnPortfolioInvestment['assets'][number]['rewardAssets'][number];
type IPortfolioActionableRewardAsset = IPortfolioRewardAsset & {
  button: NonNullable<IPortfolioRewardAsset['button']>;
};
type IWrappedActionReward =
  | IPortfolioActionableRewardAsset
  | IEarnPortfolioInvestment['airdropAssets'][number]['airdropAssets'][number]
  | IPortfolioActionableAssetStatusItem;
type IWrappedActionButton = IWrappedActionReward['button'];

const getRewardButtonToken = (button: IWrappedActionButton) => {
  if (!('data' in button) || !button.data || !('token' in button.data)) {
    return undefined;
  }

  return button.data.token;
};

const getRewardButtonDisabled = (button: IWrappedActionButton) => {
  return 'disabled' in button ? button.disabled : undefined;
};

export const getRewardButtonText = (
  button: IWrappedActionButton,
): IEarnText | undefined => {
  if (!('text' in button) || !button.text) {
    return undefined;
  }

  return typeof button.text === 'string' ? { text: button.text } : button.text;
};

type IPortfolioPendingTxsContext = {
  positionAssets?: IEarnAvailableAssetV2[];
  onRefresh?: (options?: IRefreshOptions) => Promise<void>;
};

const PortfolioPendingTxsContext = createContext<IPortfolioPendingTxsContext>({
  onRefresh: async () => {},
});

// What a claim button refreshes once its transaction settles; My portfolio,
// the protocol detail pages and the desktop home provide it.
export const PortfolioPendingTxsProvider = ({
  value,
  children,
}: {
  value: IPortfolioPendingTxsContext;
  children: React.ReactNode;
}) => (
  <PortfolioPendingTxsContext.Provider value={value}>
    {children}
  </PortfolioPendingTxsContext.Provider>
);

export const usePortfolioPendingTxs = () =>
  useContext(PortfolioPendingTxsContext);

/** Keep receipt tokens as display assets; actions use protocol or airdrop source identities. */
const WrappedActionButtonCmp = ({
  asset,
  reward,
  claimSourceIdentity,
  rewardSymbol,
  buttonProps,
  isAlwaysButton,
  onBeforeAction,
  renderTrigger,
}: {
  asset:
    | IEarnPortfolioInvestment['assets'][number]
    | IEarnPortfolioInvestment['airdropAssets'][number];
  reward: IWrappedActionReward;
  claimSourceIdentity?: IPortfolioClaimProtocolIdentity | null;
  rewardSymbol?: string;
  /** phone positions page: its cards want a medium, full-width button */
  buttonProps?: Partial<React.ComponentProps<typeof Button>>;
  /** desktop home tiles: a button, not the desktop layout's link */
  isAlwaysButton?: boolean;
  /** phone positions page: the claim sheet closes itself as a claim starts */
  onBeforeAction?: () => void;
  /** desktop home's reward pills: the claim's trigger drawn by the caller */
  renderTrigger?: (trigger: {
    onPress: () => void;
    loading: boolean;
    disabled: boolean;
    text: NonNullable<ReturnType<typeof getRewardButtonText>>;
  }) => React.ReactNode;
}) => {
  const intl = useIntl();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { account, indexedAccount } = activeAccount;
  const { onRefresh, positionAssets } = usePortfolioPendingTxs();
  const handleActionSuccess = useCallback(
    async () =>
      onRefresh?.({
        provider: asset.metadata.protocol.providerDetail.code,
      }),
    [onRefresh, asset.metadata.protocol.providerDetail.code],
  );
  const providerName = asset?.metadata?.protocol?.providerDetail?.code;
  const usesClaimRewardTokenAddress =
    getEarnProtocol(providerName).usesClaimRewardTokenAddress();
  const isAirdrop = 'airdropAssets' in asset;
  const claimIdentity = resolvePortfolioClaimProtocolIdentity({
    isAirdrop,
    providerName,
    assetSymbol: asset.token.info.symbol,
    protocolSymbol: isAirdrop ? undefined : asset.metadata.protocol.symbol,
    assetVault: asset.metadata.protocol.vault,
    claimSymbol: isAirdrop ? asset.metadata.protocol.claimSymbol : undefined,
    claimSymbolStatus: isAirdrop
      ? asset.metadata.protocol.claimSymbolStatus
      : undefined,
    sourceIdentity: claimSourceIdentity,
  });
  const isClaimIdentityUnavailable = claimIdentity === null;
  const symbolForConfig = claimIdentity?.symbol || '';
  const vaultForConfig = claimIdentity?.vault;
  const stakedSymbolForRefresh = isAirdrop
    ? claimSourceIdentity?.symbol || claimIdentity?.symbol
    : undefined;

  const stakeTag = claimIdentity
    ? buildLocalTxStatusSyncId({
        providerName: asset.metadata.protocol.providerDetail.code,
        tokenSymbol: symbolForConfig,
        protocolVault: vaultForConfig,
      })
    : undefined;

  const pendingTxsFilter = useCallback(
    (tx: IStakePendingTx) => {
      if (!stakeTag) {
        return false;
      }
      // A cancel of a withdrawal (the positions card's Cancel) is recorded
      // as a withdrawal, a claim as a claim: the button waits on its own.
      const pendingLabel =
        reward.button.type === EStakingActionType.CancelWithdrawal
          ? EEarnLabels.Withdraw
          : EEarnLabels.Claim;
      if (
        tx.stakingInfo.label !== pendingLabel ||
        !tx.stakingInfo.tags?.includes(stakeTag)
      ) {
        return false;
      }
      // A vault can pay more than one reward token (Morpho on Katana pays
      // MORPHO and KAT), and the tag is per vault: a MORPHO claim in flight
      // put a spinner on the KAT button as well (OK-62924). Match the token
      // the pending claim receives; a claim recorded without one keeps the
      // vault-wide match.
      const pendingRewardSymbol = tx.stakingInfo.receive?.token?.symbol;
      if (pendingRewardSymbol && rewardSymbol) {
        return pendingRewardSymbol.toLowerCase() === rewardSymbol.toLowerCase();
      }
      return true;
    },
    [stakeTag, rewardSymbol, reward.button.type],
  );
  // The indexed account the way the positions are read: a wallet without a
  // network account (all networks on an HD or hardware wallet) still claims.
  const indexedAccountId = account?.indexedAccountId || indexedAccount?.id;
  const {
    earnAccountId,
    loading,
    accountResolutionFailed,
    accountUnavailable,
    retryAccount,
    handleAction,
  } = usePortfolioAction({
    accountId: account?.id || '',
    networkId: asset.metadata.network.networkId,
    indexedAccountId,
    symbol: symbolForConfig,
    provider: asset.metadata.protocol.providerDetail.code,
    vault: vaultForConfig,
    providerLogoURI: asset.metadata.protocol.providerDetail.logoURI,
    stakeTag,
    onSuccess: handleActionSuccess,
  });

  const isDesktopLayout = useIsEarnDesktopDesign();
  const trackClaim =
    usesDesktopEarnReads(isDesktopLayout) &&
    !!stakeTag &&
    (reward.button.type === EClaimType.Claim ||
      reward.button.type === EClaimType.ClaimAirdrop);
  // Airdrop rewards need not be part of the wallet's position asset list.
  const matchesClaimTag = useCallback(
    (tag: string) => tag === stakeTag,
    [stakeTag],
  );
  const {
    filteredTxs: pendingTxs = [],
    isSettling,
    isPendingHistoryVerified,
    isLoading: checkingPending,
    refreshLocalPending,
  } = useStakingPendingTxsByInfo({
    filter: pendingTxsFilter,
    // The active chain may differ from the reward chain, particularly for
    // imported accounts without an indexed wallet. Follow the actual sender.
    accountId: trackClaim ? earnAccountId : undefined,
    networkIds:
      trackClaim && earnAccountId
        ? [asset.metadata.network.networkId]
        : undefined,
    tagMatcher: trackClaim ? matchesClaimTag : undefined,
    positionAssets,
    onRefresh: handleActionSuccess,
    // As every other read after a transaction (OK-63659): fired the moment
    // the transaction confirms, a refresh reads the figures from before it
    // and has the server keep them
    onRefreshDelayMs: STAKING_TX_SETTLE_DELAY_MS,
  });
  // Keep account retry available, but never offer a claim between the
  // pending-history read and the post-confirmation portfolio refresh.
  const isPending =
    pendingTxs.length > 0 ||
    isSettling ||
    (trackClaim &&
      !accountResolutionFailed &&
      !accountUnavailable &&
      (checkingPending || !isPendingHistoryVerified));
  const onPress = useCallback(() => {
    if (isPending || loading || isClaimIdentityUnavailable) {
      return;
    }
    if (accountResolutionFailed) {
      void retryAccount();
      return;
    }

    // Only Morpho reward claims need the backend reward token selector.
    const rewardTokenAddress =
      usesClaimRewardTokenAddress &&
      'token' in asset &&
      'address' in asset.token.info &&
      asset.token.info.address
        ? asset.token.info.address
        : undefined;
    const claimRequestType: IEarnClaimType | undefined =
      'claimType' in reward ? reward.claimType : undefined;

    onBeforeAction?.();
    handleAction({
      actionIcon: reward.button,
      // Read local history at broadcast, before the order write finishes.
      onSubmitted: trackClaim ? refreshLocalPending : undefined,
      token: getRewardButtonToken(reward.button),
      rewardTokenAddress,
      claimRequestType,
      indexedAccountId,
      stakedSymbol: stakedSymbolForRefresh,
      rewardSymbol,
    });
  }, [
    handleAction,
    trackClaim,
    refreshLocalPending,
    accountResolutionFailed,
    retryAccount,
    reward,
    asset,
    usesClaimRewardTokenAddress,
    indexedAccountId,
    stakedSymbolForRefresh,
    rewardSymbol,
    isClaimIdentityUnavailable,
    loading,
    isPending,
    onBeforeAction,
  ]);

  const buttonDisabled =
    isPending ||
    accountUnavailable ||
    isClaimIdentityUnavailable ||
    getRewardButtonDisabled(reward.button);
  const buttonText = getRewardButtonText(reward.button);

  if (!buttonText) {
    return null;
  }
  let displayButtonText = buttonText;
  if (trackClaim && pendingTxs.length > 0) {
    displayButtonText = {
      text: intl.formatMessage({ id: ETranslations.global_pending }),
    };
  } else if (accountResolutionFailed) {
    displayButtonText = {
      text: `${intl.formatMessage({ id: ETranslations.global_failed })} · ${intl.formatMessage({ id: ETranslations.global_retry })}`,
    };
  }
  if (renderTrigger) {
    return renderTrigger({
      onPress,
      loading: loading || isPending,
      disabled: Boolean(loading || buttonDisabled),
      text: displayButtonText,
    });
  }
  if (!isDesktopLayout || isAlwaysButton) {
    return (
      <Button
        testID="earn-button-text-btn"
        ai="center"
        variant="secondary"
        size="small"
        {...buttonProps}
        loading={loading || isPending}
        disabled={loading || buttonDisabled}
        cursor={buttonDisabled ? 'not-allowed' : 'pointer'}
        onPress={onPress}
      >
        {/* The remote text renders outside Button.Text, so it does not pick
            up the variant's text color: a primary button needs the inverse
            text color or it vanishes on the dark theme. */}
        <EarnText
          size="$bodyMdMedium"
          color={
            buttonProps?.variant === 'primary' ? '$textInverse' : undefined
          }
          text={displayButtonText}
        />
      </Button>
    );
  }

  return (
    <Button
      testID="earn-button-text-btn"
      p="0"
      ai="center"
      variant="link"
      size="small"
      loading={loading || isPending}
      disabled={loading || buttonDisabled}
      cursor={buttonDisabled ? 'not-allowed' : 'pointer'}
      onPress={onPress}
    >
      <EarnText
        size="$bodyMdMedium"
        color="$textInfo"
        text={displayButtonText}
      />
    </Button>
  );
};

export const WrappedActionButton = memo(WrappedActionButtonCmp);
