import { memo, useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  ESwapTabSwitchType,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { Token } from '../../../components/Token';
import { useSwapTypeSwitchAtom } from '../../../states/jotai/contexts/swap';
import { useShouldShowSwapLocalData } from '../hooks/useSwapLocalDataVisibility';

import type { LayoutChangeEvent } from 'react-native';

const defaultVisibleSwapTypes = [ESwapTabSwitchType.SWAP];
// At most this many, and fewer when the row is too narrow to fit them all
const MAX_VISIBLE_RECENT_PAIRS = 4;
// Room around the row for a pair's focus outline (2 wide, 2 out), kept clear
// of the clipping. Less than the gap between lines, so the second line stays
// fully cut off.
const FOCUS_OUTLINE_ROOM = 4;

interface IRecentTokenPair {
  fromToken: ISwapToken;
  toToken: ISwapToken;
}

interface ISwapRecentTokenPairsGroupProps {
  fromTokenAmount?: string;
  onSelectTokenPairs: ({
    fromToken,
    toToken,
  }: {
    fromToken: ISwapToken;
    toToken: ISwapToken;
  }) => void;
  tokenPairs: IRecentTokenPair[];
  visibleSwapTypes?: readonly ESwapTabSwitchType[];
}

const RecentTokenPairChip = ({
  tokenPair,
  onPress,
  onLayout,
  fillRow,
  unseen,
}: {
  tokenPair: IRecentTokenPair;
  onPress?: (tokenPair: IRecentTokenPair) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  // Lets a pair wider than the row shrink to it, truncating its symbols
  fillRow?: boolean;
  // Out of sight: kept from keyboard focus and screen readers
  unseen?: boolean;
}) => {
  // Presses stay on even while `unseen`: a pair past the clipping can't be
  // tapped anyway, and `unseen` trails layout by a few frames on web, so a
  // pair that just moved into view would otherwise ignore taps for a moment
  const pressProps = onPress
    ? ({
        hoverStyle: { bg: '$bgHover' },
        pressStyle: { bg: '$bgActive' },
        onPress: () => onPress(tokenPair),
      } as const)
    : undefined;
  const focusProps =
    onPress && !unseen
      ? ({
          role: 'button',
          focusable: true,
          focusVisibleStyle: {
            outlineColor: '$focusRing',
            outlineStyle: 'solid',
            outlineWidth: 2,
            outlineOffset: 2,
          },
        } as const)
      : undefined;
  return (
    <XStack
      userSelect="none"
      alignItems="center"
      maxWidth={fillRow ? '100%' : undefined}
      pl="$1"
      pr="$2.5"
      py="$1"
      bg="$bg"
      borderRadius="$4"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
      onLayout={onLayout}
      aria-hidden={unseen || undefined}
      {...pressProps}
      {...focusProps}
    >
      <YStack borderWidth={2} borderRadius="$full" borderColor="$bg" my="$-0.5">
        <Token
          w="$4.5"
          h="$4.5"
          size="sm"
          tokenImageUri={tokenPair.fromToken.logoURI}
          symbol={tokenPair.fromToken.symbol}
        />
      </YStack>
      <YStack
        borderWidth={2}
        borderRadius="$full"
        borderColor="$bg"
        ml="$-2"
        my="$-0.5"
      >
        <Token
          w="$4.5"
          h="$4.5"
          size="sm"
          tokenImageUri={tokenPair.toToken.logoURI}
          symbol={tokenPair.toToken.symbol}
        />
      </YStack>
      <SizableText
        ml="$1"
        size="$bodyMdMedium"
        numberOfLines={1}
        flexShrink={1}
      >{`${tokenPair.fromToken.symbol} → ${tokenPair.toToken.symbol}`}</SizableText>
    </XStack>
  );
};

const SwapRecentTokenPairsGroup = ({
  onSelectTokenPairs,
  tokenPairs,
  fromTokenAmount,
  visibleSwapTypes = defaultVisibleSwapTypes,
}: ISwapRecentTokenPairsGroupProps) => {
  const intl = useIntl();
  const [swapTypeSwitchAtom] = useSwapTypeSwitchAtom();
  const shouldShowSwapLocalData = useShouldShowSwapLocalData();
  const fromTokenAmountBN = new BigNumber(fromTokenAmount ?? 0);
  const tokenPairsInCurrentType = useMemo(() => {
    if (!shouldShowSwapLocalData) {
      return [];
    }
    if (visibleSwapTypes.includes(swapTypeSwitchAtom)) {
      // The store preserves global most-recent-first order while retaining
      // up to maxRecentTokenPairs entries PER type (single-chain +
      // cross-chain, so up to 2x in total). Show only the most recent few
      // of the mix — the type composition floats with actual usage
      // (OK-57347).
      return tokenPairs.slice(0, MAX_VISIBLE_RECENT_PAIRS);
    }
    return [];
  }, [
    shouldShowSwapLocalData,
    swapTypeSwitchAtom,
    tokenPairs,
    visibleSwapTypes,
  ]);

  // Where each pair landed in the wrapping row, to tell which ones were
  // pushed to a later, cut-off line
  const [pairTops, setPairTops] = useState<(number | undefined)[]>([]);
  const onPairLayout = useCallback(
    (index: number, event: LayoutChangeEvent) => {
      const { y } = event.nativeEvent.layout;
      setPairTops((prev) => {
        if (prev[index] === y) {
          return prev;
        }
        const next = [...prev];
        next[index] = y;
        return next;
      });
    },
    [],
  );

  if (
    (!fromTokenAmountBN.isZero() && !fromTokenAmountBN.isNaN()) ||
    !tokenPairsInCurrentType?.length
  ) {
    return null;
  }

  const firstLineTop = pairTops[0];
  return (
    <YStack gap="$1">
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.swap_page_recent_trade })}
      </SizableText>
      <YStack pt="$1" pb="$3">
        <YStack position="relative">
          {/* An unseen pair holds the row at exactly one pair's height */}
          <XStack opacity={0} aria-hidden pointerEvents="none">
            <RecentTokenPairChip
              tokenPair={tokenPairsInCurrentType[0]}
              fillRow
              unseen
            />
          </XStack>
          {/* Pairs wrap as the width allows, most recent first; every line
              after the first is cut off, so only whole pairs show */}
          <XStack
            position="absolute"
            top={-FOCUS_OUTLINE_ROOM}
            left={-FOCUS_OUTLINE_ROOM}
            right={-FOCUS_OUTLINE_ROOM}
            bottom={-FOCUS_OUTLINE_ROOM}
            p={FOCUS_OUTLINE_ROOM}
            flexWrap="wrap"
            gap="$1.5"
            overflow="hidden"
          >
            {tokenPairsInCurrentType.map((tokenPair, index) => {
              const top = pairTops[index];
              return (
                <RecentTokenPairChip
                  key={index}
                  tokenPair={tokenPair}
                  onPress={onSelectTokenPairs}
                  onLayout={(event) => onPairLayout(index, event)}
                  fillRow={index === 0}
                  unseen={
                    firstLineTop !== undefined &&
                    top !== undefined &&
                    top > firstLineTop + 1
                  }
                />
              );
            })}
          </XStack>
        </YStack>
      </YStack>
    </YStack>
  );
};

export default memo(SwapRecentTokenPairsGroup);
