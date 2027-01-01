import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { migrationFundingKey } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationPlan,
  type IKeylessMigrationProgress,
} from '@onekeyhq/shared/types/keylessMigration';

import { getKeylessMigrationCopy } from '../keylessSunsetCopy';
import { getTransferCopy } from '../transfer/transferCopy';
import { TransferFundingPage } from '../transfer/TransferFundingPage';
import { TransferQuoteAlert } from '../transfer/TransferQuoteAlert';
import {
  MIGRATION_QUOTE_TTL_MS,
  reviewTokenSelection,
} from '../transfer/TransferReview';
import { EmbeddedTransferSlot, TransferTable } from '../transfer/TransferTable';
import { TransferTotals } from '../transfer/TransferTotals';
import {
  estimatingRows,
  type useFeeSelection,
} from '../transfer/useFeeSelection';
import { useTransferView } from '../transfer/useTransferView';

export type IKeylessMigrationPreTransferStage =
  | 'login_gate'
  | 'estimating'
  | 'estimate_failed'
  | 'ready';

export type IQuoteNotice = {
  downgradedCount: number;
  improvedCount: number;
};

export function useTransferReviewState() {
  const [review, setReview] = useState<'request' | 'refreshed' | 'funding'>();
  return { review, setReview };
}

type IProps = {
  embedded?: boolean;
  nativeOnly?: boolean;
  reviewState: ReturnType<typeof useTransferReviewState>;
  loading?: boolean;
  plan?: IKeylessMigrationPlan;
  stage: IKeylessMigrationPreTransferStage;
  fees: ReturnType<typeof useFeeSelection>;
  feeProgress?: IKeylessMigrationProgress;
  estimatePaused?: boolean;
  onToggleEstimate?: () => void;
  refreshingSubsidy?: boolean;
  preparing?: boolean;
  waitingTokens?: number;
  retryItemIds?: string[];
  estimateErrorMessage?: string;
  quoteStale?: boolean;
  refreshingQuotes?: boolean;
  quoteNotice?: IQuoteNotice;
  onRefreshQuotes?: (ids: string[]) => void;
  onDismissQuoteNotice?: () => void;
  onLoginForSubsidy: () => void;
  onSkipLoginForSubsidy: () => void;
  onRetryEstimate: () => void;
  onConfirmStart: () => void;
  onRequestConfirm?: (openReview: () => void) => void;
  onRetryFailedFees: (ids: string[]) => void;
  onRefreshFunding: (ids: string[], origin: 'review' | 'list') => void;
};
function FeeMessage({
  stage,
  loading,
  plan,
  estimateErrorMessage,
}: Pick<IProps, 'stage' | 'loading' | 'plan' | 'estimateErrorMessage'>) {
  const intl = useIntl();
  const copy = getKeylessMigrationCopy(intl.locale);
  if (loading) {
    return (
      <YStack flex={1} alignItems="center" justifyContent="center">
        <Spinner size="large" />
      </YStack>
    );
  }

  if (!plan) {
    return (
      <YStack
        flex={1}
        alignItems="center"
        justifyContent="center"
        px="$6"
        gap="$3"
      >
        <SizableText size="$bodyLg">{copy.preview.planExpired}</SizableText>
      </YStack>
    );
  }

  if (stage === 'login_gate') {
    return (
      <ScrollView flex={1} contentContainerStyle={{ padding: 20 }}>
        <YStack
          p="$4"
          borderRadius="$3"
          bg="$bgInfoSubdued"
          borderWidth={1}
          borderColor="$borderInfo"
          gap="$3"
          testID="keyless-pre-transfer-login-gate"
        >
          <YStack gap="$1.5">
            <SizableText size="$headingSm">
              {copy.preTransfer.loginGateTitle}
            </SizableText>
            <SizableText size="$bodyMd" color="$textSubdued">
              {copy.preTransfer.loginGateDesc}
            </SizableText>
          </YStack>
        </YStack>
      </ScrollView>
    );
  }

  if (stage === 'estimate_failed') {
    return (
      <YStack
        flex={1}
        alignItems="center"
        justifyContent="center"
        px="$6"
        gap="$3"
        testID="keyless-pre-transfer-estimate-failed"
      >
        <Icon name="ErrorOutline" size="$8" color="$iconCritical" />
        <SizableText size="$bodyLgMedium" textAlign="center">
          {copy.preTransfer.estimateFailedTitle}
        </SizableText>
        {estimateErrorMessage ? (
          <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
            {estimateErrorMessage}
          </SizableText>
        ) : null}
      </YStack>
    );
  }

  return null;
}
function FeeActions({
  stage,
  refreshingSubsidy,
  onLoginForSubsidy,
  onSkipLoginForSubsidy,
  onRetryEstimate,
}: Pick<
  IProps,
  | 'stage'
  | 'refreshingSubsidy'
  | 'onLoginForSubsidy'
  | 'onSkipLoginForSubsidy'
  | 'onRetryEstimate'
>) {
  const intl = useIntl();
  const { preTransfer } = getKeylessMigrationCopy(intl.locale);
  if (stage === 'login_gate') {
    return (
      <Page.FooterActions
        stacked
        onConfirm={onLoginForSubsidy}
        onConfirmText={intl.formatMessage({
          id: ETranslations.sign_in_to_onekey_id__title,
        })}
        confirmButtonProps={{
          loading: refreshingSubsidy,
          disabled: refreshingSubsidy,
          testID: 'keyless-pre-transfer-gate-login-btn',
        }}
        onCancel={(_close) => onSkipLoginForSubsidy()}
        onCancelText={preTransfer.loginGateSkip}
        cancelButtonProps={{
          disabled: refreshingSubsidy,
          testID: 'keyless-pre-transfer-gate-skip-btn',
        }}
      />
    );
  }

  if (stage === 'estimate_failed') {
    return (
      <Page.FooterActions
        onConfirm={onRetryEstimate}
        onConfirmText={preTransfer.retryEstimate}
        confirmButtonProps={{
          testID: 'keyless-pre-transfer-retry-estimate-btn',
        }}
      />
    );
  }

  return null;
}
export function KeylessMigrationPreTransferContent(props: IProps) {
  const {
    embedded,
    loading,
    plan,
    nativeOnly,
    stage,
    fees,
    feeProgress,
    estimatePaused,
    onToggleEstimate,
    refreshingSubsidy,
    preparing,
    waitingTokens,
    retryItemIds,
    quoteStale,
    refreshingQuotes,
    quoteNotice,
    onRefreshQuotes,
    onDismissQuoteNotice,
    onLoginForSubsidy: handleLoginForSubsidy,
    onConfirmStart: handleConfirmStart,
    onRequestConfirm,
    onRetryFailedFees,
    onRefreshFunding,
    reviewState: { review, setReview },
  } = props;
  const Body = embedded ? EmbeddedTransferSlot : Page.Body;
  const Footer = embedded ? EmbeddedTransferSlot : Page.Footer;
  const view = useTransferView(plan?.planId);
  const intl = useIntl();
  const labels = getTransferCopy(intl.locale);
  const copy = getKeylessMigrationCopy(intl.locale);
  const [locate, setLocate] = useState<{ id: string }>();
  const estimating = stage === 'estimating';
  const ready = stage === 'ready' && plan?.isFeeEstimated !== false;
  const clickableFee =
    ready && !preparing && !refreshingSubsidy && !retryItemIds;
  const disabled = !clickableFee || !fees.chosen.length;
  // A refresh can change both the eligible set and the fee caps. Open the
  // review from the committed plan, never from the previous dialog's closure.
  const decimals = useMemo(() => {
    const result = new Map<string, number>();
    for (const row of plan?.items ?? []) {
      if (row.isNative) result.set(migrationFundingKey(row), row.decimals);
    }
    return result;
  }, [plan?.items]);
  useEffect(() => {
    if (!review || review === 'funding' || !clickableFee || refreshingQuotes)
      return;
    setReview(undefined);
    if (!plan || !fees.chosen.length) return;
    if (nativeOnly) {
      reviewTokenSelection(
        fees.rows,
        fees.selected,
        labels,
        handleConfirmStart,
      );
      return;
    }
    reviewTokenSelection(fees.rows, fees.selected, labels, handleConfirmStart, {
      holdings: plan.nonDirectHoldings,
      copy,
      funding: {
        planId: plan.planId,
        shortfalls: fees.shortfalls,
        decimals,
        refreshed: review === 'refreshed',
        onManage: () => setReview('funding'),
        onRefresh: (ids) => onRefreshFunding(ids, 'review'),
      },
    });
  }, [
    review,
    setReview,
    nativeOnly,
    refreshingQuotes,
    decimals,
    clickableFee,
    plan,
    fees,
    labels,
    copy,
    handleConfirmStart,
    onRefreshFunding,
  ]);
  if (review === 'funding' && ready && plan && !loading) {
    return (
      <TransferFundingPage
        embedded={embedded}
        planId={plan.planId}
        shortfalls={fees.shortfalls}
        decimals={decimals}
        copy={labels}
        busy={!clickableFee || !!refreshingQuotes}
        onBack={() => setReview('refreshed')}
        onRefresh={(ids) => onRefreshFunding(ids, 'list')}
      />
    );
  }
  const failed = fees.rows.filter(
    (item) => item.status === EKeylessMigrationItemStatus.FeeEstimateFailed,
  );
  const canRetry = clickableFee && !!failed.length && !fees.selected.size;

  const left = fees.chosen.some((r) => !r.isNative)
    ? labels.submitTokens
    : labels.continueNative;
  const action = fees.selected.size && !nativeOnly ? left : labels.submit;
  const nextText = waitingTokens ? labels.waitingTokens(waitingTokens) : action;
  const rows =
    plan && estimating ? estimatingRows(plan, feeProgress) : fees.rows;
  const retryIds = retryItemIds && new Set(retryItemIds);
  const rechecking =
    retryIds && plan
      ? new Map(
          estimatingRows(plan, feeProgress)
            .filter((item) => retryIds.has(item.id))
            .map((item) => [
              item.id,
              !feeProgress && retryIds.size === 1
                ? { ...item, status: EKeylessMigrationItemStatus.Building }
                : item,
            ]),
        )
      : undefined;

  if (loading || !plan || (!ready && !estimating)) {
    return (
      <>
        <Body>
          <FeeMessage {...props} />
        </Body>
        {!loading && plan ? (
          <Footer>
            <FeeActions {...props} />
          </Footer>
        ) : null}
      </>
    );
  }
  const refreshTargets = fees.chosen.length
    ? fees.chosen
    : fees.rows.filter((row) => !!row.targetAddress);
  const stale = !!(quoteStale && onRefreshQuotes && refreshTargets.length);
  let notice: string | undefined;
  if (quoteNotice?.downgradedCount)
    notice = labels.quotesDowngradedNotice(quoteNotice.downgradedCount);
  else if (quoteNotice?.improvedCount)
    notice = labels.quotesImprovedNotice(quoteNotice.improvedCount);
  const feeAlert =
    stale || notice || refreshingQuotes ? (
      <TransferQuoteAlert
        testID="keyless-pre-transfer-refresh-quotes-btn"
        copy={labels}
        refreshing={refreshingQuotes}
        disabled={!clickableFee}
        notice={notice}
        downgraded={!!quoteNotice?.downgradedCount}
        onDismissNotice={onDismissQuoteNotice}
        refresh={
          stale
            ? {
                count: refreshTargets.length,
                selected: !!fees.chosen.length,
                ttlMs: MIGRATION_QUOTE_TTL_MS,
                onConfirm: () =>
                  onRefreshQuotes?.(refreshTargets.map((row) => row.id)),
              }
            : undefined
        }
      />
    ) : undefined;
  return (
    <>
      <Body>
        <TransferTable
          view={view}
          locate={estimating || rechecking ? locate : undefined}
          rechecking={rechecking}
          key={stage}
          stage={estimating ? 'estimating' : 'ready'}
          items={rows}
          history={plan.previousItems}
          selected={estimating ? undefined : fees.selected}
          change={ready ? fees.change : undefined}
          selectionLocked={!clickableFee}
          onRecheck={
            clickableFee
              ? (row) => {
                  fees.change([row], true);
                  onRetryFailedFees([row.id]);
                }
              : undefined
          }
          footer={
            clickableFee && plan.requiresOneKeyIdLoginForSubsidy ? (
              <YStack
                px="$2"
                py="$2"
                gap="$1"
                testID="keyless-migration-login-subsidy-card"
              >
                <SizableText size="$bodySm" color="$textSubdued">
                  {copy.preview.subsidyDesc}
                </SizableText>
                <Button
                  size="small"
                  variant="secondary"
                  alignSelf="flex-start"
                  testID="keyless-migration-login-subsidy-btn"
                  loading={refreshingSubsidy}
                  onPress={handleLoginForSubsidy}
                >
                  {intl.formatMessage({
                    id: ETranslations.sign_in_to_onekey_id__title,
                  })}
                </Button>
              </YStack>
            ) : null
          }
        />
      </Body>
      <Footer>
        {estimating || rechecking ? (
          <Page.FooterActions
            gap="$2"
            onConfirm={onToggleEstimate}
            onConfirmText={estimatePaused ? labels.resume : labels.pause}
            confirmButtonProps={{
              testID: estimatePaused
                ? 'migration-estimate-resume'
                : 'migration-estimate-pause',
              disabled: !onToggleEstimate,
            }}
          >
            <YStack
              testID="keyless-pre-transfer-estimating"
              minHeight={38}
              flex={1}
              minWidth={0}
              gap={0}
              justifyContent="center"
              $gtMd={{ maxHeight: 38 }}
            >
              <XStack gap="$1" alignItems="center">
                {estimatePaused ? null : <Spinner size="small" />}
                <SizableText
                  size="$bodySmMedium"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {estimatePaused ? labels.paused : labels.estimating}{' '}
                  {feeProgress?.completedCount ?? 0}/
                  {rechecking?.size ?? rows.length}
                </SizableText>
              </XStack>
              {feeProgress?.currentItemId ? (
                <SizableText
                  size="$bodyXs"
                  numberOfLines={1}
                  color="$textSubdued"
                  testID="keyless-pre-transfer-locate"
                  cursor="pointer"
                  onPress={() => {
                    if (feeProgress.currentItemId)
                      setLocate({ id: feeProgress.currentItemId });
                  }}
                >
                  {
                    rows.find((row) => row.id === feeProgress.currentItemId)
                      ?.symbol
                  }
                </SizableText>
              ) : null}
            </YStack>
          </Page.FooterActions>
        ) : (
          <Page.FooterActions
            gap="$2"
            cancelButton={feeAlert}
            buttonContainerProps={{ alignItems: 'center' }}
            onConfirm={() => {
              if (canRetry) {
                onRetryFailedFees(failed.map((item) => item.id));
              } else if (!disabled) {
                const openReview = () => setReview('request');
                if (onRequestConfirm) {
                  onRequestConfirm(openReview);
                } else {
                  openReview();
                }
              }
            }}
            onConfirmText={
              canRetry ? `${labels.retryFailed} (${failed.length})` : nextText
            }
            confirmButtonProps={{
              disabled: canRetry ? false : disabled,
              loading: preparing,
              testID: canRetry
                ? 'keyless-pre-transfer-retry-estimate-btn'
                : 'keyless-pre-transfer-confirm-btn',
            }}
          >
            <TransferTotals
              copy={labels}
              items={fees.chosen}
              total={fees.rows.length}
              fee
            />
          </Page.FooterActions>
        )}
      </Footer>
    </>
  );
}
