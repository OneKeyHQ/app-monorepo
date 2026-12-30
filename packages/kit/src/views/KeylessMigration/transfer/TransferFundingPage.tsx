import { useMemo, useState } from 'react';

import {
  Button,
  Icon,
  ListView,
  Page,
  SearchBar,
  SizableText,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { migrationFundingKey } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import type { IMigrationShortfall } from '@onekeyhq/shared/src/utils/keylessMigrationFunding';
import type { IKeylessMigrationAssetItem as IAsset } from '@onekeyhq/shared/types/keylessMigration';

import { MigrationNetworkHeader } from '../components/MigrationGroup';

import { useFundAddress } from './TransferFunding';
import { EmbeddedTransferSlot } from './TransferTable';

import type { ITransferCopy } from './transferCopy';

type IFundingRow =
  | { type: 'network'; id: string; source: IAsset; count: number }
  | {
      type: 'address';
      id: string;
      source: IAsset;
      group?: IMigrationShortfall;
    };

function fundingRows(
  sources: IAsset[],
  pending: Map<string, IMigrationShortfall>,
  query: string,
  collapsed: ReadonlySet<string>,
) {
  const networks = new Map<string, IAsset[]>();
  for (const source of sources) {
    if (
      !query ||
      [
        source.networkName,
        source.estimatedFeeSymbol,
        source.sourceAccountName,
        source.sourceAddress,
      ].some((value) => value?.toLowerCase().includes(query))
    ) {
      const entries = networks.get(source.networkId) ?? [];
      entries.push(source);
      networks.set(source.networkId, entries);
    }
  }
  const rows: IFundingRow[] = [];
  const sticky: number[] = [];
  for (const [id, entries] of networks) {
    sticky.push(rows.length);
    rows.push({
      type: 'network',
      id,
      source: entries[0],
      count: entries.length,
    });
    if (!collapsed.has(id)) {
      for (const source of entries) {
        const key = migrationFundingKey(source);
        rows.push({
          type: 'address',
          id: key,
          source,
          group: pending.get(key),
        });
      }
    }
  }
  return { rows, sticky };
}

export function TransferFundingPage({
  embedded,
  planId,
  decimals,
  shortfalls,
  copy,
  busy,
  onBack,
  onRefresh,
}: {
  embedded?: boolean;
  planId: string;
  decimals: ReadonlyMap<string, number>;
  shortfalls: IMigrationShortfall[];
  copy: ITransferCopy;
  busy: boolean;
  onBack: () => void;
  onRefresh: (ids: string[]) => void;
}) {
  const { gtMd } = useMedia();
  const Body = embedded ? EmbeddedTransferSlot : Page.Body;
  const Footer = embedded ? EmbeddedTransferSlot : Page.Footer;
  const fundAddress = useFundAddress(planId, decimals);
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [searchCollapsed, setSearchCollapsed] = useState(new Set<string>());
  const query = search.trim().toLowerCase();
  const folded = query ? searchCollapsed : collapsed;
  const toggle = (id: string) => {
    const update = query ? setSearchCollapsed : setCollapsed;
    update((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Keep the original address slots while this page is open. Refreshes update
  // amounts and actions in place, even as the last address in a group is funded.
  const [initial] = useState(() => shortfalls.map((group) => group.items[0]));
  const { rows, sticky } = useMemo(() => {
    const pending = new Map(shortfalls.map((group) => [group.key, group]));
    const byAddress = new Map(
      initial.map((source) => [migrationFundingKey(source), source]),
    );
    for (const group of shortfalls) byAddress.set(group.key, group.items[0]);
    return fundingRows([...byAddress.values()], pending, query, folded);
  }, [initial, shortfalls, query, folded]);
  const refresh = (groups: IMigrationShortfall[]) =>
    onRefresh(groups.flatMap((group) => group.items.map((item) => item.id)));

  const renderRow = (row: IFundingRow) => {
    const { source } = row;
    if (row.type === 'network') {
      return (
        <XStack bg="$bgApp" py="$1" px="$1">
          <MigrationNetworkHeader
            asset={source}
            collapsed={folded.has(row.id)}
            testID={`migration-funding-collapse-${row.id}`}
            onToggle={() => toggle(row.id)}
          >
            <SizableText size="$bodyXs" color="$textSubdued">
              {copy.addressCount(row.count)}
            </SizableText>
          </MigrationNetworkHeader>
        </XStack>
      );
    }
    const { group } = row;
    const address = accountUtils.shortenAddress({
      address: source.sourceAddress,
      leadingLength: 6,
      trailingLength: 4,
      minLength: 10,
    });
    return (
      <YStack testID="migration-funding-source" px="$3" py="$2" gap="$0.5">
        <XStack alignItems="center" gap="$2">
          <SizableText
            flex={1}
            minWidth={0}
            numberOfLines={1}
            size="$bodyMdMedium"
          >
            {source.sourceAccountName}
          </SizableText>
          {group ? (
            <Button
              size="small"
              variant="secondary"
              testID={`migration-fund-${source.id}`}
              accessibilityLabel={`${copy.fund} · ${source.networkName} · ${source.sourceAccountName} · ${address}`}
              disabled={busy || !source.sourceAddress || group.deficit === '0'}
              onPress={() => fundAddress(group, () => refresh([group]))}
            >
              {copy.addFunds}
            </Button>
          ) : (
            <XStack
              gap="$1"
              alignItems="center"
              minHeight="$8"
              testID="migration-funding-covered"
            >
              <Icon name="CheckRadioSolid" color="$iconSuccess" size="$4" />
              <SizableText size="$bodySmMedium" color="$textSuccess">
                {copy.fundingCovered}
              </SizableText>
            </XStack>
          )}
        </XStack>
        <XStack gap="$1" alignItems="center" flexWrap="wrap">
          <SizableText size="$bodyXs" color="$textSubdued">
            {address}
          </SizableText>
          {group ? (
            <SizableText
              size="$bodySmMedium"
              color="$textCaution"
              ml="auto"
              maxWidth="100%"
              textAlign="right"
              testID="migration-funding-deficit"
            >
              {copy.missingFee(
                `${group.deficit} ${source.estimatedFeeSymbol ?? ''}`.trim(),
              )}
            </SizableText>
          ) : null}
        </XStack>
      </YStack>
    );
  };

  return (
    <>
      <Body>
        <YStack flex={1} minHeight={0} px="$2" testID="migration-funding-page">
          <YStack px="$1" py="$1.5">
            <SearchBar
              testID="migration-funding-search"
              value={search}
              placeholder={copy.fundingSearch}
              onChangeText={(text) => {
                setSearch(text);
                setSearchCollapsed(new Set());
              }}
            />
          </YStack>
          <ListView<IFundingRow>
            testID="migration-funding-list"
            flex={1}
            data={rows}
            getItemType={(item) => item.type}
            keyExtractor={(item) => `${item.type}:${item.id}`}
            stickyHeaderIndices={sticky}
            extraData={{ busy, folded, copy }}
            renderItem={({ item }) => renderRow(item)}
            ListEmptyComponent={
              <SizableText
                testID="migration-funding-empty"
                textAlign="center"
                py="$8"
                color="$textSubdued"
              >
                {copy.fundingEmpty}
              </SizableText>
            }
          />
        </YStack>
      </Body>
      <Footer>
        <Page.FooterActions
          flexDirection="row"
          alignItems="center"
          gap="$2"
          $md={{ px: '$4', py: '$3' }}
          onConfirm={shortfalls.length ? () => refresh(shortfalls) : onBack}
          onConfirmText={
            shortfalls.length ? copy.refreshBalance : copy.returnToReview
          }
          confirmButtonProps={{
            size: gtMd ? 'medium' : 'large',
            $md: { flexGrow: 0, flexBasis: 'auto' },
            testID: shortfalls.length
              ? 'migration-funding-refresh'
              : 'migration-funding-done',
            disabled: busy,
            loading: busy,
          }}
        >
          <SizableText
            testID="migration-funding-count"
            flex={1}
            flexShrink={1}
            minWidth={0}
            numberOfLines={1}
            size="$bodyMdMedium"
            color={shortfalls.length ? '$textSubdued' : '$textSuccess'}
          >
            {shortfalls.length
              ? copy.fundingCount(shortfalls.length)
              : copy.fundingCovered}
          </SizableText>
        </Page.FooterActions>
      </Footer>
    </>
  );
}
