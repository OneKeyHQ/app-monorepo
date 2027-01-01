import { useCallback, useEffect, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useWindowDimensions } from 'react-native';

import {
  Button,
  Checkbox,
  Dialog,
  Icon,
  ScrollView,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import {
  buildApprovedFeeCapEntry,
  migrationSelfPay,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import {
  positiveValue,
  sumPreviewValue,
} from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  migrationRiskGroups,
  migrationSummary,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import {
  type IKeylessMigrationAssetItem as IAsset,
  type IKeylessNonDirectHoldingsSummary,
  type IMigrationNativeCheck,
  type IMigrationNativeReview,
} from '@onekeyhq/shared/types/keylessMigration';

import { showMigrationReviewDetails } from '../components/MigrationResultReview';
import { holdingRows } from '../migrationResults';

import { TransferAssetDetail } from './TransferAssetDetail';
import {
  compactTransferFiat,
  formatAssetEstimate,
  getApprovedFeeCapDisplay,
  shortTransferNumber,
} from './transferFacts';
import { type IFundingReview, TransferFunding } from './TransferFunding';
import { TransferQuoteAlert } from './TransferQuoteAlert';

import type { ITransferCopy } from './transferCopy';
import type { getKeylessMigrationCopy } from '../keylessSunsetCopy';

export const MIGRATION_QUOTE_TTL_MS = 90_000;

type IGroup = {
  copy: ITransferCopy;
  items: IAsset[];
  title: string;
  stage?: 'preview' | 'ready' | 'result';
};

function TransferDetailList({ items, copy, stage = 'ready' }: IGroup) {
  const { height } = useWindowDimensions();
  return (
    <ScrollView
      testID="migration-detail-list"
      maxHeight={Math.max(96, Math.min(368, height - 264))}
      nestedScrollEnabled
    >
      {items.map((item) => (
        <TransferAssetDetail
          key={item.id}
          item={item}
          inList
          stage={stage}
          copy={copy}
        />
      ))}
    </ScrollView>
  );
}

export function showTransferDetails(group: IGroup) {
  Dialog.show({
    title: group.title,
    description: group.copy.count(group.items.length),
    showCancelButton: false,
    onConfirmText: group.copy.close,
    renderContent: <TransferDetailList {...group} />,
  });
}

function More(props: IGroup) {
  return (
    <Button
      testID="migration-view-group"
      accessibilityLabel={`${props.copy.view} ${props.title} (${props.items.length})`}
      flexShrink={0}
      mx="$0"
      my="$0"
      pl="$1"
      pr="$0"
      minHeight="$9"
      size="small"
      variant="tertiary"
      iconAfter="ChevronRightSmallOutline"
      onPress={() => showTransferDetails(props)}
    >
      {props.copy.view} ({props.items.length})
    </Button>
  );
}

function GroupValue({
  items,
  copy,
  fee = false,
  showCap = false,
}: {
  items: IAsset[];
  copy: ITransferCopy;
  fee?: boolean;
  showCap?: boolean;
}) {
  if (!fee) {
    // The reserved balance has not been re-quoted yet. Never deduct an old fee.
    const unpriced = items.reduce(
      (count, item) => count + (positiveValue(item.fiatValue) ? 0 : 1),
      0,
    );
    return (
      <SizableText
        size="$bodySm"
        color="$textSubdued"
        fontVariant={['tabular-nums']}
      >
        {formatAssetEstimate(sumPreviewValue(items))}
        {unpriced ? copy.unavailableValueCount(unpriced) : null}
      </SizableText>
    );
  }
  const values = migrationSummary(items);
  const parts: string[] = [];
  if (values.unknownValue && showCap && items[0]?.isNative) {
    parts.push(
      `${copy.received} ${formatAssetEstimate(values.amount)}${copy.unavailableValueCount(values.unpricedAssetCount)}`,
    );
  } else if (!values.unknownValue)
    parts.push(`${copy.received} ≈ ${compactTransferFiat(values.amount)}`);
  if (!values.unknownFee) {
    const baseFee = `${copy.cost} ≈ ${compactTransferFiat(values.fee)}`;
    if (showCap && values.hasSelfPay) {
      parts.push(
        `${baseFee}（${copy.maxCapShort(compactTransferFiat(values.maxFee))}）`,
      );
    } else {
      parts.push(baseFee);
    }
  } else if (showCap && values.hasSelfPay) {
    if (values.fee.gt(0)) {
      parts.push(
        `${copy.cost} ≈ ${compactTransferFiat(values.fee)}（${copy.maxCapShort(
          compactTransferFiat(values.maxFee),
        )}）· ${copy.unpricedFeeSuffix(values.unpricedFeeCount)}`,
      );
    } else if (items.length === 1) {
      const singleCap = getApprovedFeeCapDisplay(items[0]);
      if (singleCap) {
        parts.push(
          `${copy.cost} ${copy.maxCapShort(
            `${shortTransferNumber(singleCap.maxNative)} ${
              items[0].estimatedFeeSymbol ?? ''
            }`.trim(),
          )}`,
        );
      }
    } else {
      parts.push(copy.unpricedFeeOnly(values.unpricedFeeCount));
    }
  }
  return parts.length ? (
    <SizableText size="$bodyXs" color="$textSubdued">
      {parts.join(' · ')}
    </SizableText>
  ) : null;
}

function FeeAuthSummaryCard({
  tokens,
  copy,
}: {
  tokens: IAsset[];
  copy: ITransferCopy;
}) {
  const summary = migrationSummary(tokens);
  if (!summary.hasSelfPay && !summary.hasSponsored) return null;
  const counts: string[] = [];
  if (summary.selfPayCount > 0)
    counts.push(copy.selfPaidItemsCount(summary.selfPayCount));
  if (summary.sponsoredCount > 0)
    counts.push(copy.sponsoredItemsCount(summary.sponsoredCount));

  let feeLine: string;
  if (!summary.hasSelfPay) {
    feeLine = copy.sponsoredZeroFee;
  } else if (summary.unpricedFeeCount === 0) {
    feeLine = copy.estimatedFeeWithCap(
      compactTransferFiat(summary.fee),
      compactTransferFiat(summary.maxFee),
    );
  } else if (summary.fee.gt(0)) {
    feeLine = `${copy.estimatedFeeWithCap(
      compactTransferFiat(summary.fee),
      compactTransferFiat(summary.maxFee),
    )} · ${copy.unpricedFeeSuffix(summary.unpricedFeeCount)}`;
  } else {
    feeLine = copy.unpricedFeeOnly(summary.unpricedFeeCount);
  }

  return (
    <YStack
      testID="migration-fee-auth-summary"
      bg="$bgSubdued"
      borderRadius="$3"
      p="$3"
      mb="$3"
      gap="$1.5"
    >
      <XStack alignItems="center" justifyContent="space-between" gap="$2">
        <SizableText size="$bodySmMedium">{copy.feeAuthTitle}</SizableText>
        {counts.length ? (
          <SizableText size="$bodyXs" color="$textSubdued">
            {counts.join(' · ')}
          </SizableText>
        ) : null}
      </XStack>
      <SizableText size="$bodySmMedium">{feeLine}</SizableText>
      <SizableText size="$bodyXs" color="$textSubdued">
        {copy.feeAuthRuleHint}
      </SizableText>
    </YStack>
  );
}

export function reviewTokenSelection(
  items: IAsset[],
  selected: ReadonlySet<string>,
  copy: ITransferCopy,
  confirm: () => void,
  external?: {
    holdings: IKeylessNonDirectHoldingsSummary;
    copy: ReturnType<typeof getKeylessMigrationCopy>;
    funding?: IFundingReview;
  },
) {
  const funding = external?.funding;
  const unfunded = funding?.shortfalls.flatMap((group) => group.skipped) ?? [];
  const excludedIds = new Set(unfunded.map((row) => row.id));
  // Unfunded rows have their own section. Never authorize their cost or
  // count them again under the economic-risk groups.
  const reviewed = items.filter((row) => !excludedIds.has(row.id));
  const { send, skip } = migrationRiskGroups(reviewed, selected);
  const selectedTokens = reviewed.filter(
    (item) => !item.isNative && selected.has(item.id),
  );
  const tokenSummary = migrationSummary(selectedTokens);
  const special = external?.holdings.hasAny ? external : undefined;
  const holdings = special
    ? holdingRows(special.holdings, special.copy.progress.review)
    : [];
  if (
    !unfunded.length &&
    !funding?.refreshed &&
    !tokenSummary.hasSelfPay &&
    !send.length &&
    !skip.length &&
    !special
  ) {
    confirm();
    return;
  }
  const groups = [
    { title: copy.send, rows: send, showCap: true },
    { title: copy.skip, rows: skip, special, showCap: false },
  ];
  const needsFunding = unfunded.length > 0;
  const canSkip = selectedTokens.length > 0;
  const mustRefresh = needsFunding && !canSkip;
  let confirmText = copy.next;
  if (needsFunding) {
    confirmText = mustRefresh ? copy.refreshBalance : copy.skipUnfunded;
  } else if (special) {
    confirmText = copy.acknowledge;
  }
  let closing = false;
  const dialogRef: { current?: ReturnType<typeof Dialog.show> } = {};
  const closeReview = async (next: () => void) => {
    if (closing) return;
    closing = true;
    await dialogRef.current?.close();
    next();
  };
  const refresh = async (sources: IFundingReview['shortfalls']) =>
    closeReview(() =>
      funding?.onRefresh(
        sources.flatMap((group) => group.items.map((row) => row.id)),
      ),
    );
  dialogRef.current = Dialog.show({
    title: copy.reviewTitle,
    onConfirmText: confirmText,
    onCancelText: needsFunding ? copy.modify : copy.cancel,
    confirmButtonProps: {
      testID: mustRefresh
        ? 'migration-funding-refresh'
        : 'keyless-pre-transfer-skipped-continue-btn',
    },
    onConfirm: async () => {
      if (closing) return;
      if (mustRefresh && funding) {
        await refresh(funding.shortfalls);
        return;
      }
      await closeReview(confirm);
    },
    renderContent: (
      <ScrollView maxHeight={390}>
        {funding && needsFunding ? (
          <TransferFunding
            copy={copy}
            funding={funding}
            count={unfunded.length}
            canSkip={canSkip}
            onRefresh={refresh}
            onManage={() => closeReview(funding.onManage)}
            onDetails={() =>
              showTransferDetails({
                items: unfunded,
                copy,
                title: copy.insufficient,
              })
            }
          />
        ) : null}
        {tokenSummary.hasSelfPay || tokenSummary.hasSponsored ? (
          <FeeAuthSummaryCard tokens={selectedTokens} copy={copy} />
        ) : null}
        {groups.map(({ rows, title, special: excluded, showCap }) =>
          rows.length || excluded ? (
            <YStack
              key={title}
              bg="$bgSubdued"
              borderRadius="$3"
              p="$3"
              mb="$3"
              gap="$2"
            >
              <SizableText size="$headingMd">{title}</SizableText>
              {rows.map((group) => (
                <XStack key={group.key} alignItems="center" gap="$1">
                  <YStack flex={1} minWidth={0}>
                    <SizableText size="$bodySmMedium">
                      {copy[group.key]}
                    </SizableText>
                    {group.key === 'blocked' ? null : (
                      <GroupValue
                        items={group.items}
                        copy={copy}
                        fee
                        showCap={showCap}
                      />
                    )}
                  </YStack>
                  <More
                    copy={copy}
                    title={copy[group.key]}
                    items={group.items}
                  />
                </XStack>
              ))}
              {excluded ? (
                <XStack alignItems="center" gap="$1">
                  <YStack flex={1} minWidth={0}>
                    <SizableText size="$bodySmMedium">
                      {excluded.copy.progress.resultStatuses.holdings}
                    </SizableText>
                    <SizableText size="$bodyXs" color="$textSubdued">
                      {copy.manualWithdrawal}
                    </SizableText>
                  </YStack>
                  {holdings.length ? (
                    <Button
                      testID="migration-external-details"
                      size="small"
                      variant="tertiary"
                      iconAfter="ChevronRightSmallOutline"
                      onPress={() =>
                        showMigrationReviewDetails({
                          title: excluded.copy.progress.resultStatuses.holdings,
                          rows: holdings,
                          copy: excluded.copy,
                          description: copy.manualWithdrawal,
                          close: copy.close,
                        })
                      }
                    >
                      {copy.view} ({holdings.length})
                    </Button>
                  ) : null}
                </XStack>
              ) : null}
            </YStack>
          ) : null,
        )}
      </ScrollView>
    ),
  });
}

type INativeDialog = {
  risksOnly?: boolean;
  review: IMigrationNativeReview;
  copy: ITransferCopy;
  onBack: () => void;
  onCloseStart?: () => void;
  onApprove: (
    checks: IMigrationNativeCheck[],
    latestReview: IMigrationNativeReview,
  ) => void;
  onRefreshReview?: (
    selectedItemIds: string[],
  ) => Promise<IMigrationNativeReview | undefined>;
  ttlMs?: number;
};

function blockedNativeSummary(items: IAsset[], copy: ITransferCopy) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const reason =
      copy.heldReason(item.nativeSkipReason, true) ??
      (item.failureReason && copy.failure[item.failureReason]) ??
      (item.nativeSkipReason === 'nativeBalanceBelowFee'
        ? copy.lowHelp
        : copy.estimateHelp);
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return Array.from(
    counts,
    ([reason, count]) => `${copy.count(count)} · ${reason}`,
  ).join('\n\n');
}

function blockedNativeDialog(items: IAsset[], copy: ITransferCopy) {
  return {
    title: copy.nativeBlocked,
    description: blockedNativeSummary(items, copy),
    onCancelText: copy.retryLater,
    onConfirmText: copy.viewDetails,
    onConfirm: () => showTransferDetails({ copy, items, title: copy.blocked }),
  };
}

function nativeReviewGrossBalance(coin: IAsset) {
  if (coin.approvedGrossBalance !== undefined) {
    return new BigNumber(coin.approvedGrossBalance);
  }
  const balance = new BigNumber(coin.balanceParsed);
  return coin.isNetAmount ? balance.plus(migrationSelfPay(coin) ?? 0) : balance;
}

function nativeReviewChanges(
  previous: IMigrationNativeReview,
  next: IMigrationNativeReview,
) {
  const prevById = new Map(previous.send.map((row) => [row.id, row]));
  // Consent to sweep is specific to the coins and source addresses reviewed.
  if (
    previous.send.length !== next.send.length ||
    next.send.some((coin) => !prevById.has(coin.id))
  ) {
    return { degraded: true, reset: previous.required };
  }
  const reset: IMigrationNativeCheck[] = (
    ['omitted', 'failed'] as const
  ).filter((key) => {
    const ids = new Set(previous[key].map((row) => row.id));
    return (
      ids.size !== next[key].length || next[key].some((row) => !ids.has(row.id))
    );
  });
  const authorizationChanged = next.send.some((coin) => {
    const prev = prevById.get(coin.id);
    if (!prev) return true;
    // Compare the exact authorization sent to the background. A lower quote
    // can still come with a higher ceiling for the final pre-sign estimate.
    const prior = buildApprovedFeeCapEntry(prev);
    const refreshed = buildApprovedFeeCapEntry(coin);
    const nextPay = migrationSelfPay(coin);
    if (!prior || !refreshed || !nextPay) return true;
    const previousCap = new BigNumber(prior.maxFeeNative);
    const nextCap = new BigNumber(refreshed.maxFeeNative);
    // A lower fee can increase the net sweep without increasing the authorized balance.
    const previousGross = nativeReviewGrossBalance(prev);
    const nextGross = nativeReviewGrossBalance(coin);
    return (
      prev.networkId !== coin.networkId ||
      prev.sourceAddress !== coin.sourceAddress ||
      prev.targetAddress !== coin.targetAddress ||
      prev.estimatedFeeSymbol !== coin.estimatedFeeSymbol ||
      (prior.sponsored && !refreshed.sponsored) ||
      !previousGross.isFinite() ||
      !nextGross.isFinite() ||
      nextGross.gt(previousGross) ||
      !previousCap.isFinite() ||
      !nextCap.isFinite() ||
      nextCap.lt(nextPay) ||
      nextCap.gt(previousCap)
    );
  });
  return { degraded: reset.length > 0 || authorizationChanged, reset };
}

export function NativeApproval({
  review,
  risksOnly,
  copy,
  onBack,
  onApprove,
  onRefreshReview,
  ttlMs = MIGRATION_QUOTE_TTL_MS,
}: INativeDialog) {
  const { height, width } = useWindowDimensions();
  const compact = width < (risksOnly ? 420 : 480);
  const compactActions = compact && !risksOnly;
  const buttonPadding = compactActions ? '$2' : '$3';
  const backLabel = risksOnly ? copy.reviewAssets : copy.back;
  const compactBackLabel = risksOnly ? copy.flat : copy.nativeBackShort;
  const [activeReview, setActiveReview] = useState(review);
  const [checked, setChecked] = useState(new Set<IMigrationNativeCheck>());
  const [quotedAt, setQuotedAt] = useState(
    () => review.feeEstimatedAt ?? Date.now(),
  );
  const [isStale, setIsStale] = useState(
    () => Date.now() - (review.feeEstimatedAt ?? Date.now()) >= ttlMs,
  );
  const [refreshState, setRefreshState] = useState<
    'ready' | 'refreshing' | 'failed'
  >('ready');
  const refreshing = refreshState === 'refreshing';
  const [changedNotice, setChangedNotice] = useState(false);

  const validReviewRef = useRef<IMigrationNativeReview | undefined>(review);
  const mountedRef = useRef(true);
  const inFlightRef = useRef<Promise<void> | undefined>(undefined);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      inFlightRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    const elapsed = Date.now() - quotedAt;
    if (elapsed >= ttlMs) {
      setIsStale(true);
      return;
    }
    setIsStale(false);
    const timer = setTimeout(() => {
      if (mountedRef.current) setIsStale(true);
    }, ttlMs - elapsed);
    return () => clearTimeout(timer);
  }, [quotedAt, ttlMs]);

  const refreshOnConfirm = useCallback(() => {
    if (!onRefreshReview || !mountedRef.current || inFlightRef.current) return;
    // Preparing a new quote invalidates the previous approval in the service.
    // Keep the rows for retry, but reject even an already queued confirmation.
    validReviewRef.current = undefined;
    setRefreshState('refreshing');
    const ids = [...activeReview.send, ...activeReview.blocked].map(
      (row) => row.id,
    );
    const task = onRefreshReview(ids)
      .then((next) => {
        if (inFlightRef.current !== task || !next) return;
        const { degraded, reset } = nativeReviewChanges(activeReview, next);
        if (reset.length) {
          setChecked((current) => {
            const kept = new Set(current);
            for (const key of reset) kept.delete(key);
            return kept;
          });
        }
        validReviewRef.current = next;
        setActiveReview(next);
        setQuotedAt(next.feeEstimatedAt ?? Date.now());
        setIsStale(false);
        setChangedNotice(degraded);
      })
      .catch(() => {
        if (inFlightRef.current === task) setIsStale(true);
      })
      .finally(() => {
        if (inFlightRef.current !== task) return;
        inFlightRef.current = undefined;
        setRefreshState(validReviewRef.current ? 'ready' : 'failed');
      });
    inFlightRef.current = task;
  }, [activeReview, onRefreshReview]);

  // A manual quote refresh can leave no eligible source in an open dialog.
  if (!activeReview.send.length && activeReview.blocked.length) {
    const { title, description, ...actions } = blockedNativeDialog(
      activeReview.blocked,
      copy,
    );
    return (
      <>
        <Dialog.Header title={title} description={description} />
        <Dialog.Footer {...actions} />
      </>
    );
  }

  const toggle = (key: IMigrationNativeCheck) =>
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const complete =
    refreshState === 'ready' &&
    activeReview.send.length > 0 &&
    activeReview.required.every((key) => checked.has(key));
  const keys: IMigrationNativeCheck[] = [
    'omitted',
    'failed',
    'external',
    'networkFee',
  ];
  return (
    <>
      <ScrollView
        testID="migration-native-body"
        maxHeight={Math.max(120, Math.min(480, height - 224))}
        nestedScrollEnabled
      >
        {changedNotice ? (
          <XStack
            testID="migration-native-changed-banner"
            bg="$bgCautionSubdued"
            borderRadius="$3"
            p="$2.5"
            mb="$2"
            gap="$2"
            alignItems="center"
          >
            <Icon name="ErrorOutline" size="$4" color="$iconCaution" />
            <SizableText flex={1} size="$bodyXs" color="$textCaution">
              {copy.nativeQuoteChangedNotice}
            </SizableText>
          </XStack>
        ) : null}
        <XStack
          testID="migration-native-risk"
          alignItems="flex-start"
          bg="$bgCautionSubdued"
          borderRadius="$3"
          p="$3"
          gap="$2"
          mb="$3"
        >
          <Icon name="ErrorOutline" size="$4" color="$iconCaution" />
          <SizableText flex={1} size="$bodySm" color="$textCaution">
            {copy.nativeRisk}
          </SizableText>
        </XStack>
        <YStack gap="$2" mb="$2">
          <XStack alignItems="center" gap="$2">
            <YStack flex={1} minWidth={0} gap="$0.5">
              <SizableText size="$bodyMdMedium">
                {risksOnly ? copy.held : copy.native}
              </SizableText>
              <GroupValue
                items={activeReview.send}
                copy={copy}
                fee={!risksOnly}
                showCap={!risksOnly}
              />
            </YStack>
            <More
              items={activeReview.send}
              copy={copy}
              title={risksOnly ? copy.held : copy.native}
              stage={risksOnly ? 'preview' : 'ready'}
            />
          </XStack>
          {risksOnly ? null : (
            <SizableText size="$bodyXs" color="$textSubdued">
              {copy.nativeLowerFeeSweepHint}
            </SizableText>
          )}
          {activeReview.blocked.length ? (
            <YStack gap="$1">
              <XStack alignItems="center">
                <SizableText flex={1} size="$bodySmMedium">
                  {copy.blocked}
                </SizableText>
                <More
                  items={activeReview.blocked}
                  copy={copy}
                  title={copy.blocked}
                />
              </XStack>
              <SizableText size="$bodySm" color="$textSubdued">
                {blockedNativeSummary(activeReview.blocked, copy)}
              </SizableText>
            </YStack>
          ) : null}
        </YStack>
        {keys
          .filter((key) => activeReview.required.includes(key))
          .map((key) => {
            const list =
              key === 'omitted' || key === 'failed'
                ? activeReview[key]
                : undefined;
            const check = (
              <XStack key={key} alignItems="center" gap="$1">
                <XStack
                  alignItems="flex-start"
                  flex={1}
                  minWidth={0}
                  cursor="pointer"
                  py="$2"
                  gap="$2.5"
                  onPress={() => toggle(key)}
                  testID={`migration-native-${key}`}
                >
                  <Checkbox
                    testID="migration-native-check"
                    containerProps={{ py: '$0', flexShrink: 0 }}
                    my="$0"
                    value={checked.has(key)}
                    shouldStopPropagation
                    accessibilityLabel={copy.checks[key]}
                    onChange={() => toggle(key)}
                  />
                  <YStack minWidth={0} flex={1} gap="$0.5">
                    <SizableText size="$bodyMd">{copy.checks[key]}</SizableText>
                    {list ? <GroupValue copy={copy} items={list} /> : null}
                  </YStack>
                </XStack>
                {list ? (
                  <More
                    copy={copy}
                    title={
                      key === 'omitted' ? copy.nativeOmitted : copy.nativeFailed
                    }
                    stage={key === 'omitted' ? 'preview' : 'result'}
                    items={list}
                  />
                ) : null}
              </XStack>
            );
            if (key !== 'failed') return check;
            return (
              <YStack key={key} pb="$2">
                {check}
                <YStack
                  gap="$1"
                  pl="$7"
                  testID="migration-native-failed-details"
                >
                  {activeReview.failed.map((token) => (
                    <SizableText key={token.id} size="$bodySmMedium">
                      {token.symbol} · {token.networkName} ·{' '}
                      {token.sourceAccountName}
                    </SizableText>
                  ))}
                  <SizableText size="$bodySm" color="$textCaution">
                    {copy.nativeFailedHint}
                  </SizableText>
                </YStack>
              </YStack>
            );
          })}
      </ScrollView>
      <Dialog.Footer
        showCancelButton
        footerProps={{
          alignItems: 'center',
          gap: compactActions ? '$1' : '$2.5',
        }}
        beforeConfirmContent={
          (isStale || refreshing) && onRefreshReview ? (
            <TransferQuoteAlert
              testID="migration-native-refresh-btn"
              copy={copy}
              refreshing={refreshing}
              refresh={{
                count: activeReview.send.length + activeReview.blocked.length,
                selected: true,
                ttlMs,
                onConfirm: refreshOnConfirm,
              }}
            />
          ) : undefined
        }
        onCancelText={compact ? compactBackLabel : backLabel}
        cancelButtonProps={{
          testID: 'migration-native-back',
          accessibilityLabel: backLabel,
          flexGrow: compactActions ? 0.45 : 1,
          px: buttonPadding,
        }}
        onCancel={onBack}
        onConfirmText={
          risksOnly
            ? copy.next
            : `${compact ? copy.submit : copy.nativeConfirm} (${activeReview.send.length})`
        }
        confirmButtonProps={{
          disabled: !complete,
          testID: 'migration-native-confirm',
          px: buttonPadding,
        }}
        onConfirm={(dialog) => {
          if (
            !mountedRef.current ||
            !complete ||
            inFlightRef.current ||
            validReviewRef.current !== activeReview
          ) {
            dialog.preventClose();
            return;
          }
          onApprove([...checked], activeReview);
        }}
      />
    </>
  );
}

export function showNativeApproval(props: INativeDialog) {
  const { review, copy } = props;
  if (!review.send.length && !review.blocked.length) return;
  Dialog.show(
    review.send.length
      ? {
          title: copy.nativeTitle,
          dismissOnOverlayPress: false,
          onCloseStart: props.onCloseStart,
          renderContent: <NativeApproval {...props} />,
        }
      : blockedNativeDialog(review.blocked, copy),
  );
}
