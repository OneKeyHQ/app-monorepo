import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import {
  Button,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import type { IPageScreenProps } from '@onekeyhq/components';
import { HeaderIconButton } from '@onekeyhq/components/src/layouts/Navigation/Header';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { EDiscoveryModalRoutes } from '@onekeyhq/shared/src/routes';
import type {
  IDiscoveryModalParamList,
  IGachaDemoPack,
} from '@onekeyhq/shared/src/routes';

import { listPacks } from './catalog';
import { OpenPackButton } from './OpenPackButton';
import { preloadPackCovers } from './PackArtwork';
import { PackOpening } from './PackOpening';
import { PackOverview } from './PackOverview';
import { PackQuantitySelector } from './PackQuantitySelector';
import { PackShelf } from './PackShelf';

export default function GachaDemo({
  navigation,
  route,
}: IPageScreenProps<
  IDiscoveryModalParamList,
  EDiscoveryModalRoutes.GachaDemo
>) {
  const [packs, setPacks] = useState<IGachaDemoPack[]>();
  const [failed, setFailed] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [opening, setOpening] = useState<{
    pack: IGachaDemoPack;
    quantity: number;
  }>();
  const [openError, setOpenError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const nextPageRef = useRef<() => void>(null);
  const theme = useTheme();
  const pageBackground =
    useThemeVariant() === 'light' ? '$bgSubdued' : '$bgApp';
  const headerColor =
    pageBackground === '$bgSubdued' ? theme.bgSubdued.val : theme.bgApp.val;
  const headerStyle = useMemo(
    () => ({ backgroundColor: headerColor }),
    [headerColor],
  );
  const selectedIndex = Math.max(
    0,
    packs?.findIndex((pack) => pack.slug === route.params?.selectedSlug) ?? 0,
  );
  const selected = packs?.[selectedIndex];
  const { width, height } = viewport;
  const selectPack = useCallback(
    (slug: string) => {
      navigation.setParams({ selectedSlug: slug });
    },
    [navigation],
  );
  const startOpening = useCallback(() => {
    if (selected && navigation.isFocused()) {
      setOpenError('');
      setOpening((current) => current ?? { pack: selected, quantity });
    }
  }, [selected, quantity, navigation]);
  const closeOpening = useCallback(() => setOpening(undefined), []);
  const openingFailed = useCallback(
    (message: string) => {
      setOpenError(message);
      closeOpening();
    },
    [closeOpening],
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
          iconAfter="ChevronDownSmallOutline"
          minHeight={44}
          onPress={() =>
            navigation.push(EDiscoveryModalRoutes.GachaAllPacks, { packs })
          }
        >
          全部卡包
        </Button>
      ) : null,
    [navigation, packs],
  );

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void listPacks(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setPacks(result);
        preloadPackCovers(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <Page backgroundColor={pageBackground}>
      <Page.Header
        title="选择卡包"
        headerRight={renderCollectionButton}
        headerStyle={headerStyle}
        headerContainerBackgroundColor={headerColor}
        headerTitle={packs?.length ? renderCatalogButton : undefined}
      />
      <Page.Body>
        {opening ? (
          <PackOpening
            key={`${opening.pack.slug}-${opening.quantity}`}
            {...opening}
            onComplete={closeOpening}
            onError={openingFailed}
          />
        ) : null}
        <Stack
          flex={1}
          width="100%"
          maxWidth={640}
          alignSelf="center"
          onLayout={({ nativeEvent: { layout } }) =>
            setViewport({ width: layout.width, height: layout.height })
          }
        >
          <ScrollView
            testID="gacha-catalog-scroll"
            onScroll={({ nativeEvent }) => {
              const { contentOffset, contentSize, layoutMeasurement } =
                nativeEvent;
              if (
                layoutMeasurement.height > 0 &&
                contentSize.height -
                  layoutMeasurement.height -
                  contentOffset.y <=
                  80
              ) {
                nextPageRef.current?.();
              }
            }}
            onContentSizeChange={(_, contentHeight) => {
              if (height > 0 && contentHeight <= height) {
                nextPageRef.current?.();
              }
            }}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: selected ? 'flex-start' : 'center',
            }}
          >
            {failed ? (
              <Button
                testID="gacha-retry-list"
                alignSelf="center"
                onPress={() => setAttempt((v) => v + 1)}
              >
                重新加载卡包
              </Button>
            ) : null}
            {!failed && !packs ? <Spinner /> : null}
            {packs?.length === 0 ? (
              <SizableText color="$textSubdued" textAlign="center">
                暂无可用卡包
              </SizableText>
            ) : null}
            {selected && packs ? (
              <YStack gap="$9" pt="$7" pb="$6">
                <YStack gap="$7">
                  {width > 0 && height > 0 ? (
                    <PackShelf
                      packs={packs}
                      selectedIndex={selectedIndex}
                      width={width}
                      height={height}
                      onSelect={selectPack}
                    />
                  ) : null}
                  <YStack mx="$5" gap="$1">
                    <SizableText size="$heading3xl" textAlign="center">
                      {selected.name}
                    </SizableText>
                    <SizableText
                      size="$bodyMdMedium"
                      color="$textSubdued"
                      textAlign="center"
                    >
                      {selected.price} USDT
                    </SizableText>
                  </YStack>
                </YStack>
                {packs.map((pack) => (
                  <PackOverview
                    key={pack.slug}
                    pack={pack}
                    visible={pack.slug === selected.slug}
                    nextPageRef={nextPageRef}
                  />
                ))}
              </YStack>
            ) : null}
          </ScrollView>
        </Stack>
      </Page.Body>
      {selected ? (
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
            gap="$2"
          >
            {openError ? (
              <SizableText color="$textCritical">{openError}</SizableText>
            ) : null}
            <PackQuantitySelector quantity={quantity} onChange={setQuantity} />
            <OpenPackButton
              totalPrice={new BigNumber(selected.price)
                .times(quantity)
                .toFixed()}
              quantity={quantity}
              busy={Boolean(opening)}
              onOpen={startOpening}
            />
          </YStack>
        </Page.Footer>
      ) : null}
    </Page>
  );
}
