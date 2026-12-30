import { useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Page,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { isMigrationSubmitted } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import {
  type IMigrationStage,
  migrationPendingRows,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import {
  type IKeylessMigrationAssetItem as IAsset,
  type IMigrationFailure,
  type IKeylessMigrationProgress as IProgress,
  EKeylessMigrationPhase as Phase,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

import { showMigrationReviewDetails } from '../components/MigrationResultReview';
import { getKeylessMigrationCopy } from '../keylessSunsetCopy';
import { getMigrationReviews } from '../migrationResults';

import { getTransferCopy } from './transferCopy';
import { TransferResultFooter } from './TransferResultFooter';
import { EmbeddedTransferSlot, TransferTable } from './TransferTable';
import { useTransferView } from './useTransferView';

export type ITransferProgressProps = {
  embedded?: boolean;
  progress: IProgress;
  pausing: boolean;
  busy?: boolean;
  preparingNative?: boolean;
  onPause: () => void;
  onResume: () => void;
  onRetry: (items: IAsset[]) => void;
  onNative: (items: IAsset[]) => void;
  onBack: () => void;
  onScanRemaining?: () => void;
  remainingCount: number;
};
const AUTO_SELECT_FAILURE_REASONS: ReadonlySet<IMigrationFailure> = new Set([
  'higher',
  'quote',
  'subsidy',
]);

function isAutoSelectableFailure(row: IAsset) {
  return (
    !!row.failureReason && AUTO_SELECT_FAILURE_REASONS.has(row.failureReason)
  );
}

function getPhase({ phase }: IProgress): IMigrationStage {
  if (phase === Phase.Paused) return 'paused';
  if (
    phase === Phase.Completed ||
    phase === Phase.Failed ||
    phase === Phase.Cancelled
  )
    return 'result';
  return 'executing';
}
export function TransferProgress({
  embedded,
  progress,
  pausing,
  busy,
  preparingNative,
  onPause,
  onResume,
  onRetry,
  onNative,
  onBack,
  onScanRemaining,
  remainingCount,
}: ITransferProgressProps) {
  const Body = embedded ? EmbeddedTransferSlot : Page.Body;
  const Footer = embedded ? EmbeddedTransferSlot : Page.Footer;
  const view = useTransferView(progress.planId);
  const { locale } = useIntl();
  const copy = useMemo(() => getTransferCopy(locale), [locale]);
  const legacy = useMemo(() => getKeylessMigrationCopy(locale), [locale]);
  const stage = getPhase(progress);
  const result = stage === 'result';
  const paused = stage === 'paused';
  const { items, runItemIds } = progress;
  const failed = useMemo(() => migrationPendingRows(items), [items]);
  const seededIdsRef = useRef<Set<string> | undefined>(undefined);
  const [checked, setChecked] = useState<Set<string>>(() => {
    const initialSeeded = new Set<string>();
    const initialChecked = new Set<string>();
    if (getPhase(progress) === 'result') {
      for (const row of migrationPendingRows(progress.items)) {
        initialSeeded.add(row.id);
        if (isAutoSelectableFailure(row)) initialChecked.add(row.id);
      }
    }
    seededIdsRef.current = initialSeeded;
    return initialChecked;
  });
  // Ready still awaits authentication. Cancelling it should preserve the
  // selection. Once execution begins the next retry needs fresh checks.
  useEffect(() => {
    if (progress.phase === Phase.Executing) {
      seededIdsRef.current = new Set();
      if (checked.size) setChecked(new Set());
      return;
    }
    if (!result) return;
    const seeded = seededIdsRef.current ?? new Set<string>();
    seededIdsRef.current = seeded;
    const autoAdd: string[] = [];
    for (const row of failed) {
      if (!seeded.has(row.id)) {
        seeded.add(row.id);
        if (isAutoSelectableFailure(row)) autoAdd.push(row.id);
      }
    }
    if (autoAdd.length) {
      setChecked((current) => {
        const next = new Set(current);
        for (const id of autoAdd) next.add(id);
        return next;
      });
    }
  }, [checked.size, failed, progress.phase, result]);
  const held = progress.retainedNative ?? [];
  const submitted = items.filter(isMigrationSubmitted);
  const byId = new Map(items.map((row) => [row.id, row]));
  const queue = runItemIds
    ? runItemIds.flatMap((id) => byId.get(id) ?? [])
    : items;
  const active = queue.filter(
    (row) =>
      !isMigrationSubmitted(row) &&
      row.status !== Status.Skipped &&
      !row.excludedFromRun,
  );
  const total = queue.length;
  const processed = queue.filter(
    (row) =>
      isMigrationSubmitted(row) ||
      row.status === Status.Failed ||
      row.status === Status.Skipped,
  ).length;
  const chosen = failed.filter((row) => checked.has(row.id));
  const change = (rows: IAsset[], next: boolean) =>
    setChecked((current) => {
      const updated = new Set(current);
      for (const row of rows) {
        if (next) updated.add(row.id);
        else updated.delete(row.id);
      }
      return updated;
    });
  const reviews = useMemo(() => {
    if (!result) return undefined;
    return getMigrationReviews(progress.review, legacy).map(
      ({ key, title, rows: matches }) => ({
        value: key,
        label: `${title} (${matches.length})`,
        open: () =>
          showMigrationReviewDetails({
            title,
            rows: matches,
            copy: legacy,
            description: copy.count(matches.length),
            close: copy.close,
          }),
      }),
    );
  }, [copy, legacy, progress.review, result]);
  const current = progress.currentItemId
    ? byId.get(progress.currentItemId)
    : undefined;
  const queueAction = paused ? onResume : onPause;
  const actions =
    progress.errorMessage || (remainingCount && onScanRemaining) ? (
      <YStack px="$2" gap="$2" py="$2">
        {progress.errorMessage ? (
          <SizableText color="$textCritical" size="$bodySm">
            {progress.errorMessage}
          </SizableText>
        ) : null}
        {remainingCount && onScanRemaining ? (
          <Button
            variant="tertiary"
            size="small"
            testID="keyless-migration-progress-scan-remaining-btn"
            onPress={onScanRemaining}
          >
            {legacy.preview.scanRemainingNetworks(remainingCount)}
          </Button>
        ) : null}
      </YStack>
    ) : null;
  return (
    <>
      <Body>
        <TransferTable
          view={view}
          key={`${progress.planId}-${String(progress.signOnly)}-${result ? 'result' : 'queue'}`}
          stage={stage}
          items={result ? failed : active}
          queueSize={result ? undefined : total}
          history={submitted}
          held={held}
          onReviewHeldAssets={result && !busy ? onBack : undefined}
          reviews={reviews}
          selected={new Set(chosen.map((row) => row.id))}
          change={result && !busy ? change : undefined}
          reservedHint={progress.reservedHintCounts
            ?.map(({ reason, count }) => copy.reservedReason(reason, count))
            .join(' · ')}
          footer={result ? actions : undefined}
        />
      </Body>
      <Footer>
        {result ? (
          <TransferResultFooter
            copy={copy}
            chosen={chosen}
            failedCount={failed.length}
            busy={busy}
            preparingNative={preparingNative}
            onRetry={onRetry}
            onNative={held.length ? () => onNative(held) : undefined}
            onReviewAssets={onBack}
          />
        ) : (
          <Page.FooterActions
            gap="$2"
            onConfirm={queueAction}
            onConfirmText={paused ? copy.resume : copy.pause}
            confirmButtonProps={{
              testID: paused
                ? 'keyless-migration-resume-btn'
                : 'keyless-migration-pause-btn',
              disabled: pausing && !paused,
            }}
          >
            <YStack
              flex={1}
              minWidth={0}
              gap={0}
              justifyContent="center"
              $gtMd={{ maxHeight: 38 }}
              testID="keyless-migration-progress-counts"
              minHeight={38}
            >
              <XStack gap="$1" alignItems="center">
                {paused ? null : <Spinner size="small" />}
                <SizableText
                  size="$bodySmMedium"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {paused ? copy.paused : copy.executing} {processed}/{total}
                </SizableText>
              </XStack>
              {current ? (
                <SizableText
                  size="$bodyXs"
                  color="$textSubdued"
                  numberOfLines={1}
                >
                  {current.symbol} · {current.networkName}
                </SizableText>
              ) : null}
            </YStack>
          </Page.FooterActions>
        )}
      </Footer>
    </>
  );
}
