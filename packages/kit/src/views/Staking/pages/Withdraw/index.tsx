import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Page, YStack, usePreventRemove } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import {
  EarnFormPageTouchContext,
  useEarnFormPageTouch,
} from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { EarnProviderMirror } from '@onekeyhq/kit/src/views/Earn/EarnProviderMirror';
import {
  getEarnAnalyticsLayout,
  useIsEarnDesktopDesign,
} from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { isEarnDoneWindowFrame } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouterModalSize';
import { EarnWithdrawDone } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnWithdrawDone';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IModalStakingParamList } from '@onekeyhq/shared/src/routes';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { getEarnProviderDisplayName } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import {
  EEarnLabels,
  type IEarnWithdrawType,
} from '@onekeyhq/shared/types/staking';

import { DiscoveryBrowserProviderMirror } from '../../../Discovery/components/DiscoveryBrowserProviderMirror';
import { EarnWithdrawForm } from '../../components/EarnProtocolForms/Withdraw';
import { useIsEarnPhoneWithdraw } from '../../components/UniversalWithdraw/phone/useIsEarnPhoneWithdraw';
import { useEarnWithdrawAssets } from '../../hooks/useEarnWithdrawAssets';
import { useUniversalWithdraw } from '../../hooks/useUniversalHooks';
import { resolveStakeTokenAddress } from '../../utils/utils';

import { resolveWithdrawShareToken } from './withdrawShareTokenUtils';

import type { IManagePageV2ReceiveInputConfig } from '../../components/ManagePageV2ReceiveInput';
import type { IUniversalWithdrawWorkflowHandoff } from '../../earnWithdrawTask/types';
import type { IUniversalWithdrawResult } from '../../hooks/useUniversalHooks';

const renderNoHeaderLeft = () => null;
// The done view fills the window and stands centred in it (D206)
const DONE_FRAME_SCROLL_PROPS = {
  contentContainerStyle: { flexGrow: 1 },
} as const;

const WithdrawPage = () => {
  const intl = useIntl();
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.Withdraw
  >();
  const {
    accountId,
    networkId,
    protocolInfo,
    tokenInfo,
    identity,
    amount: initialAmount,
    onSuccess,
    fromPage,
    allowPartialWithdraw,
    withdrawType,
    symbol,
    provider,
  } = route.params;

  const providerName = protocolInfo?.provider || provider || '';
  const isCancelWithdrawal = withdrawType === 'cancel';
  const protocol = getEarnProtocol(providerName);
  const vaultShares = protocol.getWithdrawShareSource() === 'vault';
  const amountUnit =
    protocol.getWithdrawAmountUnit() === 'shares' && !isCancelWithdrawal
      ? 'shares'
      : undefined;
  const shareInput = useMemo(
    () =>
      resolveWithdrawShareToken({
        accountId,
        networkId,
        provider: providerName,
        protocolInfo,
        tokenInfo,
        initialAmount,
        withdrawType,
      }),
    [
      accountId,
      networkId,
      providerName,
      protocolInfo,
      tokenInfo,
      initialAmount,
      withdrawType,
    ],
  );
  const effectiveTokenInfo = shareInput.tokenInfo;
  const token = effectiveTokenInfo?.token;
  const tokenSymbol = token?.symbol || protocolInfo?.symbol || symbol || '';
  const requestSymbol =
    amountUnit === 'shares'
      ? protocolInfo?.symbol || symbol || ''
      : tokenSymbol;
  const active = protocolInfo?.activeBalance;
  const overflow = protocolInfo?.overflowBalance;
  const price = effectiveTokenInfo?.price
    ? String(effectiveTokenInfo.price)
    : '0';
  const vault = protocolInfo?.vault || '';
  const actionTag = protocolInfo?.stakeTag || '';
  const appNavigation = useAppNavigation();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const isPhoneWithdraw = useIsEarnPhoneWithdraw();
  // An order's withdrawal (Everstake, Stakefish) ends on the withdraw done
  // view on wide desktop and once the phone withdraw sheet ships (STAKE-04).
  // Babylon's early withdrawal, cancellations, and legacy phone/narrow flows
  // keep closing at once
  const showsDone =
    (isEarnDesktopDesign || isPhoneWithdraw) &&
    fromPage === EModalStakingRoutes.WithdrawOptions &&
    !isCancelWithdrawal &&
    getEarnProtocol(providerName).getWithdrawOrderPresentation() !==
      'early-withdrawal';
  const [done, setDone] = useState<{ amount: string; claimableAt?: number }>();
  const isDoneFrame = isEarnDoneWindowFrame({
    isDone: Boolean(done),
    isEarnDesktopDesign,
  });
  const isLeavingRef = useRef(false);
  // Done goes back past the order list, the way the withdrawal closed
  // before, and the caller refreshes
  const handleDone = useCallback(() => {
    if (isLeavingRef.current) return;
    isLeavingRef.current = true;
    appNavigation.pop();
    onSuccess?.();
  }, [appNavigation, onSuccess]);
  // A back gesture, hardware back or the window's close runs Done: the order
  // list under this page still lists the order just withdrawn
  usePreventRemove(Boolean(done), ({ data }) => {
    const { type } = data.action;
    // Done's own pop re-enters here, and anything that is not a plain back
    // passes
    if (isLeavingRef.current || (type !== 'GO_BACK' && type !== 'POP')) {
      appNavigation.dispatch(data.action);
      return;
    }
    handleDone();
  });
  const { assets, selectedAsset, selectAsset, status, retry } =
    useEarnWithdrawAssets({
      enabled: !vaultShares && amountUnit === 'shares' && shareInput.ready,
      accountId,
      networkId,
      provider: providerName,
      symbol: requestSymbol,
      vault: vault || undefined,
    });
  const outputTokenAddress = resolveStakeTokenAddress(selectedAsset?.info);
  const withdrawAssetsReady =
    amountUnit !== 'shares' ||
    Boolean(
      shareInput.ready && requestSymbol && (vaultShares || selectedAsset?.info),
    );

  const handleOpenReceiveTokenSelector = useCallback(() => {
    if (!accountId || !requestSymbol || !withdrawAssetsReady) return;
    appNavigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.EarnTokenSelect,
      params: {
        accountId,
        networkId,
        provider: providerName,
        symbol: requestSymbol,
        vault: vault || undefined,
        action: 'unstake',
        currentTokenAddress: selectedAsset?.info.isNative
          ? 'native'
          : selectedAsset?.info.address,
        onSelect: selectAsset,
      },
    });
  }, [
    accountId,
    appNavigation,
    networkId,
    providerName,
    requestSymbol,
    selectAsset,
    selectedAsset?.info,
    vault,
    withdrawAssetsReady,
  ]);
  const receiveInputConfig = useMemo<
    IManagePageV2ReceiveInputConfig | undefined
  >(() => {
    if (amountUnit !== 'shares' || !selectedAsset) return undefined;
    return {
      enabled: true,
      tokenSymbol: selectedAsset.info.symbol,
      tokenImageUri: selectedAsset.info.logoURI,
      tokenAddress: outputTokenAddress,
      balance: selectedAsset.balanceParsed,
      price: selectedAsset.price,
      tokenSelectorTriggerProps: {
        disabled: assets.length <= 1,
        onPress: assets.length > 1 ? handleOpenReceiveTokenSelector : undefined,
      },
    };
  }, [
    amountUnit,
    assets.length,
    handleOpenReceiveTokenSelector,
    outputTokenAddress,
    selectedAsset,
  ]);
  const handleWithdraw = useUniversalWithdraw({ accountId, networkId });
  const withdrawAbortRef = useRef<AbortController | null>(null);
  const withdrawApproveToken = useMemo(() => {
    const withdrawApprove = protocolInfo?.withdrawApprove;
    if (
      isCancelWithdrawal ||
      vaultShares ||
      !withdrawApprove?.tokenAddress ||
      !token ||
      (amountUnit === 'shares' && !shareInput.ready)
    ) {
      return undefined;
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
    isCancelWithdrawal,
    vaultShares,
    protocolInfo?.protocolInputDecimals,
    protocolInfo?.withdrawApprove,
    shareInput.ready,
    token,
  ]);
  const withdrawApproveSpender = protocolInfo?.withdrawApprove?.approveTarget;
  const { result: withdrawAllowance } = usePromiseResult(
    async () => {
      if (!withdrawApproveToken?.address || !withdrawApproveSpender) {
        return undefined;
      }
      return backgroundApiProxy.serviceStaking.fetchTokenAllowance({
        accountId,
        networkId,
        spenderAddress: withdrawApproveSpender,
        tokenAddress: withdrawApproveToken.address,
      });
    },
    [
      accountId,
      networkId,
      withdrawApproveSpender,
      withdrawApproveToken?.address,
    ],
    { watchLoading: true, undefinedResultIfReRun: true },
  );

  useEffect(
    () => () => {
      withdrawAbortRef.current?.abort();
    },
    [],
  );

  const onConfirm = useCallback(
    async ({
      amount,
      withdrawAll,
      signature,
      message,
      isTaskIntentCurrent,
      effectiveApy,
      useEthenaCooldown,
      resumeEthenaCooldownUnstake,
      onStepChange,
      onEthenaCooldownUnstakeReady,
      onEthenaCooldownUnstakeCompleted,
      withdrawType: confirmWithdrawType,
      isActionCurrent,
      isSendCurrent,
      isResultCurrent,
      taskAccountAddress,
      workflowHandoff,
    }: {
      amount: string;
      withdrawAll: boolean;
      // Stakefish: signature and message for withdraw all
      signature?: string;
      message?: string;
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
    }) => {
      if (!withdrawAssetsReady) return false;
      withdrawAbortRef.current?.abort();
      const abortController = new AbortController();
      withdrawAbortRef.current = abortController;
      const notifySuccess = (result?: IUniversalWithdrawResult) => {
        defaultLogger.staking.page.unstaking({
          token,
          stakingProtocol: providerName,
          layout: getEarnAnalyticsLayout(isEarnDesktopDesign),
        });
        if (showsDone && new BigNumber(amount).gt(0)) {
          setDone({ amount, claimableAt: result?.claimableAt });
          return;
        }
        appNavigation.pop();
        onSuccess?.();
      };

      return handleWithdraw({
        amount,
        identity,
        protocolVault: earnUtils.shouldSendEarnProtocolVault({
          providerName,
        })
          ? vault
          : undefined,
        symbol: requestSymbol,
        provider: providerName,
        inputTokenAddress:
          !isCancelWithdrawal && amountUnit === 'shares'
            ? token?.address
            : undefined,
        outputTokenAddress:
          !isCancelWithdrawal && amountUnit === 'shares'
            ? outputTokenAddress
            : undefined,
        stakingInfo: {
          label: EEarnLabels.Withdraw,
          protocol: earnUtils.getEarnProviderName({
            providerName,
          }),
          protocolLogoURI: protocolInfo?.providerDetail.logoURI,
          tags: [actionTag],
        },
        withdrawAll,
        effectiveApy,
        // Signature and message for withdraw all
        withdrawSignature: signature,
        withdrawMessage: message,
        isTaskIntentCurrent,
        useEthenaCooldown,
        resumeEthenaCooldownUnstake,
        withdrawType: confirmWithdrawType,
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
        onSuccess: (_txs, result) => notifySuccess(result),
      });
    },
    [
      handleWithdraw,
      protocolInfo?.earnAccount,
      accountId,
      networkId,
      identity,
      providerName,
      vault,
      requestSymbol,
      amountUnit,
      isCancelWithdrawal,
      outputTokenAddress,
      withdrawAssetsReady,
      protocolInfo?.providerDetail.logoURI,
      actionTag,
      appNavigation,
      token,
      onSuccess,
      isEarnDesktopDesign,
      showsDone,
    ],
  );

  const balance = useMemo(() => {
    if (amountUnit === 'shares') {
      return shareInput.ready ? (shareInput.balance ?? '0') : '0';
    }
    if (fromPage === EModalStakingRoutes.WithdrawOptions) {
      return BigNumber(initialAmount ?? 0).toFixed();
    }
    return earnUtils.isVaultBasedProvider({ providerName })
      ? BigNumber(protocolInfo?.maxUnstakeAmount ?? active ?? 0).toFixed()
      : BigNumber(active ?? 0)
          .plus(overflow ?? 0)
          .toFixed();
  }, [
    fromPage,
    providerName,
    protocolInfo?.maxUnstakeAmount,
    active,
    overflow,
    initialAmount,
    amountUnit,
    shareInput.ready,
    shareInput.balance,
  ]);

  const initialWithdrawAmount = useMemo(() => {
    if (withdrawType === 'cancel') {
      return '0';
    }
    if (allowPartialWithdraw) {
      return undefined;
    }
    return shareInput.initialAmount;
  }, [allowPartialWithdraw, shareInput.initialAmount, withdrawType]);

  const { pageTouchTarget, pageTouchProps } = useEarnFormPageTouch();
  const formScrollProps = useMemo(
    () => ({
      // The page's own default, kept beside the touch handlers
      showsVerticalScrollIndicator: false,
      ...pageTouchProps,
    }),
    [pageTouchProps],
  );

  if (done) {
    return (
      <Page
        scrollEnabled
        scrollProps={isDoneFrame ? DONE_FRAME_SCROLL_PROPS : undefined}
      >
        <Page.Header
          // D206: in the window (768 px and wider) the done view has no title
          // bar; on native and in narrower windows it keeps it, with no back
          headerShown={isDoneFrame ? false : undefined}
          title={intl.formatMessage(
            { id: ETranslations.earn_withdraw_token },
            { token: tokenSymbol },
          )}
          headerLeft={renderNoHeaderLeft}
          headerBackVisible={false}
        />
        <Page.Body>
          <YStack
            flex={isDoneFrame ? 1 : undefined}
            jc={isDoneFrame ? 'center' : undefined}
          >
            <EarnWithdrawDone
              symbol={tokenSymbol}
              amount={done.amount}
              fromName={getEarnProviderDisplayName(providerName)}
              fromLogoURI={protocolInfo?.providerDetail?.logoURI || undefined}
              // The order waits out its unbonding, then is claimed
              isQueued
              claimableAt={done.claimableAt}
              networkId={networkId}
              logoURI={token?.logoURI}
              onDone={handleDone}
            />
          </YStack>
        </Page.Body>
      </Page>
    );
  }

  return (
    <Page scrollEnabled scrollProps={formScrollProps}>
      <Page.Header
        title={intl.formatMessage(
          { id: ETranslations.earn_withdraw_token },
          { token: tokenSymbol },
        )}
      />
      <Page.Body>
        <EarnFormPageTouchContext.Provider value={pageTouchTarget}>
          <EarnWithdrawForm
            isInModalContext
            accountAddress={protocolInfo?.earnAccount?.accountAddress || ''}
            price={price}
            decimals={
              amountUnit === 'shares'
                ? token?.decimals
                : (protocolInfo?.protocolInputDecimals ?? token?.decimals)
            }
            balance={balance}
            accountId={accountId}
            networkId={networkId}
            initialAmount={initialWithdrawAmount}
            preserveSubmittedAmount={
              initialWithdrawAmount !== undefined && !isCancelWithdrawal
            }
            initialWithdrawType={withdrawType}
            tokenSymbol={tokenSymbol}
            requestSymbol={requestSymbol}
            amountUnit={amountUnit}
            isDisabled={!withdrawAssetsReady}
            withdrawAssetsReady={withdrawAssetsReady}
            withdrawAssetsStatus={status}
            onRetryWithdrawAssets={() => void retry()}
            transactionInputTokenAddress={
              !isCancelWithdrawal && amountUnit === 'shares'
                ? token?.address
                : undefined
            }
            transactionOutputTokenAddress={
              !isCancelWithdrawal && amountUnit === 'shares'
                ? outputTokenAddress
                : undefined
            }
            receiveInputConfig={receiveInputConfig}
            tokenImageUri={token?.logoURI}
            providerName={providerName}
            protocolInfo={protocolInfo}
            tokenInfo={effectiveTokenInfo}
            identity={identity}
            onConfirm={onConfirm}
            minAmount={
              Number(protocolInfo?.minUnstakeAmount) > 0
                ? String(protocolInfo?.minUnstakeAmount)
                : undefined
            }
            protocolVault={vault}
            approveTarget={
              withdrawApproveSpender && withdrawApproveToken
                ? {
                    accountId,
                    networkId,
                    spenderAddress: withdrawApproveSpender,
                    token: withdrawApproveToken,
                  }
                : undefined
            }
            currentAllowance={withdrawAllowance?.allowanceParsed}
            receiptTokenRate={
              protocolInfo?.withdrawApprove?.receiptTokenRate ??
              protocolInfo?.receiptTokenRate ??
              protocolInfo?.morphoTokenRate
            }
          />
        </EarnFormPageTouchContext.Provider>
      </Page.Body>
    </Page>
  );
};

export default function WithdrawPageWithProvider() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnProviderMirror storeName={EJotaiContextStoreNames.earn}>
        <DiscoveryBrowserProviderMirror>
          <WithdrawPage />
        </DiscoveryBrowserProviderMirror>
      </EarnProviderMirror>
    </AccountSelectorProviderMirror>
  );
}
