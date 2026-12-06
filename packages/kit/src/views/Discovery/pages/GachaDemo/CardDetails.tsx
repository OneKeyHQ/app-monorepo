import { useEffect, useState } from 'react';

import { useWindowDimensions } from 'react-native';

import {
  Button,
  Carousel,
  Dialog,
  Icon,
  Image,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';

import { formatUsdCents, loadCardDetails } from './catalog';

import type { IDemoDraw } from './catalog';

const attributeLabels: Partial<Record<string, string>> = {
  Grader: '评级机构',
  Grade: '评级',
  'Cert Number': '证书编号',
  Year: '年份',
  Set: '系列',
  'Card Number': '卡片编号',
  Character: '角色',
  Language: '语言',
};

function CardDetails({ card }: { card: IDemoDraw['card'] }) {
  const { height } = useWindowDimensions();
  const [details, setDetails] =
    useState<Awaited<ReturnType<typeof loadCardDetails>>>();
  const [expanded, setExpanded] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void loadCardDetails(card.tokenId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setDetails(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt, card.tokenId]);

  const front = details?.frontImageUrl ?? card.frontImageUrl;
  const images = details?.backImageUrl
    ? [front, details.backImageUrl]
    : [front];
  return (
    <YStack gap="$5" pb="$4">
      <Carousel
        data={images}
        autoPlayEnabled={false}
        loop={false}
        containerStyle={{ height: Math.round(height * 0.48) }}
        paginationContainerStyle={{ jc: 'center', mt: '$2' }}
        renderItem={({ item, index }) => (
          <Image
            width="100%"
            height="100%"
            contentFit="contain"
            source={item}
            accessibilityLabel={index ? '卡片背面' : '卡片正面'}
          />
        )}
      />
      <YStack gap="$2">
        <SizableText size="$bodySmMedium" color="$textSubdued">
          {card.tier} 档
        </SizableText>
        <SizableText size="$headingXl">
          {details?.name ?? card.name}
        </SizableText>
        <SizableText size="$bodySm" selectable color="$textSubdued">
          Token ID {card.tokenId}
        </SizableText>
      </YStack>
      <YStack gap="$1">
        <SizableText size="$bodySm" color="$textSubdued">
          回购基准值
        </SizableText>
        <SizableText size="$headingLg">
          {formatUsdCents(card.buybackBaseValueInUsd)}
        </SizableText>
      </YStack>
      {details?.attributes.length ? (
        <YStack gap="$2">
          <XStack
            testID="gacha-card-attributes"
            accessible
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            minHeight={44}
            jc="space-between"
            ai="center"
            onPress={() => setExpanded((v) => !v)}
          >
            <SizableText size="$headingMd">卡片资料</SizableText>
            <Icon
              name={
                expanded ? 'ChevronTopSmallOutline' : 'ChevronDownSmallOutline'
              }
              size="$5"
              color="$iconSubdued"
            />
          </XStack>
          {expanded
            ? details.attributes.map(({ key, value }) => (
                <XStack key={key} gap="$3" py="$1" jc="space-between">
                  <SizableText size="$bodyMd" color="$textSubdued" flex={1}>
                    {attributeLabels[key] ?? key}
                  </SizableText>
                  <SizableText
                    size="$bodyMd"
                    flex={2}
                    textAlign="right"
                    selectable
                  >
                    {value}
                  </SizableText>
                </XStack>
              ))
            : null}
        </YStack>
      ) : null}
      {!details && !failed ? <Spinner /> : null}
      {failed ? (
        <Button
          testID="gacha-retry-card-details"
          variant="tertiary"
          onPress={() => setAttempt((v) => v + 1)}
        >
          重新加载卡片资料
        </Button>
      ) : null}
    </YStack>
  );
}

export function showCardDetails(card: IDemoDraw['card']) {
  return Dialog.show({
    testID: 'gacha-card-details',
    title: '卡片详情',
    showExitButton: true,
    showFooter: false,
    boundedSheetLayout: true,
    sheetDragArea: 'header',
    renderContent: <CardDetails card={card} />,
  });
}
