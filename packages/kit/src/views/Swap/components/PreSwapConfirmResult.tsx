import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  AnimatePresence,
  Button,
  Icon,
  Illustration,
  LottieView,
  SizableText,
  XStack,
  YStack,
  useDialogInstance,
  useMedia,
} from '@onekeyhq/components';
import type { ILottieViewHandle } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  opensSupportInPanel,
  showIntercom,
} from '@onekeyhq/kit/src/views/Intercom/client';
import { SUPPORT_URL } from '@onekeyhq/shared/src/config/appConfig';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type { ISwapStep, ISwapToken } from '@onekeyhq/shared/types/swap/types';
import { ESwapStepStatus } from '@onekeyhq/shared/types/swap/types';

import { truncateMiddle } from '../utils/utils';

interface IPreSwapConfirmResultProps {
  lastStep: ISwapStep;
  fromToken?: ISwapToken;
  supportUrl?: string;
  onConfirm?: () => void;
  pendingTitle?: string;
  showPendingHistoryHint?: boolean;
  allowRetry?: boolean;
  children?: ReactNode;
}

export function SwapTransactionResultStatus({
  status,
  size = 110,
  animated = true,
  paused = false,
}: {
  status: 'success' | 'failed' | 'pending';
  size?: number;
  animated?: boolean;
  // Holds the pending hourglass on its current frame (a paused dust sweep);
  // clearing it continues from there.
  paused?: boolean;
}) {
  const lottieRef = useRef<ILottieViewHandle>(null);
  const wasPausedRef = useRef(false);
  useEffect(() => {
    if (paused) {
      wasPausedRef.current = true;
      lottieRef.current?.pause();
    } else if (wasPausedRef.current) {
      wasPausedRef.current = false;
      lottieRef.current?.resume();
    }
  }, [paused, status]);
  if (status === 'failed') return <Illustration size={size} name="XMark" />;
  if (!animated)
    return (
      <Icon
        name={
          status === 'success' ? 'CheckRadioSolid' : 'ClockTimeHistoryOutline'
        }
        color={status === 'success' ? '$iconSuccess' : '$iconSubdued'}
        width={size}
        height={size}
      />
    );
  return (
    <LottieView
      ref={lottieRef}
      source={
        status === 'success'
          ? require('@onekeyhq/kit/assets/animations/lottie-swap-done.json')
          : require('@onekeyhq/kit/assets/animations/swap_order_pending.json')
      }
      width={size}
      height={size}
      autoPlay
      loop={status === 'pending'}
    />
  );
}

const PreSwapConfirmResult = ({
  lastStep,
  fromToken,
  supportUrl,
  onConfirm,
  pendingTitle,
  showPendingHistoryHint = true,
  allowRetry = true,
  children,
}: IPreSwapConfirmResultProps) => {
  const networkId = fromToken?.networkId;
  const txHash = lastStep.txHash;
  const [explorer, setExplorer] = useState<{
    networkId: string;
    txHash: string;
    url: string;
  }>();
  const explorerUrl =
    explorer && explorer.networkId === networkId && explorer.txHash === txHash
      ? explorer.url
      : undefined;
  const intl = useIntl();
  const { md } = useMedia();
  const dialogInstance = useDialogInstance();
  const buttonSize = md ? 'large' : 'medium';
  useEffect(() => {
    if (!networkId || !txHash) return;
    let current = true;
    void backgroundApiProxy.serviceExplorer
      .buildExplorerUrl({
        networkId,
        type: 'transaction',
        param: txHash,
      })
      .then(
        (url) => {
          if (current)
            setExplorer(url ? { networkId, txHash, url } : undefined);
        },
        (error: unknown) => {
          if (current) {
            defaultLogger.staking.page.workflowDiagnostic(
              { flow: 'funding', step: 'buildExplorerUrl' },
              error,
            );
            setExplorer(undefined);
          }
        },
      );
    return () => {
      current = false;
    };
  }, [txHash, networkId]);

  const handleViewOnExplorer = useCallback(() => {
    if (explorerUrl) {
      openUrlExternal(explorerUrl);
    }
  }, [explorerUrl]);

  // A result-unknown sponsored send (OK-64746): the tx may already be on
  // chain, so this is neither a failure to retry nor a confirmed submit.
  const submitResultUnknown = Boolean(lastStep.submitResultUnknown);
  const hasFailed =
    lastStep.status === ESwapStepStatus.FAILED && !submitResultUnknown;

  const statusText = useMemo(() => {
    if (lastStep.status === ESwapStepStatus.SUCCESS) {
      return intl.formatMessage({
        id: ETranslations.swap_review_transaction_succeeded,
      });
    }
    if (submitResultUnknown) {
      return intl.formatMessage({
        id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
      });
    }
    if (lastStep.status === ESwapStepStatus.FAILED) {
      return intl.formatMessage({
        id: ETranslations.swap_review_transaction_failed,
      });
    }
    return (
      pendingTitle ??
      intl.formatMessage({
        id: ETranslations.feedback_transaction_submitted,
      })
    );
  }, [lastStep.status, submitResultUnknown, pendingTitle, intl]);
  return (
    <YStack alignItems="center" justifyContent="flex-end" h={300} flex={1}>
      <YStack justifyContent="center" alignItems="center" gap="$4" flex={1}>
        <AnimatePresence>
          {lastStep.status === ESwapStepStatus.SUCCESS ? (
            <SwapTransactionResultStatus
              key={lastStep.status}
              status="success"
            />
          ) : null}
        </AnimatePresence>
        {lastStep.status !== ESwapStepStatus.SUCCESS ? (
          <>
            {hasFailed ? (
              <YStack key={lastStep.status}>
                <SwapTransactionResultStatus status="failed" />
              </YStack>
            ) : (
              <YStack key={lastStep.status}>
                <SwapTransactionResultStatus status="pending" />
              </YStack>
            )}
          </>
        ) : null}
        <YStack gap="$2" alignItems="center" justifyContent="center">
          <SizableText size="$headingLg" color="$text" textAlign="center">
            {statusText}
          </SizableText>
          {hasFailed ? (
            <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
              {lastStep.errorMessage ?? ''}
            </SizableText>
          ) : null}
          {children}
          {lastStep.txHash ? (
            <XStack
              testID="transaction-result-explorer"
              role="link"
              disabled={!explorerUrl}
              onPress={handleViewOnExplorer}
              cursor={explorerUrl ? 'pointer' : 'default'}
              alignItems="center"
              justifyContent="center"
              opacity={explorerUrl ? 1 : 0.5}
            >
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                hoverStyle={{
                  color: '$text',
                }}
              >
                {intl.formatMessage({
                  id: ETranslations.swap_history_detail_view_in_browser,
                })}
                {` (${truncateMiddle(lastStep.txHash, 6, 4)})`}
              </SizableText>
            </XStack>
          ) : null}
        </YStack>
      </YStack>

      <XStack alignItems="center" justifyContent="center" gap="$2" w="100%">
        {supportUrl && lastStep.status === ESwapStepStatus.FAILED ? (
          <Button
            testID="swap-btn"
            flexGrow={1}
            flexBasis={0}
            variant="secondary"
            size={buttonSize}
            onPress={async () => {
              if (supportUrl?.includes(SUPPORT_URL)) {
                // The review dialog is a full-window overlay on native and
                // would cover the support page pushed underneath it.
                if (!opensSupportInPanel()) await dialogInstance.close();
                await showIntercom();
              } else {
                openUrlExternal(supportUrl ?? '');
              }
            }}
          >
            {intl.formatMessage({ id: ETranslations.swap_review_tx_failed_2 })}
          </Button>
        ) : null}
        <Button
          testID="swap-btn"
          flexGrow={1}
          flexBasis={0}
          variant="primary"
          onPress={onConfirm}
          size={buttonSize}
        >
          {intl.formatMessage({
            id:
              hasFailed && allowRetry
                ? ETranslations.global_retry
                : ETranslations.global_done,
          })}
        </Button>
      </XStack>
      {lastStep.status === ESwapStepStatus.FAILED ? (
        <XStack alignItems="center" justifyContent="flex-start" mt="$3">
          <SizableText size="$bodySm" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.global_still_have_issues,
            })}{' '}
          </SizableText>
          <SizableText
            size="$bodySm"
            hoverStyle={{
              color: '$text',
            }}
            textDecorationLine="underline"
            textDecorationColor="$textSubdued"
            textDecorationStyle="dotted"
            color="$textSubdued"
            cursor="pointer"
            onPress={() => {
              openUrlExternal(SUPPORT_URL);
            }}
          >
            {intl.formatMessage({
              id: ETranslations.settings_submit_request,
            })}
          </SizableText>
        </XStack>
      ) : null}
      {lastStep.status === ESwapStepStatus.PENDING && showPendingHistoryHint ? (
        <XStack alignItems="center" justifyContent="center" mt="$3">
          <SizableText size="$bodySm" textAlign="center" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.swap_review_tx_pending,
            })}
          </SizableText>
        </XStack>
      ) : null}

      {lastStep.status === ESwapStepStatus.SUCCESS ? (
        <XStack alignItems="center" justifyContent="center" mt="$3">
          <SizableText size="$bodySm" textAlign="center" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.swap_review_tx_success,
            })}
          </SizableText>
        </XStack>
      ) : null}
    </YStack>
  );
};

export default PreSwapConfirmResult;
