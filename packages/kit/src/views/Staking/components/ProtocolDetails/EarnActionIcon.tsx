import { memo, useCallback, useEffect, useRef, useState } from 'react';

import { StyleSheet } from 'react-native';

import type {
  IIconButtonProps,
  IKeyOfIcons,
  IYStackProps,
} from '@onekeyhq/components';
import {
  Button,
  Divider,
  Icon,
  IconButton,
  Image,
  Popover,
  SizableText,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { showClaimWithKycDialog } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/showKYCDialog';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import {
  EEarnLabels,
  EStakingActionType,
} from '@onekeyhq/shared/types/staking';
import type {
  IEarnActionIcon,
  IEarnClaimActionIcon,
  IEarnClaimWithKycActionIcon,
  IEarnIcon,
  IEarnListaCheckActionIcon,
  IEarnPopupActionIcon,
  IEarnPortfolioActionIcon,
  IEarnText,
  IEarnToken,
  IEarnTokenInfo,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import { useCommittedEarnScopeGuard } from '../../hooks/useCommittedEarnScopeGuard';
import { useEarnSignMessage } from '../../hooks/useEarnSignMessage';
import { useUniversalWithdraw } from '../../hooks/useUniversalHooks';
import { useHandleClaim } from '../../pages/ProtocolDetails/useHandleClaim';

import { EarnAmountText } from './EarnAmountText';
import { EarnIcon } from './EarnIcon';
import { EarnText } from './EarnText';
import { useOpenStakingModalRoute } from './useOpenStakingModalRoute';

type IActionTrigger = ({
  onPress,
  loading,
  disabled,
}: {
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) => React.ReactNode;

type IEarnClaimSubmittedInfo = {
  txid: string;
  accountId: string;
  networkId: string;
  expectedAccountAddress?: string;
};

// Hook to handle claim action press
function useHandleClaimAction({
  protocolInfo,
  tokenInfo,
  token,
  onSuccess,
  onClaimSubmitted,
}: {
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  token?: IEarnToken;
  // Fires once the claim transaction is confirmed, for callers that render
  // balances the claim invalidates. Optional: existing call sites pass nothing
  // and keep what they do today.
  onSuccess?: () => void;
  // Optional parent-scoped broadcast handoff so forms that re-render during
  // quote refreshes retain the claim lock across child remounts (OK-69221).
  onClaimSubmitted?: (info: IEarnClaimSubmittedInfo) => void;
}) {
  const accountId = protocolInfo?.earnAccount?.accountId || '';
  const networkId = protocolInfo?.networkId || tokenInfo?.networkId || '';
  const scope = useCommittedEarnScopeGuard(
    JSON.stringify([
      accountId,
      networkId,
      protocolInfo?.provider,
      protocolInfo?.vault,
      token?.address,
    ]),
  );
  const abortRef = useRef<AbortController | undefined>(undefined);
  const runningRef = useRef(false);
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );
  const handleClaim = useHandleClaim({
    accountId,
    networkId,
  });

  return useCallback(
    async ({
      actionIcon,
      setLoading,
    }: {
      actionIcon: IEarnClaimActionIcon;
      setLoading: (loading: boolean) => void;
    }) => {
      if (runningRef.current) return;
      const isCurrent = scope.capture();
      if (!isCurrent()) return;
      runningRef.current = true;
      setLoading(true);
      const claimAmount =
        protocolInfo?.claimable || actionIcon.data?.balance || '0';
      const receiveToken = earnUtils.convertEarnTokenToIToken(token);
      let awaitingOnChainConfirmation = false;
      const seenTxids = new Set<string>();
      const preparationTimer = setTimeout(() => {
        if (!awaitingOnChainConfirmation && isCurrent()) {
          runningRef.current = false;
          setLoading(false);
        }
      }, 10 * 1000);

      const waitConfirmation = async (
        txid: string,
        expectedAccountAddress?: string,
      ) => {
        const trimmedTxid = txid.trim();
        if (!trimmedTxid || !accountId || !networkId) return;
        const normalizedKey = trimmedTxid.toLowerCase();
        if (seenTxids.has(normalizedKey) || awaitingOnChainConfirmation) return;
        seenTxids.add(normalizedKey);
        clearTimeout(preparationTimer);
        if (onClaimSubmitted) {
          onClaimSubmitted({
            txid: trimmedTxid,
            accountId,
            networkId,
            expectedAccountAddress: expectedAccountAddress || undefined,
          });
          return;
        }
        awaitingOnChainConfirmation = true;
        runningRef.current = true;
        if (isCurrent()) setLoading(true);
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        try {
          const finalStatus = await waitForTxFinalStatus({
            accountId,
            networkId,
            txid: trimmedTxid,
            expectedAccountAddress: expectedAccountAddress || undefined,
            signal: controller.signal,
          });
          if (
            !controller.signal.aborted &&
            isCurrent() &&
            finalStatus === EOnChainHistoryTxStatus.Success
          ) {
            await Promise.resolve(onSuccess?.());
          }
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = undefined;
          }
          awaitingOnChainConfirmation = false;
          runningRef.current = false;
          if (isCurrent()) setLoading(false);
        }
      };

      try {
        await handleClaim({
          claimType: actionIcon.type,
          symbol: protocolInfo?.symbol || '',
          protocolInfo,
          tokenInfo: tokenInfo
            ? {
                ...tokenInfo,
                token: token as IEarnToken,
              }
            : undefined,
          claimAmount,
          claimTokenAddress: token?.address,
          stakingInfo: {
            label: EEarnLabels.Claim,
            protocol: earnUtils.getEarnProviderName({
              providerName: tokenInfo?.provider || '',
            }),
            protocolLogoURI: protocolInfo?.providerDetail.logoURI,
            receive: receiveToken
              ? { token: receiveToken, amount: claimAmount }
              : undefined,
            tags: protocolInfo?.stakeTag ? [protocolInfo.stakeTag] : [],
          },
          portfolioSymbol: token?.symbol,
          onSubmitted: (txid, accountAddress) => {
            void waitConfirmation(txid, accountAddress);
          },
          onSuccess: async (data) => {
            const last = data?.[data.length - 1];
            const txid =
              last?.signedTx?.txid?.trim() || last?.decodedTx?.txid?.trim();
            if (txid && accountId && networkId) {
              await waitConfirmation(
                txid,
                protocolInfo?.earnAccount?.accountAddress,
              );
              return;
            }
            if (!onClaimSubmitted && isCurrent()) {
              await Promise.resolve(onSuccess?.());
            }
          },
        });
      } finally {
        clearTimeout(preparationTimer);
        if (!awaitingOnChainConfirmation) {
          runningRef.current = false;
          if (isCurrent()) setLoading(false);
        }
      }
    },
    [
      accountId,
      handleClaim,
      networkId,
      onClaimSubmitted,
      onSuccess,
      protocolInfo,
      scope,
      token,
      tokenInfo,
    ],
  );
}

function PopupItemLine({
  icon,
  title,
  value,
  token,
}: {
  icon?: IEarnIcon;
  token?: IEarnToken;
  title: IEarnText;
  value: string;
}) {
  return (
    <XStack gap="$2" alignItems="center" justifyContent="space-between">
      <XStack gap="$2" alignItems="center">
        <EarnIcon icon={icon} size="$4" color="$iconSubdued" />
        {token?.logoURI ? (
          <Image src={token.logoURI ?? ''} w="$4" h="$4" />
        ) : null}
        <SizableText color={title.color} size={title?.size || '$bodyMd'}>
          {title.text}
        </SizableText>
      </XStack>
      <EarnAmountText size="$bodyMdMedium">{value}</EarnAmountText>
    </XStack>
  );
}

export function ActionPopupContent({
  bulletList,
  items,
  panel,
  description,
  containerProps,
}: {
  bulletList: IEarnPopupActionIcon['data']['bulletList'];
  items: IEarnPopupActionIcon['data']['items'];
  panel: IEarnPopupActionIcon['data']['panel'];
  description: IEarnPopupActionIcon['data']['description'];
  containerProps?: IYStackProps;
}) {
  // The description block is separated from the content above it by a divider.
  // When it is the only block (e.g. Spark's liquidity-request explainer), the
  // leading divider would just add an orphan line + gap, so skip it.
  const hasContentAbove = Boolean(
    items?.length || bulletList?.length || panel?.length,
  );
  return (
    <YStack p="$5" {...containerProps}>
      {items?.length ? (
        <YStack gap="$2.5">
          {items.map(({ icon, title, value, token }) => (
            <PopupItemLine
              key={title.text}
              icon={icon}
              token={token?.info}
              title={title}
              value={value}
            />
          ))}
        </YStack>
      ) : null}
      {bulletList?.length ? (
        <YStack pt="$2" gap="$2">
          {bulletList.map((text, index) => (
            <XStack key={index} gap="$1" ai="flex-start">
              <XStack
                h="$1"
                w="$1"
                my="$1.5"
                mx="$2"
                borderRadius="$full"
                bg="$iconSubdued"
                flexShrink={0}
              />
              <SizableText
                size={text.size || '$bodySm'}
                color={text.color || '$textSubdued'}
                flex={1}
                flexWrap="wrap"
              >
                {text.text}
              </SizableText>
            </XStack>
          ))}
        </YStack>
      ) : null}
      {panel?.length ? (
        <XStack
          mt="$4"
          py="$3"
          borderWidth={StyleSheet.hairlineWidth}
          borderColor="$borderSubdued"
          borderRadius="$2"
          justifyContent="space-between"
          width="100%"
        >
          {panel.map((item, index) => (
            <YStack
              key={index}
              flex={1}
              alignItems="center"
              justifyContent="space-between"
            >
              <SizableText
                color={item.title.color || '$textSubdued'}
                size="$bodySm"
              >
                {item.title.text}
              </SizableText>
              <EarnAmountText
                color={item.description?.color || '$text'}
                size="$bodyMdMedium"
              >
                {item.description?.text || '-'}
              </EarnAmountText>
            </YStack>
          ))}
        </XStack>
      ) : null}
      {description?.length ? (
        <>
          {hasContentAbove ? <Divider my="$4" /> : null}
          {description.map((text) => (
            <EarnText
              key={text.text}
              text={text}
              size="$bodySm"
              color={text.color || '$textSubdued'}
            />
          ))}
        </>
      ) : null}
    </YStack>
  );
}

function BasicPortfolioActionIcon({
  actionIcon,
  protocolInfo,
  tokenInfo,
  trigger,
}: {
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  actionIcon: IEarnPortfolioActionIcon;
  trigger?: IActionTrigger;
}) {
  // A plain push lands only inside the staking modal: the vault page on the
  // Earn tab opens the modal (Babylon's stakes)
  const openStakingRoute = useOpenStakingModalRoute();

  const onPortfolioDetails = useCallback(() => {
    openStakingRoute({
      screen: EModalStakingRoutes.PortfolioDetails,
      params: {
        accountId: protocolInfo?.earnAccount?.accountId || '',
        networkId: tokenInfo?.networkId || '',
        symbol: protocolInfo?.symbol || '',
        provider: protocolInfo?.provider || '',
      },
    });
  }, [
    openStakingRoute,
    protocolInfo?.earnAccount?.accountId,
    protocolInfo?.provider,
    protocolInfo?.symbol,
    tokenInfo?.networkId,
  ]);

  if (trigger) {
    return trigger({
      onPress: onPortfolioDetails,
      loading: false,
      disabled: actionIcon.disabled,
    });
  }

  return (
    <Button
      testID="staking-on-portfolio-details-btn"
      disabled={actionIcon.disabled}
      variant="tertiary"
      iconAfter="ChevronRightOutline"
      onPress={onPortfolioDetails}
    >
      {actionIcon.text.text}
    </Button>
  );
}

const PortfolioActionIcon = memo(BasicPortfolioActionIcon);

function BasicClaimActionIcon({
  actionIcon,
  protocolInfo,
  tokenInfo,
  token,
  trigger,
  onSuccess,
  onClaimSubmitted,
}: {
  actionIcon: IEarnClaimActionIcon;
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  token?: IEarnToken;
  trigger?: IActionTrigger;
  onSuccess?: () => void;
  onClaimSubmitted?: (info: IEarnClaimSubmittedInfo) => void;
}) {
  const [loading, setLoading] = useState(false);
  const handleClaimAction = useHandleClaimAction({
    onSuccess,
    onClaimSubmitted,
    protocolInfo,
    tokenInfo,
    token,
  });

  if (trigger) {
    return trigger({
      onPress: () => {
        void handleClaimAction({ actionIcon, setLoading });
      },
      loading,
      disabled: loading || actionIcon?.disabled,
    });
  }

  return (
    <Button
      testID="staking-handle-claim-action-btn"
      size="small"
      variant="primary"
      loading={loading}
      disabled={loading || actionIcon?.disabled}
      onPress={() => handleClaimAction({ actionIcon, setLoading })}
    >
      {typeof actionIcon.text === 'string'
        ? actionIcon.text
        : actionIcon.text.text}
    </Button>
  );
}

const ClaimActionIcon = memo(BasicClaimActionIcon);

function BasicListaCheckActionIcon({
  actionIcon,
  protocolInfo,
  token,
  trigger,
  onSuccess,
}: {
  actionIcon: IEarnListaCheckActionIcon;
  protocolInfo?: IProtocolInfo;
  token?: IEarnToken;
  trigger?: IActionTrigger;
  // Fires once the server has accepted the signature: the reward amount and
  // its Claim button only exist in the next detail response, so the caller
  // has to refetch (OK-62942). The positions page does the same.
  onSuccess?: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const signMessage = useEarnSignMessage({
    accountId: protocolInfo?.earnAccount?.accountId,
    networkId: protocolInfo?.earnAccount?.networkId,
    accountAddress: protocolInfo?.earnAccount?.accountAddress,
    provider: protocolInfo?.provider,
    symbol: token?.symbol,
  });

  const handlePress = useCallback(async () => {
    if (!protocolInfo) {
      return;
    }
    setLoading(true);

    void signMessage({
      accountId: protocolInfo.earnAccount?.accountId ?? '',
      networkId: protocolInfo.earnAccount?.networkId ?? '',
      provider: protocolInfo.provider,
      symbol: token?.symbol,
      request: { origin: 'https://lista.org/', scope: 'ethereum' },
    })
      .then((registered) => {
        if (registered) onSuccess?.();
      })
      .finally(() => setLoading(false));
  }, [protocolInfo, signMessage, token, onSuccess]);

  if (trigger) {
    return trigger({
      onPress: handlePress,
      loading,
      disabled: loading || actionIcon?.disabled,
    });
  }

  return (
    <Button
      testID="staking-handle-press-btn"
      size="small"
      variant="primary"
      loading={loading}
      disabled={loading || actionIcon?.disabled}
      onPress={handlePress}
    >
      {typeof actionIcon.text === 'string'
        ? actionIcon.text
        : actionIcon.text.text}
    </Button>
  );
}

const ListaCheckActionIcon = memo(BasicListaCheckActionIcon);

function BasicClaimWithKycActionIcon({
  actionIcon,
  protocolInfo,
  tokenInfo,
  trigger,
}: {
  actionIcon: IEarnClaimWithKycActionIcon;
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  trigger?: IActionTrigger;
}) {
  const [loading, setLoading] = useState(false);
  const runningRef = useRef(false);
  const scope = useCommittedEarnScopeGuard(
    JSON.stringify([
      protocolInfo?.earnAccount?.accountId,
      tokenInfo?.networkId,
      protocolInfo?.provider,
      protocolInfo?.vault,
      protocolInfo?.symbol,
      tokenInfo?.indexedAccountId,
    ]),
  );
  const handleClaimAction = useHandleClaimAction({
    protocolInfo,
    tokenInfo,
  });

  const handlePress = useCallback(async () => {
    if (runningRef.current) return;
    const isCurrent = scope.capture();
    if (!isCurrent()) return;
    if (!tokenInfo || !protocolInfo) {
      // If we don't have the necessary info, show dialog with current data
      showClaimWithKycDialog({
        actionData: actionIcon,
      });
      return;
    }

    runningRef.current = true;
    setLoading(true);
    try {
      // Get fresh data from API
      const response =
        await backgroundApiProxy.serviceStaking.getProtocolDetailsV2({
          accountId: protocolInfo.earnAccount?.accountId || '',
          networkId: tokenInfo?.networkId || '',
          indexedAccountId: tokenInfo?.indexedAccountId,
          symbol: protocolInfo.symbol || '',
          provider: protocolInfo.provider,
          vault: protocolInfo.vault,
        });
      if (!isCurrent()) return;

      // Find the updated action in portfolios
      // Search in portfolios.items[].buttons
      const buttons =
        response?.portfolios?.items
          ?.flatMap((item) => item.buttons || [])
          .filter((button) => 'type' in button) || [];

      const latestClaimWithKycAction = buttons.find(
        (button) => button.type === 'claimWithKyc',
      ) as IEarnClaimWithKycActionIcon | undefined;

      const latestClaimAction = !latestClaimWithKycAction
        ? (buttons.find((button) => button.type === 'claim') as
            | IEarnClaimActionIcon
            | undefined)
        : undefined;

      // Priority: claimWithKyc > claim > no response
      if (latestClaimWithKycAction) {
        // Use the latest claimWithKyc data
        showClaimWithKycDialog({
          actionData: latestClaimWithKycAction,
        });
      } else if (latestClaimAction) {
        // Use the extracted claim action hook for fallback behavior
        await handleClaimAction({
          actionIcon: latestClaimAction,
          setLoading,
        });
      } else {
        // No valid action found, use current data
        console.warn('No claimWithKyc or claim action found in updated data');
        showClaimWithKycDialog({
          actionData: actionIcon,
        });
      }
    } catch (error) {
      if (!isCurrent()) return;
      // If API call fails, show dialog with current data
      console.error('Failed to fetch latest claimWithKyc data:', error);
      showClaimWithKycDialog({
        actionData: actionIcon,
      });
    } finally {
      runningRef.current = false;
      setLoading(false);
    }
  }, [actionIcon, protocolInfo, tokenInfo, handleClaimAction, scope]);

  if (trigger) {
    return trigger({
      onPress: handlePress,
      loading,
      disabled: loading || actionIcon?.disabled,
    });
  }

  return (
    <Button
      testID="staking-btn"
      size="small"
      variant="primary"
      loading={loading}
      disabled={loading || actionIcon?.disabled}
      onPress={handlePress}
    >
      {typeof actionIcon.text === 'string'
        ? actionIcon.text
        : actionIcon.text.text}
    </Button>
  );
}

const ClaimWithKycActionIcon = memo(BasicClaimWithKycActionIcon);

function BasicEarnActionIcon({
  title,
  actionIcon,
  protocolInfo,
  tokenInfo,
  token,
  onHistory,
  trigger,
  onActionSuccess,
  onClaimSubmitted,
}: {
  title?: string;
  actionIcon?: IEarnActionIcon;
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
  token?: IEarnToken;
  onHistory?: (params?: { filterType?: string }) => void;
  trigger?: IActionTrigger;
  // Fires after a claim confirms, so a caller showing the balance the claim
  // changed can refetch it. Currently only the phone Portfolio tab passes it.
  onActionSuccess?: () => void;
  onClaimSubmitted?: (info: IEarnClaimSubmittedInfo) => void;
}) {
  const [cancelLoading, setCancelLoading] = useState(false);
  const openStakingRoute = useOpenStakingModalRoute();
  const { copyText } = useClipboard();
  const handleUniversalWithdraw = useUniversalWithdraw({
    accountId: protocolInfo?.earnAccount?.accountId || '',
    networkId: protocolInfo?.networkId || tokenInfo?.networkId || '',
  });
  const handleCancelWithdrawal = useCallback(
    // Keep the button's vault when opening the picker or canceling a single request.
    async () => {
      const provider = protocolInfo?.provider || tokenInfo?.provider || '';
      const symbol =
        protocolInfo?.symbol || tokenInfo?.token?.symbol || token?.symbol || '';

      if (
        actionIcon?.type !== EStakingActionType.CancelWithdrawal ||
        !protocolInfo?.earnAccount?.accountId ||
        !provider ||
        !symbol
      ) {
        return;
      }
      if (
        getEarnProtocol(provider).getCancelWithdrawalRoute() ===
        'withdraw-options'
      ) {
        openStakingRoute({
          screen: EModalStakingRoutes.WithdrawOptions,
          params: {
            accountId: protocolInfo.earnAccount.accountId,
            networkId: protocolInfo.networkId || tokenInfo?.networkId || '',
            protocolInfo,
            tokenInfo,
            symbol,
            provider,
            withdrawType: 'cancel',
            onSuccess: onActionSuccess,
          },
        });
        return;
      }
      setCancelLoading(true);
      try {
        await handleUniversalWithdraw({
          amount: '0',
          symbol,
          provider,
          protocolVault: earnUtils.shouldSendEarnProtocolVault({
            providerName: provider,
          })
            ? protocolInfo?.vault
            : undefined,
          withdrawAll: false,
          withdrawType: 'cancel',
          taskAccountAddress:
            protocolInfo.earnAccount.networkId ===
            (protocolInfo.networkId || tokenInfo?.networkId || '')
              ? protocolInfo.earnAccount.accountAddress
              : undefined,
          stakingInfo: {
            label: EEarnLabels.Withdraw,
            protocol: earnUtils.getEarnProviderName({ providerName: provider }),
            protocolLogoURI: protocolInfo?.providerDetail.logoURI,
            tags: protocolInfo?.stakeTag ? [protocolInfo.stakeTag] : [],
          },
          onSuccess: onActionSuccess,
        });
      } finally {
        setCancelLoading(false);
      }
    },
    [
      actionIcon,
      handleUniversalWithdraw,
      onActionSuccess,
      openStakingRoute,
      protocolInfo,
      token,
      tokenInfo,
    ],
  );

  if (!actionIcon) {
    return null;
  }
  let onPress: undefined | IIconButtonProps['onPress'];
  let icon: IKeyOfIcons | undefined;
  let disabled: boolean | undefined;
  switch (actionIcon?.type) {
    case 'link':
      icon = 'OpenOutline';
      onPress = () => openUrlExternal(actionIcon.data.link);
      break;
    case 'copy':
      icon = 'Copy3Outline';
      disabled = actionIcon.disabled;
      onPress = () => copyText(actionIcon.data.text);
      break;
    case 'portfolio':
      return (
        <PortfolioActionIcon
          actionIcon={actionIcon}
          protocolInfo={protocolInfo}
          tokenInfo={tokenInfo}
          trigger={trigger}
        />
      );
    case 'listaCheck':
      return (
        <ListaCheckActionIcon
          actionIcon={actionIcon}
          protocolInfo={protocolInfo}
          token={token}
          trigger={trigger}
          onSuccess={onActionSuccess}
        />
      );
    case EStakingActionType.CancelWithdrawal:
      if (trigger) {
        return trigger({
          onPress: () => {
            void handleCancelWithdrawal();
          },
          loading: cancelLoading,
          disabled: cancelLoading || actionIcon.disabled,
        });
      }
      return (
        <Button
          testID="staking-cancel-withdrawal-btn"
          size="small"
          variant="secondary"
          loading={cancelLoading}
          disabled={cancelLoading || actionIcon.disabled}
          onPress={() => {
            void handleCancelWithdrawal();
          }}
        >
          {actionIcon.text.text}
        </Button>
      );
    case 'claim':
    case 'claimOrder':
    case 'claimAirdrop':
      return (
        <ClaimActionIcon
          key={JSON.stringify([
            protocolInfo?.earnAccount?.accountId,
            tokenInfo?.networkId,
            protocolInfo?.provider,
            protocolInfo?.vault,
            token?.address,
            actionIcon.type,
          ])}
          protocolInfo={protocolInfo}
          tokenInfo={tokenInfo}
          token={token}
          actionIcon={actionIcon}
          trigger={trigger}
          onSuccess={onActionSuccess}
          onClaimSubmitted={onClaimSubmitted}
        />
      );
    case 'claimWithKyc': {
      const claimWithKycAction = actionIcon as IEarnClaimWithKycActionIcon;
      return (
        <ClaimWithKycActionIcon
          key={JSON.stringify([
            protocolInfo?.earnAccount?.accountId,
            tokenInfo?.networkId,
            protocolInfo?.provider,
            protocolInfo?.vault,
            protocolInfo?.symbol,
            tokenInfo?.indexedAccountId,
            actionIcon.type,
          ])}
          actionIcon={claimWithKycAction}
          protocolInfo={protocolInfo}
          tokenInfo={tokenInfo}
          trigger={trigger}
        />
      );
    }
    case 'popup':
      return actionIcon.data.icon ? (
        <Popover
          floatingPanelProps={{
            w: 360,
          }}
          title={title || ''}
          renderTrigger={
            <IconButton
              testID="staking-claim-with-kyc-action-icon-btn"
              icon={actionIcon.data.icon.icon}
              size="small"
              variant="tertiary"
            />
          }
          renderContent={
            <ActionPopupContent
              bulletList={actionIcon.data.bulletList}
              items={actionIcon.data.items}
              panel={actionIcon.data.panel}
              description={actionIcon.data.description}
            />
          }
          placement="bottom-start"
        />
      ) : null;
    case 'history':
      return (
        <XStack
          gap="$1"
          cursor="pointer"
          ai="center"
          onPress={() => onHistory?.({ filterType: 'rebate' })}
        >
          <Icon name="ClockTimeHistoryOutline" size="$4" color="$iconSubdued" />
          <EarnText
            text={actionIcon?.text}
            size="$bodyMd"
            color="$textSubdued"
          />
        </XStack>
      );
    default:
  }
  return icon ? (
    <IconButton
      testID="staking-icon-btn"
      size="small"
      icon={icon}
      onPress={onPress}
      disabled={disabled}
      color="$iconSubdued"
      variant="tertiary"
    />
  ) : null;
}

export const EarnActionIcon = memo(BasicEarnActionIcon);
