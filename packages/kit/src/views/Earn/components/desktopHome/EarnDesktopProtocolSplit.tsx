import { useCallback, useEffect, useRef, useState } from 'react';

import { useIsFocused } from '@react-navigation/native';
import { useIntl } from 'react-intl';
import { Platform } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Icon,
  SizableText,
  Skeleton,
  Stack,
  Tooltip,
  XStack,
  YStack,
  getFontSize,
} from '@onekeyhq/components';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import {
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import { formatSharePercent } from './earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import { buildKeyboardPressProps } from './earnDesktopPressable';

import type {
  IEarnDesktopShare,
  IEarnDesktopShares,
} from './earnDesktopHome.utils';

// Lightness steps, the biggest share brightest. Color on these pages means
// status (earnings, risk), so the protocols' logos tell them apart instead
const SHARE_COLORS = ['$neutral11', '$neutral9', '$neutral7'] as const;
const REST_SHARE_COLOR = '$neutral5';
// The share pointed at takes the strongest step; the others step back
const ACTIVE_SHARE_COLOR = '$neutral12';
const RESTING_SHARE_OPACITY = 0.4;
const BAR_HEIGHT = 10;
// The bar is thin: the pointer finds a share anywhere in this band
const BAR_HIT_HEIGHT = 22;
// From the bar down to the legend's words: the band's reach past the bar
// (6 px), then the design's 4 px under the band and the entries' 4 px padding
const LEGEND_GAP = (BAR_HIT_HEIGHT - BAR_HEIGHT) / 2 + 8;
// A share that rounds to nothing still has room to be pointed at
const MIN_SEGMENT_WIDTH = 8;
// The tokens a hover card names before "+N"
const CARD_TOKEN_COUNT = 3;
// The protocols "N more" lists before counting the rest
const REST_CARD_ROW_COUNT = 8;
const REST_KEY = '__rest';
// Crossing the gap between two legend entries, the bar doesn't flicker back
// for a moment
const RELEASE_DELAY_MS = 90;
// How far a hidden amount's asterisks drop, as a share of their size
const ASTERISK_DROP = 0.16;
// The web animation driver writes these names into CSS as they are
const ANIMATE_ONLY_FLEX_GROW = Platform.select({
  web: ['flex-grow'],
  default: ['flexGrow'],
});
const ANIMATE_ONLY_TONE = Platform.select({
  web: ['background-color', 'opacity'],
  default: ['backgroundColor', 'opacity'],
});

// Skeletons in the loaded boxes, so nothing below moves as they load
export function SkeletonLine({
  height,
  width,
  barHeight,
}: {
  height: number;
  width: number | string;
  barHeight: number;
}) {
  return (
    <YStack h={height} jc="center">
      <Skeleton w={width} h={barHeight} borderRadius="$2" />
    </YStack>
  );
}

export function ProtocolSplitSkeleton() {
  return (
    <YStack gap={LEGEND_GAP}>
      <Skeleton h="$2.5" w="100%" borderRadius="$full" />
      <XStack gap="$8">
        {Array.from({ length: 3 }).map((_, index) => (
          <YStack key={index} gap="$1">
            <SkeletonLine height={20} width={96} barHeight={14} />
            <SkeletonLine height={24} width={40} barHeight={16} />
          </YStack>
        ))}
      </XStack>
    </YStack>
  );
}

type ISplitItem = {
  key: string;
  value: number;
  color: string;
  share?: IEarnDesktopShare;
};

type IActiveShare = { key: string; source: 'bar' | 'legend' };

function ProtocolSplitToken({
  size,
  tokenImageUri,
  portfolio,
}: {
  size: 'xs' | 'xxs';
  tokenImageUri?: string;
  portfolio?: boolean;
}) {
  const pixels = (portfolio ? { xs: 20, xxs: 16 } : { xs: 18, xxs: 14 })[size];
  const iconSize = (
    portfolio
      ? ({ xs: '$5', xxs: '$4' } as const)
      : ({ xs: '$4.5', xxs: '$3.5' } as const)
  )[size];
  return (
    <Stack w={pixels} h={pixels} flexShrink={0}>
      <Token
        size={size}
        tokenImageUri={tokenImageUri}
        w={pixels}
        h={pixels}
        resizeWidth={pixels}
        fallback={
          <Stack
            w={pixels}
            h={pixels}
            bg="$gray5"
            ai="center"
            jc="center"
            borderRadius="$full"
          >
            <Icon
              size={iconSize}
              name="CryptoCoinOutline"
              color="$iconSubdued"
            />
          </Stack>
        }
      />
    </Stack>
  );
}

function CardRow({ label, value }: { label: string; value: number }) {
  const [settings] = useSettingsPersistAtom();
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  return (
    <XStack ai="center" jc="space-between" gap="$6">
      <SizableText size="$bodyMd" color="$textSubdued">
        {label}
      </SizableText>
      <NumberSizeableTextWrapper
        hideValue
        size="$bodyMd"
        formatter="value"
        formatterOptions={{ currency: settings.currencyInfo.symbol }}
        y={
          isHidden
            ? Math.round(getFontSize('$bodyMd') * ASTERISK_DROP)
            : undefined
        }
      >
        {String(value)}
      </NumberSizeableTextWrapper>
    </XStack>
  );
}

// A protocol's hover card: what it is worth and what it holds; a lending
// market also says what is supplied and borrowed, the value being the two
// apart
function ShareCard({
  share,
  minWidth = 200,
  portfolio,
}: {
  share: IEarnDesktopShare;
  minWidth?: number;
  portfolio?: boolean;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  const tokens = share.tokens ?? [];
  const shownTokens = tokens.slice(0, CARD_TOKEN_COUNT);
  const moreTokens = tokens.length - shownTokens.length;
  return (
    <YStack gap="$2" minWidth={minWidth}>
      <XStack ai="center" jc="space-between" gap="$6">
        <XStack ai="center" gap="$2" minWidth={0} flexShrink={1}>
          <ProtocolSplitToken
            size="xs"
            tokenImageUri={share.logoURI}
            portfolio={portfolio}
          />
          <SizableText size="$bodyMdMedium" numberOfLines={1}>
            {share.name}
          </SizableText>
        </XStack>
        <NumberSizeableTextWrapper
          hideValue
          size="$bodyMdMedium"
          formatter="value"
          formatterOptions={{ currency: settings.currencyInfo.symbol }}
          y={
            isHidden
              ? Math.round(getFontSize('$bodyMdMedium') * ASTERISK_DROP)
              : undefined
          }
        >
          {String(share.value)}
        </NumberSizeableTextWrapper>
      </XStack>
      {share.debtValue ? (
        <YStack gap="$1">
          <CardRow
            label={intl.formatMessage({
              id: ETranslations.wallet_defi_asset_type_supplied,
            })}
            value={share.value + share.debtValue}
          />
          <CardRow
            label={intl.formatMessage({
              id: ETranslations.wallet_defi_asset_type_borrowed,
            })}
            value={share.debtValue}
          />
        </YStack>
      ) : null}
      {shownTokens.length ? (
        <XStack ai="center" gap="$3" flexWrap="wrap">
          {shownTokens.map((token) => (
            <XStack key={token.symbol} ai="center" gap="$1">
              <ProtocolSplitToken
                size="xxs"
                tokenImageUri={token.logoURI}
                portfolio={portfolio}
              />
              <SizableText size="$bodySm" color="$textSubdued">
                {token.symbol}
              </SizableText>
            </XStack>
          ))}
          {moreTokens > 0 ? (
            <SizableText size="$bodySm" color="$textSubdued">
              {`+${moreTokens}`}
            </SizableText>
          ) : null}
        </XStack>
      ) : null}
    </YStack>
  );
}

// "N more" named, each with its share
function RestCard({
  items,
  portfolio,
}: {
  items: IEarnDesktopShare[];
  portfolio?: boolean;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const shown = items.slice(0, REST_CARD_ROW_COUNT);
  const moreCount = items.length - shown.length;
  return (
    <YStack gap="$2" minWidth={180}>
      {shown.map((item) => (
        <XStack key={item.key} ai="center" jc="space-between" gap="$6">
          <XStack ai="center" gap="$2" minWidth={0} flexShrink={1}>
            <ProtocolSplitToken
              size="xs"
              tokenImageUri={item.logoURI}
              portfolio={portfolio}
            />
            <SizableText size="$bodyMd" numberOfLines={1}>
              {item.name}
            </SizableText>
          </XStack>
          <SizableText size="$bodyMdMedium">
            {formatSharePercent(item.percent)}
          </SizableText>
        </XStack>
      ))}
      {moreCount > 0 ? (
        <SizableText size="$bodySm" color="$textSubdued">
          {earnCopy.more(moreCount)}
        </SizableText>
      ) : null}
    </YStack>
  );
}

/**
 * Where a total sits: the biggest shares by name, the rest as "N more". A
 * share and its legend entry are one: pointing at either (or focusing the
 * entry) brings that share forward, steps the others back and shows its card,
 * what it is worth and what it holds; "N more" names the rest. Given
 * onOpenProtocols (My portfolio), pressing opens the share's positions, "N
 * more" those of all it counts. Without it (the home's hero, where the split
 * only answers hover) a press shows the card, for a touch screen
 */
export function ProtocolSplit({
  shares,
  onOpenProtocols,
  onWarm,
  portfolio,
}: {
  shares: IEarnDesktopShares;
  /** A share's protocol key, or for "N more" the keys it counts */
  onOpenProtocols?: (keys: string[]) => void;
  /** Loads the page a press opens, while a share is pointed at or focused */
  onWarm?: () => void;
  portfolio?: boolean;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const reduceMotion = useReducedMotion();
  // Under another page the home keeps its focus where it was; Tab there
  // opens no card over that page
  const isFocused = useIsFocused();
  const [active, setActive] = useState<IActiveShare | undefined>();
  // The figures the bar first shows just appear; a new one fades in
  const [hasShown, setHasShown] = useState(false);
  useEffect(() => setHasShown(true), []);
  const releaseTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(releaseTimerRef.current), []);
  const activate = useCallback(
    (key: string, source: IActiveShare['source']) => {
      if (!isFocused) {
        return;
      }
      clearTimeout(releaseTimerRef.current);
      setActive({ key, source });
      onWarm?.();
    },
    [isFocused, onWarm],
  );
  const deactivate = useCallback(
    (key: string, source: IActiveShare['source']) => {
      clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = setTimeout(
        () =>
          setActive((current) =>
            current?.key === key && current.source === source
              ? undefined
              : current,
          ),
        RELEASE_DELAY_MS,
      );
    },
    [],
  );
  useEffect(() => {
    if (!isFocused) {
      setActive(undefined);
    }
  }, [isFocused]);
  // Escape puts the card away; focus stays where it is
  useEffect(() => {
    if (!active || typeof document === 'undefined') {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // An Escape that ends an IME composition (in a search box) is the
      // input's, as useBackHandler reads it
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      clearTimeout(releaseTimerRef.current);
      setActive(undefined);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [active]);
  const { rest } = shares;
  const restValue =
    shares.total - shares.top.reduce((sum, item) => sum + item.value, 0);
  const items: ISplitItem[] = [
    ...shares.top.map((share, index) => ({
      key: share.key,
      value: share.value,
      color: SHARE_COLORS[index],
      share,
    })),
    ...(rest
      ? [{ key: REST_KEY, value: restValue, color: REST_SHARE_COLOR }]
      : []),
  ];
  const press = (item: ISplitItem, source: IActiveShare['source']) => {
    if (!onOpenProtocols) {
      activate(item.key, source);
      return;
    }
    const keys = item.share
      ? [item.share.key]
      : (rest?.items ?? []).map((share) => share.key);
    clearTimeout(releaseTimerRef.current);
    setActive(undefined);
    if (keys.length) {
      onOpenProtocols(keys);
    }
  };
  const renderCard = (item: ISplitItem, source: 'bar' | 'legend') =>
    item.share ? (
      <ShareCard
        share={item.share}
        minWidth={source === 'legend' ? 194 : 200}
        portfolio={portfolio}
      />
    ) : (
      <RestCard items={rest?.items ?? []} portfolio={portfolio} />
    );
  const toneTransition = reduceMotion ? undefined : 'quick';

  return (
    <YStack gap={LEGEND_GAP}>
      <XStack
        h={BAR_HIT_HEIGHT}
        my={-(BAR_HIT_HEIGHT - BAR_HEIGHT) / 2}
        gap={4}
        aria-hidden
      >
        {items.map((item, index) => {
          const isFirst = index === 0;
          const isLast = index === items.length - 1;
          const isActive = active?.key === item.key;
          return (
            <Tooltip
              key={item.key}
              placement="top"
              triggerAsChild
              open={isActive && active?.source === 'bar'}
              renderContent={renderCard(item, 'bar')}
              renderTrigger={
                <YStack
                  testID={`earn-split-segment-${item.key}`}
                  flex={item.value}
                  minWidth={MIN_SEGMENT_WIDTH}
                  h="100%"
                  jc="center"
                  pr={0}
                  cursor={
                    !platformEnv.isNativeAndroid && onOpenProtocols
                      ? 'pointer'
                      : undefined
                  }
                  // A share's width eases when the figures move
                  transition={reduceMotion ? undefined : 'smooth'}
                  animateOnly={ANIMATE_ONLY_FLEX_GROW}
                  onHoverIn={() => activate(item.key, 'bar')}
                  onHoverOut={() => deactivate(item.key, 'bar')}
                  onPress={() => press(item, 'bar')}
                >
                  <YStack
                    h={BAR_HEIGHT}
                    bg={isActive ? ACTIVE_SHARE_COLOR : item.color}
                    opacity={active && !isActive ? RESTING_SHARE_OPACITY : 1}
                    borderTopLeftRadius={isFirst ? '$full' : 0}
                    borderBottomLeftRadius={isFirst ? '$full' : 0}
                    borderTopRightRadius={isLast ? '$full' : 0}
                    borderBottomRightRadius={isLast ? '$full' : 0}
                    transition={toneTransition}
                    animateOnly={ANIMATE_ONLY_TONE}
                  />
                </YStack>
              }
            />
          );
        })}
      </XStack>
      {/* Four a row at a phone's width too. Each entry pads its hover color
          and takes it back with margins, so the words stay where they were */}
      <XStack gap="$8" $md={{ gap: '$5' }} flexWrap="wrap">
        {items.map((item) => {
          const isActive = active?.key === item.key;
          const name = item.share
            ? item.share.name
            : earnCopy.more(rest?.count ?? 0);
          const percent = formatSharePercent(
            item.share ? item.share.percent : (rest?.percent ?? 0),
          );
          const pressEntry = () => press(item, 'legend');
          return (
            <Tooltip
              key={item.key}
              placement="bottom"
              triggerAsChild
              open={isActive && active?.source === 'legend'}
              contentProps={
                item.share
                  ? { py: '$3', px: '$4', borderRadius: '$3' }
                  : undefined
              }
              renderContent={renderCard(item, 'legend')}
              renderTrigger={
                <YStack
                  testID={`earn-split-entry-${item.key}`}
                  role={onOpenProtocols ? 'button' : undefined}
                  aria-label={`${name} ${percent}`}
                  maxWidth="100%"
                  minWidth={0}
                  gap="$1"
                  px="$2"
                  mx="$-2"
                  py="$1"
                  my="$-1"
                  borderRadius="$2"
                  borderCurve="continuous"
                  bg={isActive ? '$bgHover' : 'transparent'}
                  pressStyle={onOpenProtocols ? { bg: '$bgActive' } : undefined}
                  cursor={
                    !platformEnv.isNativeAndroid && onOpenProtocols
                      ? 'pointer'
                      : undefined
                  }
                  userSelect="none"
                  transition={toneTransition}
                  animateOnly={ANIMATE_ONLY_BG_COLOR}
                  onHoverIn={() => activate(item.key, 'legend')}
                  onHoverOut={() => deactivate(item.key, 'legend')}
                  onFocus={() => activate(item.key, 'legend')}
                  onBlur={() => deactivate(item.key, 'legend')}
                  onPress={pressEntry}
                  {...buildKeyboardPressProps(pressEntry)}
                >
                  <XStack gap="$2" ai="center" minWidth={0}>
                    {item.share ? (
                      <ProtocolSplitToken
                        size="xs"
                        tokenImageUri={item.share.logoURI}
                        portfolio={portfolio}
                      />
                    ) : null}
                    <SizableText
                      size="$bodyMd"
                      color="$textSubdued"
                      flexShrink={1}
                      numberOfLines={1}
                    >
                      {name}
                    </SizableText>
                  </XStack>
                  {/* A new figure fades in */}
                  <SizableText
                    key={percent}
                    size="$bodyLgMedium"
                    enterStyle={
                      reduceMotion || !hasShown ? undefined : { opacity: 0 }
                    }
                    transition={toneTransition}
                  >
                    {percent}
                  </SizableText>
                </YStack>
              }
            />
          );
        })}
      </XStack>
    </YStack>
  );
}
