import type { PropsWithChildren, ReactNode } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  clamp,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
} from 'react-native-reanimated';

import type {
  IBadgeProps,
  IXStackProps,
  IYStackProps,
} from '@onekeyhq/components';
import {
  Badge,
  Button,
  HeaderScrollGestureWrapper,
  IconButton,
  ScrollView,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IRecommendAsset } from '@onekeyhq/shared/types/staking';

import { ListItem } from '../../../components/ListItem';
import { Token } from '../../../components/Token';
import useAppNavigation from '../../../hooks/useAppNavigation';
import {
  getEarnAnalyticsLayout,
  useIsEarnDesktopDesign,
} from '../hooks/useEarnLayout';
import { EarnTestIDs } from '../testIDs';
import {
  EARN_MOBILE_RECOMMENDED_ASSET_COUNT,
  pickMobileRecommendedAssets,
} from '../utils/recommendedAssetsUtils';

import { AprText } from './AprText';
import { EARN_LIST_ROW_GAP } from './earnListRhythm';

const CARD_WIDTH = 240;
const CARD_GAP = 12;
const CARD_PADDING_H = 20;
const INITIAL_VISIBLE_COUNT = 4;
const DESKTOP_SKELETON_ITEM_COUNT = 4;

type IRecommendedLayoutVariant = 'mobile-list' | 'card-carousel';

function getRecommendedLayoutVariant(isWide: boolean) {
  return isWide ? 'card-carousel' : 'mobile-list';
}

const RecommendedBadges = memo(
  ({
    token,
    containerProps,
    badgeProps,
  }: {
    token: IRecommendAsset;
    containerProps?: IXStackProps;
    badgeProps?: IBadgeProps;
  }) => {
    if (!token.badges?.length) {
      return null;
    }

    return (
      <XStack
        gap="$1.5"
        flexWrap="wrap"
        justifyContent="flex-end"
        flexShrink={1}
        {...containerProps}
      >
        {token.badges.map((badge, index) => (
          <Badge
            key={`${badge.badgeType}-${badge.tag}-${index}`}
            badgeType={badge.badgeType}
            badgeSize="sm"
            userSelect="none"
            {...badgeProps}
          >
            <Badge.Text>{badge.tag}</Badge.Text>
          </Badge>
        ))}
      </XStack>
    );
  },
);

RecommendedBadges.displayName = 'RecommendedBadges';

function RecommendedCardSkeletonItem(rest: IYStackProps) {
  return (
    <YStack
      gap="$2"
      px="$4"
      py="$3.5"
      borderRadius="$3"
      bg="$bgSubdued"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
      borderCurve="continuous"
      alignItems="flex-start"
      {...rest}
    >
      <XStack gap="$3" ai="center" width="100%">
        <Skeleton width="$8" height="$8" radius="round" />
        <Skeleton w={60} h={24} borderRadius="$2" />
        <Stack flex={1} />
        <Skeleton w={44} h={20} borderRadius="$full" />
      </XStack>
      <YStack alignItems="flex-start" width="100%">
        <Skeleton w={92} h={32} borderRadius="$2" />
      </YStack>
    </YStack>
  );
}

function RecommendedListSkeletonItem() {
  return (
    <ListItem
      userSelect="none"
      renderAvatar={<Skeleton width="$8" height="$8" radius="round" />}
    >
      <ListItem.Text
        flex={1}
        primary={
          <XStack gap="$2" ai="center">
            <Skeleton w={56} h={24} borderRadius="$2" />
            <Skeleton w={44} h={20} borderRadius="$full" />
          </XStack>
        }
      />
      <Skeleton w={60} h={24} borderRadius="$2" />
    </ListItem>
  );
}

function useRecommendedItemPress(token?: IRecommendAsset) {
  const navigation = useAppNavigation();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();

  return useCallback(() => {
    if (!token) {
      return;
    }

    const protocol = token.protocols[0];
    if (!protocol) {
      return;
    }

    defaultLogger.staking.page.selectAsset({
      tokenSymbol: token.symbol,
      layout: getEarnAnalyticsLayout(isEarnDesktopDesign),
    });
    navigation.pushModal(EModalRoutes.StakingModal, {
      screen: EModalStakingRoutes.ManagePosition,
      params: {
        networkId: protocol.networkId,
        symbol: token.symbol,
        provider: protocol.provider,
        vault: protocol.vault,
        tokenImageUri: token.logoURI,
        tab: 'deposit',
        enableProtocolSwitch: true,
      },
    });
  }, [isEarnDesktopDesign, navigation, token]);
}

const RecommendedItem = memo(
  ({
    token,
    ...rest
  }: {
    token?: IRecommendAsset;
  } & IYStackProps) => {
    const onPress = useRecommendedItemPress(token);

    if (!token) {
      return <YStack width="$40" flexGrow={1} />;
    }

    return (
      <YStack
        testID={EarnTestIDs.recommendedItem(token.symbol)}
        role="button"
        gap="$2"
        px="$4"
        py="$3.5"
        borderRadius="$3"
        borderCurve="continuous"
        bg="$bgSubdued"
        borderWidth={StyleSheet.hairlineWidth}
        borderColor="$borderSubdued"
        hoverStyle={{
          bg: '$bgHover',
        }}
        pressStyle={{
          bg: '$bgActive',
        }}
        onPress={onPress}
        userSelect="none"
        alignItems="flex-start"
        overflow="hidden"
        {...rest}
      >
        <XStack gap="$3" ai="center" width="100%">
          <Token
            tokenImageUri={token.logoURI}
            symbol={earnUtils.getDisplaySymbol(token)}
            size="md"
          />
          <SizableText size="$bodyLgMedium" flex={1} numberOfLines={1}>
            {earnUtils.getDisplaySymbol(token)}
          </SizableText>
          <RecommendedBadges token={token} />
        </XStack>
        <YStack alignItems="flex-start" width="100%">
          <AprText
            size="$headingMd"
            asset={{
              aprWithoutFee: token.aprWithoutFee ?? '',
              aprInfo: token.aprInfo,
              rewardUnit: token.rewardUnit,
              minAprInfo: token.minAprInfo,
              maxAprInfo: token.maxAprInfo,
            }}
          />
        </YStack>
      </YStack>
    );
  },
);

RecommendedItem.displayName = 'RecommendedItem';

// Extract the number from the server-side available.text (a localized label
// followed by the amount, e.g. "Active 220.09") and build "Balance {number}"
// on the client, so we do not depend on the server copy format (OK-58877).
//
// This scrape rests on an invariant the server currently guarantees: the
// amount is produced by formatNumberWithFlag, which hard-codes '.' as the
// decimal separator and ',' as the group separator, so the digits are always
// ASCII regardless of locale — only the surrounding label is translated, and
// no locale pack embeds a digit in that label. If the server ever switches to
// locale-aware number formatting (comma decimals, non-Latin digits), this
// silently truncates or blanks the balance. The durable fix is a structured
// numeric field on IRecommendV2Token rather than parsing display copy
// (PR 12791 review P2).
const AVAILABLE_NUMBER_PATTERN = /\d[\d,]*(?:\.\d+)?/;
function extractAvailableNumber(text?: string) {
  return text?.match(AVAILABLE_NUMBER_PATTERN)?.[0];
}

// The mobile list row is one line of title plus the balance. On native the
// title has to stay on one line and take its height from its content: Yoga
// keeps the flex basis it resolved for a `flex: 1` item and reuses the cached
// measurements of nodes that were not dirtied, so one narrower layout pass
// (the tab page is padded by stale landscape safe-area insets for a pass when
// the fullscreen chart rotates back to portrait) wrapped the badge onto a
// second line and left that two-line height behind once the width was back.
// The title and the balance then drifted apart, or the rows kept the taller
// height and ran into the next block (OK-67080). Browsers resolve the wrap
// again on every layout, so web keeps wrapping long badge sets.
const LIST_TITLE_ROW_PROPS: IXStackProps = platformEnv.isNative
  ? { overflow: 'hidden' }
  : { flex: 1, flexWrap: 'wrap' };
// One line also has to hold a badge set that is wider than the row (several
// badges, a long translation, a narrow screen). The symbol is what identifies
// the row, so on native it keeps its width and the badges give way: the group
// and each badge shrink, and a badge that got narrower ends its label with an
// ellipsis. Nothing is cut off at the row edge and the symbol is never
// squeezed out.
const LIST_SYMBOL_FLEX_SHRINK = platformEnv.isNative ? 0 : 1;
const LIST_BADGES_CONTAINER_PROPS: IXStackProps = platformEnv.isNative
  ? {
      justifyContent: 'flex-start',
      flexWrap: 'nowrap',
      flexShrink: 1,
      overflow: 'hidden',
    }
  : { justifyContent: 'flex-start', flexShrink: 0 };
const LIST_BADGE_PROPS: IBadgeProps | undefined = platformEnv.isNative
  ? { flexShrink: 1 }
  : undefined;

const RecommendedListItem = memo(({ token }: { token: IRecommendAsset }) => {
  const onPress = useRecommendedItemPress(token);
  const availableNumber = extractAvailableNumber(token.available?.text);

  return (
    <ListItem
      testID={EarnTestIDs.recommendedItem(token.symbol)}
      userSelect="none"
      onPress={onPress}
      renderAvatar={
        <Token
          size="md"
          tokenImageUri={token.logoURI}
          symbol={earnUtils.getDisplaySymbol(token)}
          borderRadius="$full"
        />
      }
    >
      <ListItem.Text
        flex={1}
        primary={
          <XStack gap="$2" ai="center" minWidth={0} {...LIST_TITLE_ROW_PROPS}>
            <SizableText
              size="$bodyLgMedium"
              flexShrink={LIST_SYMBOL_FLEX_SHRINK}
              numberOfLines={1}
            >
              {earnUtils.getDisplaySymbol(token)}
            </SizableText>
            <RecommendedBadges
              token={token}
              containerProps={LIST_BADGES_CONTAINER_PROPS}
              badgeProps={LIST_BADGE_PROPS}
            />
          </XStack>
        }
        secondary={
          // Balance subtitle (OK-58877): number taken from available.text. The
          // "Balance:" caption was dropped — the row already sits under the
          // holdings section, so the label only cost width in longer locales.
          availableNumber ? (
            <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
              {availableNumber}
            </SizableText>
          ) : undefined
        }
      />
      <YStack alignItems="flex-end" justifyContent="center">
        <AprText
          size="$bodyLgMedium"
          asset={{
            aprWithoutFee: token.aprWithoutFee ?? '',
            aprInfo: token.aprInfo,
            rewardUnit: token.rewardUnit,
            minAprInfo: token.minAprInfo,
            maxAprInfo: token.maxAprInfo,
          }}
        />
      </YStack>
    </ListItem>
  );
});

RecommendedListItem.displayName = 'RecommendedListItem';

function useScrollElement(scrollViewRef: React.RefObject<any>) {
  return useCallback((): HTMLElement | null => {
    const node = scrollViewRef.current;
    if (!node) {
      return null;
    }
    const scrollableNode = node as {
      getScrollableNode?: () => HTMLElement | null;
    };
    if (typeof scrollableNode.getScrollableNode === 'function') {
      return scrollableNode.getScrollableNode();
    }
    if (node instanceof HTMLElement) {
      return node;
    }
    return null;
  }, [scrollViewRef]);
}

function WebRecommendedScroller({
  children,
  itemCount,
}: {
  children: ReactNode;
  itemCount: number;
}) {
  const scrollViewRef = useRef<any>(null);
  const [showLeftArrow, setShowLeftArrow] = useState(false);
  const [showRightArrow, setShowRightArrow] = useState(false);
  const getScrollElement = useScrollElement(scrollViewRef);

  const updateArrows = useCallback(() => {
    const el = getScrollElement();
    if (!el) {
      return;
    }

    const { scrollLeft, scrollWidth, clientWidth } = el;
    setShowLeftArrow(scrollLeft > 1);
    setShowRightArrow(scrollLeft < scrollWidth - clientWidth - 1);
  }, [getScrollElement]);

  useEffect(() => {
    const el = getScrollElement();
    if (!el) {
      return;
    }

    const onScroll = () => updateArrows();
    el.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(() => updateArrows());
    observer.observe(el);
    updateArrows();

    return () => {
      el.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, [getScrollElement, itemCount, updateArrows]);

  const handleScrollLeft = useCallback(() => {
    const el = getScrollElement();
    if (!el) {
      return;
    }

    el.scrollBy({
      left: -(CARD_WIDTH + CARD_GAP),
      behavior: 'smooth',
    });
  }, [getScrollElement]);

  const handleScrollRight = useCallback(() => {
    const el = getScrollElement();
    if (!el) {
      return;
    }

    el.scrollBy({
      left: CARD_WIDTH + CARD_GAP,
      behavior: 'smooth',
    });
  }, [getScrollElement]);

  return (
    <YStack position="relative" pb="$1">
      <ScrollView
        ref={scrollViewRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          px: '$pagePadding',
          gap: CARD_GAP,
          flexGrow: 1,
        }}
      >
        {children}
      </ScrollView>
      <Stack
        position="absolute"
        left={0}
        top={0}
        bottom={0}
        zIndex={1}
        justifyContent="center"
        pl="$1"
        pr="$4"
        opacity={showLeftArrow ? 1 : 0}
        pointerEvents={showLeftArrow ? 'auto' : 'none'}
        transition="quick"
        animateOnly={['opacity']}
        style={{
          background:
            'linear-gradient(90deg, var(--bgApp) 40%, transparent 100%)',
        }}
      >
        <IconButton
          testID="earn-icon-btn"
          size="small"
          icon="ChevronLeftOutline"
          bg="$gray3"
          hoverStyle={{ bg: '$gray4' }}
          pressStyle={{ bg: '$gray5' }}
          onPress={handleScrollLeft}
        />
      </Stack>
      <Stack
        position="absolute"
        right={0}
        top={0}
        bottom={0}
        zIndex={1}
        justifyContent="center"
        pr="$1"
        pl="$4"
        opacity={showRightArrow ? 1 : 0}
        pointerEvents={showRightArrow ? 'auto' : 'none'}
        transition="quick"
        animateOnly={['opacity']}
        style={{
          background:
            'linear-gradient(270deg, var(--bgApp) 40%, transparent 100%)',
        }}
      >
        <IconButton
          testID="earn-icon-btn"
          size="small"
          icon="ChevronRightOutline"
          onPress={handleScrollRight}
          bg="$gray3"
          hoverStyle={{ bg: '$gray4' }}
          pressStyle={{ bg: '$gray5' }}
        />
      </Stack>
    </YStack>
  );
}

function NativeRecommendedScroller({
  children,
  itemCount,
}: {
  children: ReactNode;
  itemCount: number;
}) {
  const translateX = useSharedValue(0);
  const startTranslateX = useSharedValue(0);
  const [containerWidth, setContainerWidth] = useState(0);

  const actualMaxTranslateX = useMemo(() => {
    const totalWidth =
      CARD_PADDING_H * 2 +
      CARD_WIDTH * itemCount +
      Math.max(0, itemCount - 1) * CARD_GAP;
    const width = containerWidth || 375;
    return Math.max(0, totalWidth - width);
  }, [containerWidth, itemCount]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-10, 10])
        .failOffsetY([-10, 10])
        .onStart(() => {
          'worklet';

          startTranslateX.value = translateX.value;
        })
        .onUpdate((event) => {
          'worklet';

          translateX.value = clamp(
            startTranslateX.value + event.translationX,
            -actualMaxTranslateX,
            0,
          );
        })
        .onEnd((event) => {
          'worklet';

          translateX.value = withDecay({
            velocity: event.velocityX,
            clamp: [-actualMaxTranslateX, 0],
          });
        }),
    [actualMaxTranslateX, startTranslateX, translateX],
  );

  useEffect(() => {
    translateX.value = Math.min(
      0,
      Math.max(translateX.value, -actualMaxTranslateX),
    );
  }, [actualMaxTranslateX, translateX]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <HeaderScrollGestureWrapper>
      <YStack
        overflow="hidden"
        pb="$1"
        onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)}
      >
        <GestureDetector gesture={panGesture}>
          <Animated.View
            style={[
              {
                flexDirection: 'row',
                paddingHorizontal: CARD_PADDING_H,
                paddingBottom: 4,
                gap: CARD_GAP,
              },
              animatedStyle,
            ]}
          >
            {children}
          </Animated.View>
        </GestureDetector>
      </YStack>
    </HeaderScrollGestureWrapper>
  );
}

function RecommendedSectionContainer({
  withHeader,
  variant,
  disableHorizontalBleed,
  children,
}: PropsWithChildren<{
  withHeader?: boolean;
  variant: IRecommendedLayoutVariant;
  disableHorizontalBleed?: boolean;
}>) {
  const intl = useIntl();

  if (!withHeader) {
    if (variant === 'card-carousel' && !disableHorizontalBleed) {
      return <YStack mx="$-pagePadding">{children}</YStack>;
    }

    return <YStack>{children}</YStack>;
  }

  return (
    <YStack gap="$3">
      <YStack gap="$1" pointerEvents="box-none" px="$pagePadding">
        <SizableText size="$headingLg" pointerEvents="box-none">
          {/* Holdings-based recommendations, "Earns on your holding" (OK-58506) */}
          {intl.formatMessage({
            id: ETranslations.earns_on_your_holding__title,
          })}
        </SizableText>
      </YStack>
      {children}
    </YStack>
  );
}

function RecommendedShowMoreButton({ onPress }: { onPress: () => void }) {
  const intl = useIntl();

  return (
    <YStack pt="$4" px="$pagePadding" alignItems="flex-start">
      <Button
        variant="secondary"
        size="medium"
        onPress={onPress}
        testID="earn-intl-btn"
      >
        {intl.formatMessage({
          id: ETranslations.global_show_more,
        })}
      </Button>
    </YStack>
  );
}

function RecommendedSectionSkeleton({
  withHeader,
  variant,
  disableHorizontalBleed = false,
}: {
  withHeader: boolean;
  variant: IRecommendedLayoutVariant;
  disableHorizontalBleed?: boolean;
}) {
  if (variant === 'mobile-list') {
    return (
      <RecommendedSectionContainer
        withHeader={withHeader}
        variant={variant}
        disableHorizontalBleed={disableHorizontalBleed}
      >
        <YStack gap={EARN_LIST_ROW_GAP}>
          {Array.from({
            length: EARN_MOBILE_RECOMMENDED_ASSET_COUNT,
          }).map((_, index) => (
            <RecommendedListSkeletonItem key={index} />
          ))}
        </YStack>
      </RecommendedSectionContainer>
    );
  }

  const skeletonCards = Array.from({
    length: DESKTOP_SKELETON_ITEM_COUNT,
  }).map((_, index) => (
    <YStack key={index} width={CARD_WIDTH} overflow="hidden">
      <RecommendedCardSkeletonItem />
    </YStack>
  ));

  const Scroller = platformEnv.isNative
    ? NativeRecommendedScroller
    : WebRecommendedScroller;

  return (
    <RecommendedSectionContainer
      withHeader={withHeader}
      variant={variant}
      disableHorizontalBleed={disableHorizontalBleed}
    >
      <Scroller itemCount={DESKTOP_SKELETON_ITEM_COUNT}>
        {skeletonCards}
      </Scroller>
    </RecommendedSectionContainer>
  );
}

export function RecommendedSection({
  tokens,
  withHeader = true,
  disableHorizontalBleed = false,
  recommendedItemContainerProps,
  showSkeleton = false,
}: {
  tokens: IRecommendAsset[];
  withHeader?: boolean;
  disableHorizontalBleed?: boolean;
  recommendedItemContainerProps?: IYStackProps;
  showSkeleton?: boolean;
}) {
  const media = useMedia();
  const [showAll, setShowAll] = useState(false);
  const variant = getRecommendedLayoutVariant(media.gtMd);
  const mobileRecommendedTokens = useMemo(
    () => pickMobileRecommendedAssets(tokens),
    [tokens],
  );
  let visibleTokens = mobileRecommendedTokens;
  if (variant === 'card-carousel') {
    visibleTokens = showAll ? tokens : tokens.slice(0, INITIAL_VISIBLE_COUNT);
  }
  const shouldShowMore =
    variant === 'card-carousel' &&
    !showAll &&
    tokens.length > INITIAL_VISIBLE_COUNT;

  if (showSkeleton) {
    return (
      <RecommendedSectionSkeleton
        withHeader={withHeader}
        variant={variant}
        disableHorizontalBleed={disableHorizontalBleed}
      />
    );
  }

  if (!tokens.length) {
    return null;
  }

  const showMoreButton = shouldShowMore ? (
    <RecommendedShowMoreButton onPress={() => setShowAll(true)} />
  ) : null;

  if (variant === 'mobile-list') {
    return (
      <RecommendedSectionContainer
        withHeader={withHeader}
        variant={variant}
        disableHorizontalBleed={disableHorizontalBleed}
      >
        <YStack>
          {/* The gap wraps the rows only — the show-more button keeps its own
              pt, so pulling it inside would stack gap + pt above it (OK-59904) */}
          <YStack gap={EARN_LIST_ROW_GAP}>
            {visibleTokens.map((token) => (
              <RecommendedListItem key={token.symbol} token={token} />
            ))}
          </YStack>
          {showMoreButton}
        </YStack>
      </RecommendedSectionContainer>
    );
  }

  const cardItems = visibleTokens.map((token) => (
    <YStack key={token.symbol} width={CARD_WIDTH} overflow="hidden">
      <RecommendedItem token={token} {...recommendedItemContainerProps} />
    </YStack>
  ));

  const Scroller = platformEnv.isNative
    ? NativeRecommendedScroller
    : WebRecommendedScroller;

  return (
    <RecommendedSectionContainer
      withHeader={withHeader}
      variant={variant}
      disableHorizontalBleed={disableHorizontalBleed}
    >
      <YStack>
        <Scroller itemCount={visibleTokens.length}>{cardItems}</Scroller>
        {showMoreButton}
      </YStack>
    </RecommendedSectionContainer>
  );
}
