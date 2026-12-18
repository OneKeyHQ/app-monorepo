import { useMemo, useState } from 'react';

import { BigNumber } from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  type ColorTokens,
  Divider,
  Icon,
  Image,
  LottieView,
  NumberSizeableText,
  SizableText,
  Stack,
  XStack,
} from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY_TRANSFORM,
  ANIMATE_ONLY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import SwapRefreshButton from './SwapRefreshButton';

interface ISwapQuoteResultRateProps {
  rate?: string;
  isBest?: boolean;
  showBestBadge?: boolean;
  customSlippageValue?: string;
  customSlippageTextColor?: ColorTokens;
  customSlippageIconColor?: ColorTokens;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  providerIcon?: string;
  providerName?: string;
  quoting?: boolean;
  isLoading?: boolean;
  showLoadingText?: boolean;
  showNoProvider?: boolean;
  canOpenResult?: boolean;
  fixedReverse?: boolean;
  refreshAction?: (manual?: boolean) => void;
  openResult?: boolean;
}
const SwapQuoteResultRate = ({
  rate,
  isBest,
  showBestBadge = true,
  customSlippageValue,
  customSlippageTextColor = '$textSubdued',
  customSlippageIconColor = '$iconSubdued',
  quoting,
  fromToken,
  toToken,
  providerIcon,
  isLoading,
  showLoadingText = true,
  showNoProvider,
  canOpenResult,
  fixedReverse,
  openResult,
  refreshAction,
}: ISwapQuoteResultRateProps) => {
  const intl = useIntl();
  const [userReversed, setUserReversed] = useState(false);
  const isReverse = fixedReverse ?? userReversed;
  const shouldUseInlineSlippageLayout = Boolean(customSlippageValue);
  const rateIsExit = useMemo(() => {
    const rateBN = new BigNumber(rate ?? 0);
    return !rateBN.isZero();
  }, [rate]);
  const rateContent = useMemo(() => {
    if (showNoProvider || !fromToken || !toToken) {
      return (
        <SizableText size="$bodyMdMedium" flexShrink={1} minWidth={0}>
          {intl.formatMessage({
            id: ETranslations.swap_page_provider_provider_insufficient_liquidity,
          })}
        </SizableText>
      );
    }
    if (!rateIsExit) {
      return (
        <SizableText ml="$1" size="$bodyMd" flexShrink={1} minWidth={0}>
          {intl.formatMessage({
            id: ETranslations.swap_page_provider_rate_unavailable,
          })}
        </SizableText>
      );
    }
    const rateBN = new BigNumber(rate ?? 0);
    return (
      <XStack
        gap="$2"
        alignItems="center"
        flex={shouldUseInlineSlippageLayout ? 1 : undefined}
        flexBasis={shouldUseInlineSlippageLayout ? 0 : undefined}
        minWidth={shouldUseInlineSlippageLayout ? 0 : undefined}
        hoverStyle={fixedReverse === undefined ? { opacity: 0.5 } : undefined}
        onPress={
          fixedReverse === undefined
            ? (event) => {
                event.stopPropagation();
                setUserReversed(!userReversed);
              }
            : undefined
        }
        cursor={
          !platformEnv.isNative && fixedReverse === undefined
            ? 'pointer'
            : undefined
        }
      >
        <SizableText
          size="$bodyMd"
          flex={shouldUseInlineSlippageLayout ? 1 : undefined}
          flexBasis={shouldUseInlineSlippageLayout ? 0 : undefined}
          minWidth={shouldUseInlineSlippageLayout ? 0 : undefined}
          maxWidth={shouldUseInlineSlippageLayout ? undefined : 240}
          $gtMd={shouldUseInlineSlippageLayout ? undefined : { maxWidth: 240 }}
          textAlign={shouldUseInlineSlippageLayout ? undefined : 'right'}
        >
          {`1 ${
            isReverse ? (toToken?.symbol ?? '-') : (fromToken?.symbol ?? '-')
          } = `}
          <NumberSizeableText
            size="$bodyMd"
            formatter={rateBN.gte(1_000_000) ? 'marketCap' : 'balance'}
          >
            {isReverse
              ? new BigNumber(1).div(rateBN).toFixed()
              : rateBN.toFixed()}
          </NumberSizeableText>
          <SizableText size="$bodyMd">
            {` ${isReverse ? fromToken.symbol : toToken.symbol}`}
          </SizableText>
        </SizableText>
      </XStack>
    );
  }, [
    fromToken,
    fixedReverse,
    intl,
    isReverse,
    rate,
    rateIsExit,
    showNoProvider,
    toToken,
    userReversed,
    shouldUseInlineSlippageLayout,
  ]);
  return (
    <XStack
      // The two layouts put different flex props on the same views, and on
      // native a prop that goes back to undefined is not always cleared:
      // switching the slippage mode in place left the rate text over the
      // refresh icon. A key per layout mounts fresh views instead.
      key={shouldUseInlineSlippageLayout ? 'inline-slippage' : 'default'}
      alignItems="center"
      gap={shouldUseInlineSlippageLayout ? '$2' : '$5'}
      width={shouldUseInlineSlippageLayout ? '100%' : undefined}
    >
      {isLoading ? (
        showLoadingText && (
          <XStack gap="$2">
            <SizableText size="$bodyMd" color="$text">
              {intl.formatMessage({
                id: ETranslations.swap_loading_content,
              })}
            </SizableText>
          </XStack>
        )
      ) : (
        <XStack
          gap="$1"
          alignItems="center"
          flexGrow={shouldUseInlineSlippageLayout ? 1 : undefined}
          flexShrink={shouldUseInlineSlippageLayout ? 1 : undefined}
          flexBasis={shouldUseInlineSlippageLayout ? 0 : undefined}
          minWidth={shouldUseInlineSlippageLayout ? 0 : undefined}
        >
          {refreshAction ? (
            <Stack flexShrink={0}>
              <SwapRefreshButton refreshAction={refreshAction} />
            </Stack>
          ) : null}
          {rateContent}
        </XStack>
      )}

      <XStack
        alignItems="center"
        userSelect="none"
        gap="$1"
        flex={
          shouldUseInlineSlippageLayout || (isLoading && !showLoadingText)
            ? undefined
            : 1
        }
        flexShrink={shouldUseInlineSlippageLayout ? 0 : undefined}
      >
        {!providerIcon ||
        !fromToken ||
        !toToken ||
        !canOpenResult ||
        quoting ? null : (
          <XStack
            alignItems="center"
            gap={shouldUseInlineSlippageLayout ? '$2' : undefined}
            flex={shouldUseInlineSlippageLayout ? undefined : 1}
            flexShrink={shouldUseInlineSlippageLayout ? 0 : undefined}
            justifyContent={
              shouldUseInlineSlippageLayout ? undefined : 'flex-end'
            }
            transition="popoverQuick"
            animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
            y={openResult ? '$1' : '$0'}
            opacity={openResult ? 0 : 1}
          >
            {isBest && showBestBadge ? (
              <Badge
                badgeSize="sm"
                badgeType="success"
                marginRight={shouldUseInlineSlippageLayout ? undefined : '$2'}
              >
                {intl.formatMessage({
                  id: ETranslations.global_best,
                })}
              </Badge>
            ) : null}
            {customSlippageValue ? (
              <>
                <XStack gap="$1" alignItems="center" flexShrink={0}>
                  <Icon
                    name="SliderVerOutline"
                    size="$5"
                    color={customSlippageIconColor}
                  />
                  <SizableText
                    size="$bodyMdMedium"
                    color={customSlippageTextColor}
                    flexShrink={0}
                    numberOfLines={1}
                  >
                    {customSlippageValue}
                  </SizableText>
                </XStack>
                <Divider vertical h="$5" borderColor="$border" flexShrink={0} />
              </>
            ) : null}
            <Stack position="relative" w="$5" h="$5">
              <Image
                source={{ uri: providerIcon }}
                w="$5"
                h="$5"
                borderRadius="$1"
              />
              <Stack
                position="absolute"
                top={0}
                left={0}
                right={0}
                bottom={0}
                borderRadius="$1"
                borderWidth="$px"
                borderColor="$borderSubdued"
                pointerEvents="none"
              />
            </Stack>
          </XStack>
        )}
        {!quoting && canOpenResult ? (
          <Stack
            transition="popoverQuick"
            animateOnly={ANIMATE_ONLY_TRANSFORM}
            rotate={openResult ? '180deg' : '0deg'}
          >
            <Icon
              name="ChevronDownSmallOutline"
              color={openResult ? '$iconActive' : '$iconSubdued'}
              size="$5"
            />
          </Stack>
        ) : (
          <XStack
            justifyContent="flex-end"
            flex={shouldUseInlineSlippageLayout ? undefined : 1}
            flexShrink={shouldUseInlineSlippageLayout ? 0 : undefined}
          >
            {quoting ? (
              <LottieView
                source={require('@onekeyhq/kit/assets/animations/swap_loading.json')}
                autoPlay
                loop
                style={{
                  width: 48,
                  height: 20,
                }}
              />
            ) : null}
            {canOpenResult ? (
              <Stack
                transition="popoverQuick"
                animateOnly={ANIMATE_ONLY_TRANSFORM}
                rotate={openResult ? '180deg' : '0deg'}
              >
                <Icon
                  name="ChevronDownSmallOutline"
                  color={openResult ? '$iconActive' : '$iconSubdued'}
                  size="$5"
                />
              </Stack>
            ) : null}
          </XStack>
        )}
      </XStack>
    </XStack>
  );
};
export default SwapQuoteResultRate;
