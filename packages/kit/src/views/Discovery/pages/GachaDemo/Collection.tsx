import { memo, useCallback, useMemo, useRef, useState } from 'react';

import { z } from 'zod';

import {
  Empty,
  ListView,
  Page,
  Spinner,
  XStack,
  YStack,
  useInPageDialog,
  useSafeAreaInsets,
  useTheme,
} from '@onekeyhq/components';
import type { IPageScreenProps } from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  EDiscoveryModalRoutes,
  IDiscoveryModalParamList,
} from '@onekeyhq/shared/src/routes';

import { AlbumActivities } from './AlbumActivities';
import { AlbumLoading } from './AlbumLoading';
import { showCardDetails } from './CardDetails';
import { CardTile } from './CardTile';
import { CollectionBuyback } from './CollectionBuyback';
import { CollectionRenaissActions } from './CollectionRenaissActions';
import { GachaLoadError } from './GachaLoadError';
import { GachaTab } from './GachaTab';
import { buyback } from './renaissCheckout';
import { proxyUrl, renaiss } from './renaissNetwork';
import { RenaissWalletScope } from './RenaissWalletScope';
import { sellWithToast } from './sellWithToast';
import { usePagedItems } from './usePagedItems';
import { useRenaissWallet } from './useRenaissWallet';

import type { IQuoteResult } from './CollectionBuyback';

const page = z.object({
  collectibles: z.array(
    z
      .object({
        tokenId: z.string(),
        name: z.string(),
        frontImageUrl: z.string().url().startsWith('https://'),
        rixPriceInUsd: z.string().regex(/^\d+$/).nullish().catch(null),
        pull: z.object({ packId: z.string().uuid() }).nullish(),
        state: z.object({
          status: z.enum([
            'IN_WALLET',
            'AWAITING_DELIVERY',
            'IN_BUYBACK_WINDOW',
          ]),
          buybackBaseValueInUSD: z.string().optional(),
        }),
      })
      .transform((item) => ({
        ...item,
        tier: '',
        buybackBaseValueInUsd: item.state.buybackBaseValueInUSD ?? '',
      })),
  ),
  pagination: z.object({ hasMore: z.boolean() }),
});

type ICollectionCard = z.infer<typeof page>['collectibles'][number];

const extractTokenId = (item: ICollectionCard) => item.tokenId;

const AlbumCardItem = memo(function AlbumCardItem({
  item,
  index,
  onSelect,
}: {
  item: ICollectionCard;
  index: number;
  onSelect: (item: ICollectionCard) => void;
}) {
  const handlePress = useCallback(() => onSelect(item), [onSelect, item]);
  return (
    <YStack
      width={platformEnv.isNative ? '100%' : '50%'}
      pt={index >= 2 ? '$4' : undefined}
      ai={index % 2 ? 'flex-end' : 'flex-start'}
    >
      <CardTile
        card={item}
        width="96%"
        onPress={handlePress}
        status={item.state.status}
        rixPriceInUsd={item.rixPriceInUsd}
      />
    </YStack>
  );
});

function Album({
  active,
  wallet,
  onOpenPack,
  onRefresh,
}: {
  active: boolean;
  wallet: ReturnType<typeof useRenaissWallet>;
  onOpenPack: () => void;
  onRefresh: () => void;
}) {
  const { owner, network } = wallet;
  const dialog = useInPageDialog();
  const selling = useRef(false);
  const { bottom } = useSafeAreaInsets();
  const load = useCallback(
    async (cursor: number | null, signal: AbortSignal) => {
      const offset = cursor ?? 0;
      const response = await renaiss.get<unknown>(
        `${proxyUrl(network)}/wallets/${encodeURIComponent(owner)}/collectibles`,
        { signal, params: { limit: 30, offset } },
      );
      const result = page.parse(response.data);
      return {
        items: result.collectibles,
        next:
          result.pagination.hasMore && result.collectibles.length
            ? offset + result.collectibles.length
            : null,
      };
    },
    [owner, network],
  );
  const { items: data, loading, failed, retry, loadMore } = usePagedItems(load);
  const openDetails = useCallback(
    (item: ICollectionCard) => {
      if (selling.current) return;
      const packId = item.pull?.packId;
      const api =
        packId && item.state.status === 'IN_BUYBACK_WINDOW'
          ? buyback(wallet, packId)
          : undefined;
      if (!api) {
        showCardDetails(item, {
          dialog,
          action:
            item.state.status === 'IN_WALLET' ? (
              <CollectionRenaissActions tokenId={item.tokenId} />
            ) : undefined,
        });
        return;
      }
      const controller = new AbortController();
      const requestQuote = async (): Promise<IQuoteResult> => {
        try {
          const offer = await api.findOffer(
            item.tokenId,
            undefined,
            controller.signal,
          );
          if (!offer) return 'unavailable';
          if (await api.isUnknownBuyback?.(offer.settlementId)) {
            return { kind: 'unknown', settlementId: offer.settlementId };
          }
          return offer;
        } catch {
          return 'failed';
        }
      };
      const firstRequest = requestQuote();
      showCardDetails(item, {
        dialog,
        onCloseRequested: () => controller.abort(),
        action: (
          <CollectionBuyback
            firstRequest={firstRequest}
            requestQuote={requestQuote}
            onClearUnknown={async (settlementId) => {
              await api.clearUnknown(settlementId);
            }}
            onSell={async (offer, close) => {
              if (selling.current) return;
              selling.current = true;
              try {
                wallet.check();
                await sellWithToast(api, offer, offer.amountInUsdt);
                if (!controller.signal.aborted) await close();
                onRefresh();
              } finally {
                selling.current = false;
              }
            }}
          />
        ),
      });
    },
    [dialog, onRefresh, wallet],
  );
  const renderItem = useCallback(
    ({ item, index }: { item: ICollectionCard; index: number }) => (
      <AlbumCardItem item={item} index={index} onSelect={openDetails} />
    ),
    [openDetails],
  );
  const listContentStyle = useMemo(
    () => ({ px: '$5' as const, pt: '$3' as const, pb: bottom + 16 }),
    [bottom],
  );
  const loadError = failed ? (
    <GachaLoadError
      title={data.length ? '更多卡片加载失败' : '卡册加载失败'}
      testID="gacha-retry-collection"
      compact={data.length > 0}
      onRetry={retry}
    />
  ) : null;
  if (!data.length) {
    if (failed) return loadError;
    if (loading) return <AlbumLoading />;
    return (
      <Empty
        flex={1}
        illustration="Nft"
        title="当前钱包还没有收藏卡片"
        description="开包后保留的卡片会显示在这里。"
        buttonProps={{
          testID: 'gacha-empty-open-pack',
          children: '去开包',
          variant: 'accent',
          onPress: onOpenPack,
        }}
      />
    );
  }
  const footer = loading ? <Spinner /> : null;
  return (
    <ListView
      data={data}
      onEndReached={active ? loadMore : undefined}
      onEndReachedThreshold={0.4}
      ListFooterComponent={loadError ?? footer}
      numColumns={2}
      estimatedItemSize={270}
      keyExtractor={extractTokenId}
      contentContainerStyle={listContentStyle}
      renderItem={renderItem}
    />
  );
}
const tabs = ['Collections', 'Activities'] as const;

function WalletAlbum({ onOpenPack }: { onOpenPack: () => void }) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Collections');
  const [visitedActivities, setVisitedActivities] = useState(false);
  const [revision, setRevision] = useState(0);
  const wallet = useRenaissWallet();
  const theme = useTheme();
  const background =
    useThemeVariant() === 'light' ? theme.gray3.val : theme.bgApp.val;
  const headerStyle = useMemo(
    () => ({ backgroundColor: background }),
    [background],
  );
  const handleRefresh = useCallback(
    () => setRevision((value) => value + 1),
    [],
  );
  let content;
  if (wallet.loading)
    content = <AlbumLoading activities={tab === 'Activities'} />;
  else if (wallet.owner)
    content = (
      <>
        <YStack flex={1} display={tab === 'Collections' ? 'flex' : 'none'}>
          <Album
            active={tab === 'Collections'}
            key={`${wallet.identity}:${revision}`}
            wallet={wallet}
            onOpenPack={onOpenPack}
            onRefresh={handleRefresh}
          />
        </YStack>
        {visitedActivities ? (
          <YStack flex={1} display={tab === 'Activities' ? 'flex' : 'none'}>
            <AlbumActivities
              active={tab === 'Activities'}
              key={`${wallet.identity}:${revision}`}
              owner={wallet.owner}
              network={wallet.network}
            />
          </YStack>
        ) : null}
      </>
    );
  else
    content = (
      <Empty
        flex={1}
        illustration="WalletAdd"
        title="当前首页账户没有可用的 EVM 地址"
      />
    );
  return (
    <Page backgroundColor={background} safeAreaEnabled={false}>
      <Page.Header
        title="我的卡册"
        headerStyle={headerStyle}
        headerContainerBackgroundColor={background}
      />
      <Page.Body width="100%" maxWidth={640} alignSelf="center">
        <XStack accessibilityRole="tablist" px="$5" gap="$5" flexWrap="wrap">
          {tabs.map((name) => (
            <GachaTab
              key={name}
              testID={`gacha-album-tab-${name}`}
              label={name}
              selected={tab === name}
              onPress={() => {
                if (name === 'Activities') setVisitedActivities(true);
                setTab(name);
              }}
            />
          ))}
        </XStack>
        {content}
      </Page.Body>
    </Page>
  );
}
export default function Collection({
  navigation,
}: Pick<
  IPageScreenProps<
    IDiscoveryModalParamList,
    EDiscoveryModalRoutes.GachaCollection
  >,
  'navigation'
>) {
  const handleOpenPack = useCallback(() => navigation.goBack(), [navigation]);
  return (
    <RenaissWalletScope>
      <WalletAlbum onOpenPack={handleOpenPack} />
    </RenaissWalletScope>
  );
}
