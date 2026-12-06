import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import {
  Badge,
  Button,
  Image,
  Page,
  ScrollView,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IPageScreenProps } from '@onekeyhq/components';
import type {
  EDiscoveryModalRoutes,
  IDiscoveryModalParamList,
} from '@onekeyhq/shared/src/routes';

import { formatUsdCents, loadContents, readLastDraws } from './catalog';
import { PackOpening } from './PackOpening';
import { MAX_PACK_QUANTITY } from './PackQuantitySelector';
import { PackStage } from './PackStage';
import { resultLabels, useDrawDecision } from './useDrawDecision';

import type { IDemoDraw } from './catalog';

export default function PackDetails({
  route,
  navigation,
}: IPageScreenProps<
  IDiscoveryModalParamList,
  EDiscoveryModalRoutes.GachaPack
>) {
  const scrollGesture = useMemo(() => Gesture.Native(), []);
  const { pack, quantity: requested = 1 } = route.params;
  const quantity = Number.isInteger(requested)
    ? Math.max(1, Math.min(requested, MAX_PACK_QUANTITY))
    : 1;
  const [contents, setContents] =
    useState<Awaited<ReturnType<typeof loadContents>>>();
  const [draws, setDraws] = useState(() => readLastDraws(pack.slug));
  const firstPending = draws.findIndex((item) => item.status === 'revealed');
  const [index, setIndex] = useState(Math.max(firstPending, 0));
  const draw = draws[index];
  const [showDraw, setShowDraw] = useState(firstPending >= 0);
  const pendingOpen = useRef(route.params.openOnEntry && firstPending < 0);
  const [reload, setReload] = useState(0);
  const [loadingPack, setLoadingPack] = useState(true);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const { settle, busy } = useDrawDecision(
    pack.slug,
    draws,
    index,
    setDraws,
    setIndex,
    setError,
  );
  const reveal = useCallback((batch: IDemoDraw[]) => {
    setDraws(batch);
    setIndex(
      Math.max(
        0,
        batch.findIndex((item) => item.status === 'revealed'),
      ),
    );
    setShowDraw(true);
    setOpening(false);
  }, []);
  const openingFailed = useCallback((message: string) => {
    setOpening(false);
    setError(message);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoadingPack(true);
    setError('');
    void loadContents(pack.slug, controller.signal, 3)
      .then((result) => {
        if (!controller.signal.aborted) setContents(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('暂时无法读取卡包，请重试。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingPack(false);
      });
    return () => controller.abort();
  }, [pack.slug, reload]);

  const openPack = useCallback(() => {
    setError('');
    setOpening(true);
  }, []);

  useEffect(() => {
    if (route.params.openOnEntry)
      navigation.setParams({ openOnEntry: undefined });
  }, [route.params.openOnEntry, navigation]);

  useEffect(() => {
    if (pendingOpen.current && contents) {
      pendingOpen.current = false;
      openPack();
    }
  }, [contents, openPack]);

  const visibleDraw = showDraw && !opening ? draw : undefined;
  let openLabel = visibleDraw ? '再开一包' : '免费试玩开包';
  if (quantity > 1)
    openLabel = visibleDraw ? `再开 ${quantity} 包` : `试玩开 ${quantity} 包`;
  if (!contents && !loadingPack) openLabel = '重新加载卡包';
  if (contents?.pagination.total === 0) openLabel = '卡池暂无卡片';
  return (
    <Page>
      <Page.Header title={showDraw ? '开包结果' : pack.name} />
      <Page.Body>
        {opening ? (
          <PackOpening
            pack={pack}
            quantity={quantity}
            poolSize={contents?.pagination.total}
            onComplete={reveal}
            onChangePack={() => navigation.pop()}
            onError={openingFailed}
          />
        ) : null}
        <GestureDetector gesture={scrollGesture}>
          <ScrollView bg="$bgApp">
            <YStack
              width="100%"
              maxWidth={540}
              alignSelf="center"
              p="$5"
              gap="$5"
            >
              {visibleDraw && draws.length > 1 ? (
                <XStack ai="center" jc="space-between">
                  <Button
                    variant="tertiary"
                    testID="gacha-result-previous"
                    disabled={busy || index === 0}
                    onPress={() => setIndex(index - 1)}
                  >
                    上一张
                  </Button>
                  <SizableText size="$bodyMdMedium">
                    第 {index + 1} / {draws.length} 张
                  </SizableText>
                  <Button
                    variant="tertiary"
                    testID="gacha-result-next"
                    disabled={busy || index === draws.length - 1}
                    onPress={() => setIndex(index + 1)}
                  >
                    下一张
                  </Button>
                </XStack>
              ) : null}
              <PackStage
                draw={visibleDraw}
                pack={pack}
                scrollGesture={scrollGesture}
              />
              {visibleDraw ? (
                <YStack gap="$4">
                  <YStack ai="center" gap="$2">
                    <Badge badgeType="info">
                      <Badge.Text>稀有度 {visibleDraw.card.tier}</Badge.Text>
                    </Badge>
                    <SizableText size="$heading2xl" textAlign="center">
                      {visibleDraw.card.name}
                    </SizableText>
                    <SizableText size="$bodyMd" color="$textSubdued">
                      {pack.name}
                    </SizableText>
                  </YStack>
                  <XStack
                    px="$4"
                    py="$3"
                    bg="$bgSubdued"
                    borderRadius="$3"
                    ai="center"
                    jc="space-between"
                    gap="$2"
                    flexWrap="wrap"
                  >
                    <SizableText size="$bodyMd" color="$textSubdued">
                      {resultLabels[visibleDraw.status]}
                    </SizableText>
                    <SizableText size="$headingMd">
                      {formatUsdCents(
                        visibleDraw.card.buybackBaseValueInUsd,
                        true,
                      )}
                    </SizableText>
                  </XStack>
                </YStack>
              ) : null}
              {!opening && !visibleDraw ? (
                <YStack gap="$4">
                  <XStack
                    ai="baseline"
                    jc="space-between"
                    gap="$2"
                    flexWrap="wrap"
                  >
                    <SizableText size="$headingXl">
                      {new BigNumber(pack.price).times(quantity).toFixed()} USDT
                    </SizableText>
                    {contents ? (
                      <SizableText size="$bodyMd" color="$textSubdued">
                        卡池共 {contents.pagination.total} 张
                      </SizableText>
                    ) : null}
                  </XStack>
                  {contents?.collectibles.length ? (
                    <YStack gap="$2">
                      <SizableText size="$headingSm">卡池预览</SizableText>
                      <XStack gap="$2">
                        {contents.collectibles.map((card) => (
                          <YStack key={card.tokenId} flex={1} gap="$1">
                            <Image
                              width="100%"
                              aspectRatio={1}
                              borderRadius="$2"
                              source={card.frontImageUrl}
                              contentFit="contain"
                              accessibilityLabel={card.name}
                            />
                            <SizableText size="$bodySm" numberOfLines={2}>
                              {card.name}
                            </SizableText>
                          </YStack>
                        ))}
                      </XStack>
                    </YStack>
                  ) : null}
                </YStack>
              ) : null}
            </YStack>
          </ScrollView>
        </GestureDetector>
      </Page.Body>
      <Page.Footer>
        <YStack
          width="100%"
          maxWidth={540}
          alignSelf="center"
          px="$5"
          py="$3"
          gap="$2"
        >
          {error ? (
            <SizableText color="$textCritical">{error}</SizableText>
          ) : null}
          {visibleDraw?.status === 'revealed' ? (
            <XStack gap="$3">
              <Button
                testID="gacha-keep"
                flex={1}
                size="large"
                disabled={busy}
                onPress={() => settle('kept')}
              >
                保留卡片
              </Button>
              <Button
                testID="gacha-sell"
                flex={1}
                size="large"
                variant="primary"
                disabled={busy}
                onPress={() => settle('sold')}
              >
                回购
              </Button>
            </XStack>
          ) : null}
          {!opening && !showDraw && draw ? (
            <Button
              testID="gacha-last-draw"
              variant="tertiary"
              onPress={() => setShowDraw(true)}
            >
              查看上次开包
            </Button>
          ) : null}
          {visibleDraw && firstPending < 0 ? (
            <Button
              testID="gacha-change-pack"
              variant="tertiary"
              onPress={() => navigation.pop()}
            >
              换个卡包
            </Button>
          ) : null}
          {opening || firstPending < 0 ? (
            <Button
              testID="gacha-open"
              size="large"
              variant="primary"
              loading={opening || loadingPack || busy}
              disabled={
                opening ||
                loadingPack ||
                busy ||
                contents?.pagination.total === 0
              }
              onPress={contents ? openPack : () => setReload((v) => v + 1)}
            >
              {openLabel}
            </Button>
          ) : null}
          <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
            本地模拟开包和回购 · 无需签名
          </SizableText>
        </YStack>
      </Page.Footer>
    </Page>
  );
}
