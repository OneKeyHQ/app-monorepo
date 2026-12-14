import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { Dimensions, useWindowDimensions } from 'react-native';

import {
  Dialog,
  Icon,
  SizableText,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { CardDetailArtwork, getInlineArtworkHeight } from './CardDetailArtwork';
import { formatUsdCents, loadCardDetails, peekCardDetails } from './catalog';
import { GachaLoadError } from './GachaLoadError';
import { PackSkeleton } from './PackSkeleton';
import { networks, useRenaissNetwork } from './renaissNetwork';
import { TierBadge } from './TierBadge';
import { UsdtAmount } from './UsdtAmount';
import { useLoadable } from './useLoadable';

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

function CardDetailsLoading() {
  const { width, height } = useWindowDimensions();
  return (
    <YStack gap="$5" accessibilityState={{ busy: true }}>
      <PackSkeleton
        width="100%"
        height={getInlineArtworkHeight(width, height)}
      />
      <PackSkeleton width="85%" height="$6" />
      <PackSkeleton width="$24" height="$5" />
    </YStack>
  );
}

function CardDetails({ card }: { card: IDemoDraw['card'] }) {
  const network = useRenaissNetwork();
  const valueColor = useThemeVariant() === 'light' ? '#141414' : '$text';
  const { copyText } = useClipboard();
  const [expanded, setExpanded] = useState(true);
  const load = useCallback(
    (signal: AbortSignal) => loadCardDetails(card.tokenId, signal, network),
    [card.tokenId, network],
  );
  const cached = useMemo(
    () => peekCardDetails(card.tokenId, network),
    [card.tokenId, network],
  );
  const { data, failed, retry } = useLoadable(load);
  const details = data ?? cached;

  const front = details?.frontImageUrl ?? card.frontImageUrl;
  const rows = useMemo(
    () => [
      ...(details?.attributes ?? []).map(({ key, value }) => ({
        label: attributeLabels[key] ?? key,
        value,
        copyable: false,
      })),
      { label: '合约', value: networks[network].nft, copyable: true },
      { label: 'ID', value: card.tokenId, copyable: true },
    ],
    [details?.attributes, network, card.tokenId],
  );
  if (!details && !failed) return <CardDetailsLoading />;

  return (
    <YStack gap="$5">
      <CardDetailArtwork front={front} back={details?.backImageUrl} />
      <YStack gap="$2">
        {card.tier ? (
          <XStack>
            <TierBadge tier={card.tier} />
          </XStack>
        ) : null}
        <SizableText size="$heading2xl">
          {details?.name ?? card.name}
        </SizableText>
      </YStack>
      {card.buybackBaseValueInUsd ? (
        <YStack gap="$1">
          <SizableText size="$bodyMd" color="$textSubdued">
            回购基准值
          </SizableText>
          <UsdtAmount
            size="$headingXl"
            iconSize="xs"
            amount={formatUsdCents(card.buybackBaseValueInUsd)}
          />
        </YStack>
      ) : null}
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
          ? rows.map(({ label, value, copyable }) => (
              <XStack
                key={label}
                gap="$3"
                py="$1"
                jc="space-between"
                accessible={copyable || undefined}
                accessibilityRole={copyable ? 'button' : undefined}
                accessibilityLabel={
                  copyable ? `复制${label} ${value}` : undefined
                }
                onPress={copyable ? () => copyText(value) : undefined}
              >
                <SizableText size="$bodyMd" color="$textSubdued">
                  {label}
                </SizableText>
                <SizableText
                  size="$bodyMd"
                  flex={1}
                  textAlign="right"
                  color={valueColor}
                  numberOfLines={1}
                  selectable={!copyable}
                >
                  {copyable
                    ? accountUtils.shortenAddress({
                        address: value,
                        leadingLength: 6,
                        trailingLength: 4,
                      })
                    : value}
                </SizableText>
              </XStack>
            ))
          : null}
      </YStack>
      {failed ? (
        <GachaLoadError
          title="卡片资料加载失败"
          testID="gacha-retry-card-details"
          compact
          onRetry={retry}
        />
      ) : null}
    </YStack>
  );
}

export function showCardDetails(
  card: IDemoDraw['card'],
  {
    dialog = Dialog,
    action,
    onCloseRequested,
  }: {
    dialog?: Pick<typeof Dialog, 'show'>;
    action?: ReactNode;
    onCloseRequested?: () => void;
  } = {},
) {
  return dialog.show({
    testID: 'gacha-card-details',
    title: '卡片详情',
    showExitButton: true,
    exitButtonIcon: 'CrossedLargeOutline',
    showFooter: Boolean(action),
    showConfirmButton: false,
    showCancelButton: false,
    footerProps: { p: 0 },
    onCloseRequested,
    leadingContent: action,
    boundedSheetLayout: true,
    fixedHeaderFooterHeight: Math.round(Dimensions.get('window').height * 0.9),
    renderContent: <CardDetails card={card} />,
  });
}
