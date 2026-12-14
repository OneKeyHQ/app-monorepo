import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { ScrollView } from 'react-native';

import {
  Button,
  Page,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import type { IPageScreenProps } from '@onekeyhq/components';
import { HeaderIconButton } from '@onekeyhq/components/src/layouts/Navigation/Header';
import { useReceiveToken } from '@onekeyhq/kit/src/hooks/useReceiveToken';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EDiscoveryModalRoutes } from '@onekeyhq/shared/src/routes';
import type { IDiscoveryModalParamList } from '@onekeyhq/shared/src/routes';
import { MAX_GACHA_PACK_QUANTITY } from '@onekeyhq/shared/src/routes/discovery';

import { listPacks } from './catalog';
import { GachaLoadError } from './GachaLoadError';
import { OpenPackButton } from './OpenPackButton';
import { preloadPackCovers } from './PackArtwork';
import { PackControls, PackOverview, PackSummary } from './PackOverview';
import { PackQuantitySelector } from './PackQuantitySelector';
import { PackShelf } from './PackShelf';
import { networks, usdtLogoURI, useRenaissNetwork } from './renaissNetwork';
import { RenaissWalletScope } from './RenaissWalletScope';
import { UsdtAmount } from './UsdtAmount';
import { useLoadable } from './useLoadable';
import { warmOpeningStage } from './useOpeningArtwork';
import { useRenaissOpening } from './useRenaissOpening';
import { useRenaissUsdtBalance, useRenaissWallet } from './useRenaissWallet';

import type { IPackView } from './PackOverview';
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollViewInstance,
} from 'react-native';

type IProps = IPageScreenProps<
  IDiscoveryModalParamList,
  EDiscoveryModalRoutes.GachaDemo
>;
const catalogTitle = '全部卡包';

export default function GachaDemo(props: IProps) {
  const network = useRenaissNetwork();
  return (
    <RenaissWalletScope>
      <GachaShelfPage key={network} {...props} />
    </RenaissWalletScope>
  );
}
function GachaShelfPage({ navigation, route }: IProps) {
  const wallet = useRenaissWallet();
  const { network, owner } = wallet;
  const { handleOnReceive } = useReceiveToken(wallet);
  const receiveUsdt = useCallback(
    () =>
      handleOnReceive({
        useSelector: true,
        token: {
          networkId: wallet.networkId,
          address: networks[network].usdt,
          decimals: 18,
          isNative: false,
          name: 'USDT',
          symbol: 'USDT',
          logoURI: usdtLogoURI,
        },
      }),
    [handleOnReceive, wallet.networkId, network],
  );
  const { balance, refresh } = useRenaissUsdtBalance(network, owner);
  const opening = useRenaissOpening(wallet, refresh);
  const initialSelectedSlug = route.params?.selectedSlug;
  const load = useCallback(
    (signal: AbortSignal) => listPacks(signal, network, initialSelectedSlug),
    [network, initialSelectedSlug],
  );
  const {
    data: packs,
    failed,
    retry: retryPacks,
  } = useLoadable(load, preloadPackCovers);
  const [quantity, setQuantity] = useState(
    Math.min(
      MAX_GACHA_PACK_QUANTITY,
      Math.max(1, Math.trunc(route.params?.quantity || 1)),
    ),
  );
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [summaryHeight, setSummaryHeight] = useState(0);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const [packViews, setPackViews] = useState<Record<string, IPackView>>({});
  const updateView = useCallback(
    (slug: string, changes: Partial<IPackView>) => {
      setPackViews((views) => {
        const current = views[slug];
        if (
          current &&
          (Object.keys(changes) as (keyof IPackView)[]).every(
            (key) => current[key] === changes[key],
          )
        ) {
          return views;
        }
        return {
          ...views,
          [slug]: { ...current, ...changes },
        };
      });
    },
    [],
  );
  const packViewsRef = useRef(packViews);
  packViewsRef.current = packViews;
  const summaryHeightRef = useRef(summaryHeight);
  summaryHeightRef.current = summaryHeight;
  const updateControlsView = useCallback(
    (slug: string, changes: Partial<IPackView>) => {
      if (
        changes.section &&
        changes.section !== (packViewsRef.current[slug]?.section ?? 'pool') &&
        summaryHeightRef.current > 0 &&
        scrollY.current > summaryHeightRef.current
      ) {
        scrollRef.current?.scrollTo({
          y: summaryHeightRef.current,
          animated: false,
        });
      }
      updateView(slug, changes);
    },
    [updateView],
  );
  const nextPageRef = useRef<() => void>(null);
  const theme = useTheme();
  const pageBackground =
    useThemeVariant() === 'light' ? theme.gray3.val : theme.bgApp.val;
  const headerStyle = useMemo(
    () => ({ backgroundColor: pageBackground }),
    [pageBackground],
  );
  const selectedIndex = Math.max(
    0,
    packs?.findIndex((pack) => pack.slug === route.params?.selectedSlug) ?? 0,
  );
  const selected = packs?.[selectedIndex];
  const selectedSlug = selected?.slug;
  // Keep loaded previews mounted so returning to a pack preserves its pages.
  const previewPacks = useMemo(
    () =>
      packs?.filter(
        (pack, index) =>
          packs.length <= 3 ||
          Math.abs(index - selectedIndex) <= 1 ||
          packViews[pack.slug] !== undefined,
      ),
    [packs, selectedIndex, packViews],
  );
  useEffect(() => {
    if (!selectedSlug) return;
    const timer = setTimeout(() => {
      warmOpeningStage?.(selectedSlug);
    }, 300);
    return () => clearTimeout(timer);
  }, [selectedSlug]);
  const { width, height } = viewport;
  const selectPack = useCallback(
    (slug: string) => {
      navigation.setParams({ selectedSlug: slug });
    },
    [navigation],
  );
  const openPack = opening.open;
  const startOpening = useCallback(() => {
    if (selected && navigation.isFocused()) void openPack(selected, quantity);
  }, [selected, navigation, openPack, quantity]);
  const totalPrice = useMemo(
    () =>
      selected ? new BigNumber(selected.price).times(quantity).toFixed() : '',
    [selected, quantity],
  );
  const handleViewportLayout = useCallback(
    ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
      setViewport((prev) =>
        prev.width === layout.width && prev.height === layout.height
          ? prev
          : { width: layout.width, height: layout.height },
      ),
    [],
  );
  const handleSummaryLayout = useCallback(
    ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
      setSummaryHeight(layout.height),
    [],
  );
  const handleScroll = useCallback(
    ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
      scrollY.current = contentOffset.y;
      if (
        layoutMeasurement.height > 0 &&
        contentSize.height - layoutMeasurement.height - contentOffset.y <= 80
      ) {
        nextPageRef.current?.();
      }
    },
    [],
  );
  const handleContentSizeChange = useCallback(
    (_: number, contentHeight: number) => {
      if (height > 0 && contentHeight <= height) {
        nextPageRef.current?.();
      }
    },
    [height],
  );
  const scrollContentStyle = useMemo(
    () => ({
      flexGrow: 1,
      // Reserve a full viewport below the summary so short sections can keep the tabs pinned.
      minHeight: selected ? summaryHeight + height : undefined,
      justifyContent: (selected ? 'flex-start' : 'center') as
        | 'flex-start'
        | 'center',
    }),
    [selected, summaryHeight, height],
  );
  const renderCollectionButton = useCallback(
    () => (
      <HeaderIconButton
        testID="gacha-my-collection"
        icon="AlbumsOutline"
        accessibilityLabel="我的卡册"
        onPress={() => navigation.push(EDiscoveryModalRoutes.GachaCollection)}
      />
    ),
    [navigation],
  );
  const renderCatalogButton = useCallback(
    () =>
      packs?.length ? (
        <Button
          testID="gacha-all-packs"
          variant="tertiary"
          childrenAsText={false}
          accessibilityLabel={catalogTitle}
          iconColor="$text"
          iconAfter="ChevronDownSmallOutline"
          minHeight={44}
          onPress={() =>
            navigation.push(EDiscoveryModalRoutes.GachaAllPacks, { packs })
          }
        >
          <SizableText size="$headingLg" color="$text">
            {catalogTitle}
          </SizableText>
        </Button>
      ) : null,
    [navigation, packs],
  );

  return (
    <Page
      backgroundColor={pageBackground}
      safeAreaEnabled={!opening.showingResult}
    >
      <Page.Header
        headerShown={!opening.showingResult}
        title={catalogTitle}
        headerRight={renderCollectionButton}
        headerStyle={headerStyle}
        headerContainerBackgroundColor={pageBackground}
        headerTitle={packs?.length ? renderCatalogButton : undefined}
      />
      <Page.Body>
        {opening.modal}
        <Stack
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          display={opening.showingResult ? 'none' : 'flex'}
          pointerEvents={opening.busy ? 'none' : 'auto'}
          flex={1}
          width="100%"
          maxWidth={640}
          alignSelf="center"
          onLayout={handleViewportLayout}
        >
          <ScrollView
            ref={scrollRef}
            testID="gacha-catalog-scroll"
            stickyHeaderIndices={selected ? [1] : undefined}
            scrollEventThrottle={16}
            onScroll={handleScroll}
            onContentSizeChange={handleContentSizeChange}
            contentContainerStyle={scrollContentStyle}
          >
            <YStack onLayout={handleSummaryLayout}>
              {failed ? (
                <GachaLoadError
                  title="卡包加载失败"
                  testID="gacha-retry-list"
                  compact={Boolean(packs?.length)}
                  onRetry={retryPacks}
                />
              ) : null}
              {!failed && !packs ? <Spinner /> : null}
              {packs?.length === 0 ? (
                <SizableText color="$textSubdued" textAlign="center">
                  暂无可用卡包
                </SizableText>
              ) : null}
              {selected && packs ? (
                <YStack gap="$11" pt="$7">
                  <YStack gap="$9">
                    {width > 0 && height > 0 ? (
                      <PackShelf
                        packs={packs}
                        selectedIndex={selectedIndex}
                        width={width}
                        height={height}
                        paused={opening.busy}
                        onSelect={selectPack}
                      />
                    ) : null}
                    <YStack mx="$5" gap="$2">
                      <SizableText size="$heading3xl" textAlign="center">
                        {selected.name}
                      </SizableText>
                      <XStack jc="center">
                        <UsdtAmount
                          amount={selected.price}
                          size="$headingXl"
                          iconSize="xs"
                        />
                      </XStack>
                    </YStack>
                  </YStack>
                  {previewPacks?.map((pack) => (
                    <PackSummary
                      key={pack.slug}
                      slug={pack.slug}
                      visible={pack.slug === selected.slug}
                      metrics={packViews[pack.slug]?.metrics}
                      updateView={updateView}
                    />
                  ))}
                </YStack>
              ) : null}
            </YStack>
            {selected ? (
              <YStack bg={pageBackground} pb="$3">
                <PackControls
                  key={selected.slug}
                  slug={selected.slug}
                  view={packViews[selected.slug]}
                  updateView={updateControlsView}
                />
              </YStack>
            ) : null}
            <YStack>
              {previewPacks?.map((pack) => (
                <PackOverview
                  key={pack.slug}
                  pack={pack}
                  visible={pack.slug === selectedSlug}
                  view={packViews[pack.slug]}
                  nextPageRef={nextPageRef}
                />
              ))}
            </YStack>
          </ScrollView>
        </Stack>
      </Page.Body>
      {selected && !opening.showingResult ? (
        <Page.Footer>
          <YStack
            bg={pageBackground}
            borderTopWidth={1}
            borderColor="$borderSubdued"
            width="100%"
            maxWidth={640}
            alignSelf="center"
            px="$5"
            py="$3"
            gap="$4"
          >
            <PackQuantitySelector
              balance={balance}
              disabled={opening.busy}
              quantity={quantity}
              onChange={setQuantity}
              onReceive={owner && wallet.accountId ? receiveUsdt : undefined}
            />
            <OpenPackButton
              totalPrice={totalPrice}
              quantity={quantity}
              authorizing={opening.authorizing}
              busy={opening.busy}
              onOpen={startOpening}
            />
          </YStack>
        </Page.Footer>
      ) : null}
    </Page>
  );
}
