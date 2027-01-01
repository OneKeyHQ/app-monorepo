import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  type IListViewRef,
  Icon,
  ListView,
  SizableText,
  Stack,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { isMigrationSubmitted } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { DEFAULT_MIGRATION_SORT } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  type IMigrationFilter,
  type IMigrationStage,
  migrationBlock,
  migrationSummary,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import {
  type IKeylessMigrationAssetItem as IAsset,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

import { MigrationNetworkHeader } from '../components/MigrationGroup';
import { getKeylessMigrationCopy } from '../keylessSunsetCopy';
import {
  type IPreviewRow,
  buildPreviewRows,
  filterPreviewItems,
  migrationAddressId,
} from '../migrationPreview';

import { TransferAssetDetail } from './TransferAssetDetail';
import { TransferAddresses, TransferAssetRow } from './TransferAssetRow';
import { getTransferCopy } from './transferCopy';
import {
  type ITransferAsset,
  formatAssetEstimate,
  transferExplanation,
  transferReason,
} from './transferFacts';
import {
  type ITransferCheck,
  TransferTools,
  filterTransferRows,
} from './TransferTools';
import { type useTransferView } from './useTransferView';

const empty: IAsset[] = [];
const none = new Set<string>();
type IRow =
  | IPreviewRow
  | { type: 'held' | 'submitted'; id: string }
  | { type: 'history'; id: string; asset: IAsset };

// Gallery supplies its own page. Consume injected tracing props here, since
// React.Fragment only accepts children, key and ref.
export function EmbeddedTransferSlot({ children }: { children?: ReactNode }) {
  return <>{children}</>;
}

export type ITransferTableProps = {
  view: ReturnType<typeof useTransferView>;
  items: ITransferAsset[];
  queueSize?: number;
  stage: IMigrationStage;
  selected?: ReadonlySet<string>;
  change?: ITransferCheck;
  selectionLocked?: boolean;
  rechecking?: ReadonlyMap<string, IAsset>;
  history?: IAsset[];
  held?: IAsset[];
  onReviewHeldAssets?: () => void;
  onRecheck?: (item: IAsset) => void;
  onInspect?: (item: ITransferAsset) => void;
  footer?: ReactNode;
  initialFilter?: IMigrationFilter;
  locate?: { id: string };
  reservedHint?: string;
  reviews?: { label: string; value: string; open: () => void }[];
};

export function TransferTable({
  view,
  items,
  queueSize,
  stage,
  selected = none,
  change,
  selectionLocked = false,
  rechecking,
  history = empty,
  held = empty,
  onReviewHeldAssets,
  onRecheck,
  onInspect,
  footer,
  initialFilter = 'all',
  locate,
  reservedHint,
  reviews,
}: ITransferTableProps) {
  const { locale } = useIntl();
  const copy = useMemo(() => getTransferCopy(locale), [locale]);
  const { sm } = useMedia();
  const [width, setWidth] = useState(0);
  const narrow = width > 0 ? width < 445 : !!sm;
  const { flat, threshold, update } = view;
  const sort = stage === 'preview' ? view.unquotedSort : view.sort;
  const [filter, setFilter] = useState<IMigrationFilter>(initialFilter);
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [expanded, setExpanded] = useState(false);
  const submitted = useMemo(
    () => history.filter(isMigrationSubmitted),
    [history],
  );
  const hasSimulation = submitted.some((item) => item.status === Status.Signed);
  const historyBackground = hasSimulation
    ? '$bgInfoSubdued'
    : '$bgSuccessSubdued';
  const searched = useMemo(
    () => filterPreviewItems(items, search),
    [items, search],
  );
  // A selected row can be hidden by a filter or search. Reveal the queue
  // while the controls are hidden, then restore the user's view unchanged.
  const filtered = useMemo(
    () => filterTransferRows(searched, selected, filter, threshold, stage),
    [searched, selected, filter, threshold, stage],
  );
  const visible = rechecking ? items : filtered;
  const locked = !change;
  const rows = useMemo(() => {
    const output: IRow[] = [];
    if (held.length) output.push({ type: 'held', id: 'held' });
    if (submitted.length) {
      output.push({ type: 'submitted', id: 'submitted' });
      if (expanded)
        for (const asset of submitted)
          output.push({ type: 'history', id: asset.id, asset });
    }
    if (locked && flat) {
      for (const asset of visible)
        output.push({
          type: 'token',
          id: asset.id,
          asset,
          lastInAddress: false,
        });
    } else {
      output.push(
        ...buildPreviewRows({
          items: visible,
          sort: locked ? DEFAULT_MIGRATION_SORT : sort,
          flat,
          collapsed,
        }),
      );
    }
    return output;
  }, [collapsed, expanded, flat, held, locked, sort, submitted, visible]);
  const listRef = useRef<IListViewRef<IRow>>(null);
  const pending = useRef<string | undefined>(undefined);
  const located = useRef<typeof locate>(undefined);
  useEffect(() => {
    if (!locate || located.current === locate) return;
    located.current = locate;
    const asset = items.find((row) => row.id === locate.id);
    if (!asset) return;
    pending.current = asset.id;
    setCollapsed((current) => {
      const next = new Set(current);
      next.delete(asset.networkId);
      next.delete(migrationAddressId(asset));
      return next;
    });
  }, [locate, items]);
  useEffect(() => {
    if (!pending.current) return;
    const index = rows.findIndex(
      (row) => row.type === 'token' && row.id === pending.current,
    );
    if (index < 0) return;
    pending.current = undefined;
    listRef.current?.scrollToIndex({
      index,
      viewPosition: 0.5,
      animated: false,
    });
  }, [rows]);
  const sticky = useMemo(
    () => rows.flatMap((row, index) => (row.type === 'network' ? [index] : [])),
    [rows],
  );
  const hasVisibleShortfall = visible.some(
    (row) => migrationBlock(row) === 'insufficient',
  );
  const toggle = (id: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const inspect = (asset: ITransferAsset) => {
    if (onInspect) {
      onInspect(asset);
      return;
    }
    const reason = transferReason(asset, stage);
    const { preview, progress } = getKeylessMigrationCopy(locale);
    const previous = asset.previousFailure ?? asset;
    const remedy =
      reason === 'estimateFailed' || reason === 'low' ? onRecheck : undefined;
    let detail = transferExplanation(asset, stage, copy);
    if (reason === 'unsupported') detail = preview.unavailableReason(asset);
    if (reason === 'failed' && !previous.failureReason)
      detail = progress.transferError(previous.errorMessage) ?? copy.failed;
    let title = copy[reason === 'placeholder' ? 'fee' : reason];
    if (reason === 'submitted') title = copy.transferDetails;
    if (reason === 'unsupported')
      title = preview.unavailableTitle(asset.symbol);
    if (stage === 'result' && reason === 'failed' && previous.failureReason)
      title = copy.failureShort[previous.failureReason];
    Dialog.show({
      title,
      description: detail,
      showCancelButton: !!remedy,
      renderContent: (
        <TransferAssetDetail stage={stage} copy={copy} item={asset} />
      ),
      onConfirmText: remedy ? copy.recheck : copy.close,
      onConfirm: remedy ? () => remedy(asset) : undefined,
    });
  };
  const render = (row: IRow) => {
    if (row.type === 'held') {
      const failedHeld = held.filter((coin) => coin.status === Status.Failed);
      const waiting = held.filter(
        (coin) =>
          coin.status === Status.Skipped &&
          copy.heldReason(coin.nativeSkipReason),
      );
      const allWaiting =
        waiting.length === held.length &&
        waiting.every(
          (coin) =>
            coin.nativeSkipReason !== 'priorTokenTransferFailed' &&
            coin.nativeSkipReason !== 'nativeBalanceUnavailable',
        );
      const { progress: progressCopy } = getKeylessMigrationCopy(locale);
      return (
        <YStack
          bg="$bgSubdued"
          borderRadius="$3"
          px="$3"
          py="$2"
          mb="$2"
          mx="$1"
          gap="$1.5"
          testID="migration-held"
        >
          <XStack alignItems="center" gap="$1">
            <YStack flex={1} minWidth={0}>
              <SizableText size="$bodySmMedium">
                {copy.held} ({held.length})
              </SizableText>
              {reservedHint ? (
                <SizableText
                  size="$bodyXs"
                  color="$textSubdued"
                  numberOfLines={2}
                >
                  {reservedHint}
                </SizableText>
              ) : null}
            </YStack>
            {stage !== 'result' ? (
              <Button
                testID="migration-native-reserved"
                size="small"
                variant="secondary"
                disabled
              >
                {copy.continueNative}
              </Button>
            ) : null}
            {onReviewHeldAssets && allWaiting ? (
              <Button
                testID="migration-held-review-assets"
                size="small"
                variant="secondary"
                onPress={onReviewHeldAssets}
              >
                {copy.reviewAssets}
              </Button>
            ) : null}
          </XStack>
          {waiting.map((coin) => (
            <XStack key={coin.id} gap="$2" alignItems="center">
              <SizableText
                flex={1}
                minWidth={0}
                size="$bodyXs"
                color="$textSubdued"
                numberOfLines={1}
              >
                {coin.symbol} · {coin.networkName} · {coin.sourceAccountName}
              </SizableText>
              <SizableText
                size="$bodyXs"
                textAlign="right"
                flexShrink={0}
                maxWidth="60%"
                color={
                  coin.nativeSkipReason === 'priorTokenTransferFailed'
                    ? '$textCritical'
                    : '$textCaution'
                }
              >
                {copy.heldReason(coin.nativeSkipReason)}
              </SizableText>
            </XStack>
          ))}
          {failedHeld.map((coin) => (
            <SizableText
              key={coin.id}
              size="$bodyXs"
              color="$textCritical"
              testID={`migration-held-error-${coin.id}`}
            >
              {coin.symbol} ·{' '}
              {coin.failureReason
                ? copy.failure[coin.failureReason]
                : progressCopy.transferError(coin.errorMessage)}
            </SizableText>
          ))}
        </YStack>
      );
    }
    if (row.type === 'submitted') {
      let title = copy.submitted;
      if (hasSimulation) {
        title = submitted.every((asset) => asset.status === Status.Signed)
          ? copy.simulatedTitle
          : copy.result;
      }
      return (
        <XStack
          bg={historyBackground}
          mx="$1"
          mb={expanded ? '$0' : '$2'}
          px="$3"
          minHeight="$10"
          alignItems="center"
          gap="$2"
          testID="migration-submitted"
          cursor="pointer"
          role="button"
          aria-expanded={expanded}
          onPress={() => setExpanded(!expanded)}
          borderRadius="$3"
          borderBottomLeftRadius={expanded ? '$0' : '$3'}
          borderBottomRightRadius={expanded ? '$0' : '$3'}
        >
          <Icon
            name={hasSimulation ? 'InfoCircleOutline' : 'CheckRadioSolid'}
            size="$4"
            color={hasSimulation ? '$iconInfo' : '$iconSuccess'}
          />
          <SizableText
            size="$bodySmMedium"
            color={hasSimulation ? '$textInfo' : '$textSuccess'}
            flexShrink={1}
          >
            {title} ({submitted.length})
          </SizableText>
          <Stack flex={1} />
          <SizableText
            numberOfLines={1}
            size="$bodyXs"
            flexShrink={1}
            color="$textSubdued"
          >
            {formatAssetEstimate(migrationSummary(submitted).amount)}
          </SizableText>
          <Icon
            size="$4"
            name={
              expanded ? 'ChevronDownSmallOutline' : 'ChevronRightSmallOutline'
            }
            color="$iconSubdued"
          />
        </XStack>
      );
    }
    if (row.type === 'history') {
      const last = row.asset.id === submitted.at(-1)?.id;
      return (
        <Stack
          mx="$1"
          bg={historyBackground}
          borderBottomLeftRadius={last ? '$3' : '$0'}
          borderBottomRightRadius={last ? '$3' : '$0'}
          mb={last ? '$2' : '$0'}
        >
          <TransferAssetRow
            item={row.asset}
            copy={copy}
            stage="result"
            narrow={narrow}
            flat
            hideIndicator
            onDetail={() => inspect(row.asset)}
          />
        </Stack>
      );
    }
    if (row.type === 'network') {
      const id = row.asset.networkId;
      return (
        <XStack bg="$bgApp" py="$1" px="$1">
          <MigrationNetworkHeader
            asset={row.asset}
            collapsed={collapsed.has(id)}
            testID={`preview-collapse-${id}`}
            onToggle={() => toggle(id)}
          >
            <SizableText size="$bodyXs" color="$textSubdued">
              {row.itemCount}
            </SizableText>
          </MigrationNetworkHeader>
        </XStack>
      );
    }
    if (row.type === 'address') {
      const { asset } = row;
      const stacked = narrow && !!asset.sourceDeriveLabel;
      return (
        <XStack
          px="$2"
          gap="$1"
          alignItems="center"
          testID="preview-address-row"
        >
          <XStack
            testID={`preview-collapse-${row.id}`}
            role="button"
            cursor="pointer"
            onPress={() => toggle(row.id)}
            alignItems="center"
            flex={1}
            minWidth={0}
            gap="$1"
            minHeight="$9"
            hoverStyle={{ bg: '$bgHover' }}
            borderRadius="$2"
          >
            <Icon
              size="$4"
              color="$iconSubdued"
              name={
                collapsed.has(row.id)
                  ? 'ChevronRightSmallOutline'
                  : 'ChevronDownSmallOutline'
              }
            />
            <Stack
              flex={1}
              minWidth={0}
              flexDirection={stacked ? 'column' : 'row'}
              alignItems={stacked ? 'flex-start' : 'center'}
              gap={stacked ? '$0' : '$1'}
              py={stacked ? '$1' : '$0'}
            >
              <SizableText
                color="$textSubdued"
                size="$bodyXs"
                numberOfLines={1}
                maxWidth={stacked ? '100%' : '33%'}
                flexShrink={1}
              >
                {asset.sourceAccountName}
              </SizableText>
              <TransferAddresses item={asset} />
            </Stack>
          </XStack>
        </XStack>
      );
    }
    if (row.type !== 'token') return null;
    const checking = rechecking?.get(row.id);
    return (
      <TransferAssetRow
        item={checking ?? row.asset}
        stage={checking ? 'estimating' : stage}
        selectionLocked={selectionLocked || !!rechecking}
        copy={copy}
        checked={selected.has(row.id)}
        narrow={narrow}
        flat={flat}
        last={row.lastInAddress}
        onToggle={
          change && !checking
            ? () => change([row.asset], !selected.has(row.id))
            : undefined
        }
        onDetail={checking ? undefined : () => inspect(row.asset)}
      />
    );
  };
  return (
    <YStack
      flex={1}
      minHeight={0}
      px="$2"
      onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}
    >
      <TransferTools
        reviews={reviews}
        stage={rechecking ? 'estimating' : stage}
        copy={copy}
        filter={filter}
        onFilter={setFilter}
        all={items}
        queueSize={rechecking?.size ?? queueSize}
        searched={searched}
        visible={visible}
        selected={selected}
        change={change}
        selectionLocked={selectionLocked || !!rechecking}
        sort={view.sort}
        onSort={(next) => update({ sort: next })}
        flat={flat}
        onFlat={() => update({ flat: !flat })}
        search={search}
        onSearch={setSearch}
        threshold={threshold}
        onThreshold={(amount) => update({ threshold: amount })}
        narrow={width > 0 ? width < 500 : narrow}
        iconOnly={width > 0 && width < 360}
      />
      <ListView<IRow>
        ref={listRef}
        testID="keyless-migration-progress-list"
        flex={1}
        data={rows}
        getItemType={(row) => row.type}
        keyExtractor={(row) => `${row.type}:${row.id}`}
        stickyHeaderIndices={sticky}
        extraData={{
          selected,
          stage,
          selectionLocked,
          rechecking,
          narrow,
          flat,
          expanded,
          collapsed,
          copy,
          held,
        }}
        ListFooterComponent={
          <>
            {!visible.length && items.length ? (
              <SizableText textAlign="center" py="$8" color="$textSubdued">
                {copy.empty}
              </SizableText>
            ) : null}
            {stage === 'ready' &&
            visible.length !== items.length &&
            !hasVisibleShortfall
              ? null
              : footer}
          </>
        }
        renderItem={({ item }) => render(item)}
      />
    </YStack>
  );
}
