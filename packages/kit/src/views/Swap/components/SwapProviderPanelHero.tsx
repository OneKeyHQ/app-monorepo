import { Fragment, memo } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Badge,
  Icon,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

const SWAP_PANEL_FEATURES = [
  {
    icon: 'Shield2CheckSolid',
    id: ETranslations.description_sim_swap_mev_protection,
  },
  {
    icon: 'SplitSolid',
    id: ETranslations.description_sim_swap_smart_routing,
  },
  {
    icon: 'HandCoinsSolid',
    id: ETranslations.description_sim_swap_high_liquidity,
  },
] as const;

const SWAP_PANEL_TITLE_IDS = [
  ETranslations.swap_provider_panel_title_line1,
  ETranslations.swap_provider_panel_title_line2,
] as const;

const SWAP_PANEL_BADGES = [
  { id: ETranslations.swap_provider_panel_badge_dexs, highlighted: true },
  { id: ETranslations.swap_provider_panel_badge_chains, highlighted: false },
] as const;

const compactStyles = StyleSheet.create({
  title: {
    fontSize: 24,
    fontWeight: '900',
    lineHeight: 30,
    letterSpacing: -0.4,
  },
});

const SwapPanelCompactBadge = ({
  highlighted,
  children,
}: {
  highlighted?: boolean;
  children: string;
}) => (
  <XStack
    px="$2.5"
    py="$1"
    borderRadius="$full"
    borderWidth={1}
    borderColor={highlighted ? '$borderSuccessSubdued' : '$borderSubdued'}
    bg={highlighted ? '$bgSuccessSubdued' : undefined}
    alignItems="center"
    gap="$2"
  >
    {highlighted ? (
      <Stack width={8} height={8} borderRadius="$full" bg="$iconSuccess" />
    ) : null}
    <SizableText
      color={highlighted ? '$textSuccess' : '$textSubdued'}
      fontSize={10}
      fontWeight="700"
      textTransform="uppercase"
      letterSpacing={0.8}
    >
      {children}
    </SizableText>
  </XStack>
);

// Beside the mobile swap form the panel is as tall as the form, which leaves no
// room for the sheets: the copy sits in two columns instead.
const SwapProviderPanelCompactHero = () => {
  const intl = useIntl();
  return (
    <Stack flex={1} justifyContent="center">
      <XStack
        overflow="hidden"
        px="$5"
        py="$5"
        gap="$4"
        justifyContent="space-between"
      >
        <YStack width="45%" gap="$9" mt="$2">
          <YStack>
            {SWAP_PANEL_TITLE_IDS.map((id) => (
              <SizableText
                key={id}
                color="$text"
                style={compactStyles.title}
                $platform-web={{
                  // @ts-ignore
                  WebkitTextStroke: '0.3px currentColor',
                }}
              >
                {intl.formatMessage({ id })}
              </SizableText>
            ))}
          </YStack>
          <XStack gap="$1.5" flexWrap="wrap" alignItems="center">
            {SWAP_PANEL_BADGES.map(({ id, highlighted }) => (
              <SwapPanelCompactBadge key={id} highlighted={highlighted}>
                {intl.formatMessage({ id })}
              </SwapPanelCompactBadge>
            ))}
          </XStack>
        </YStack>
        <YStack width="50%" justifyContent="center" gap="$6">
          {SWAP_PANEL_FEATURES.map(({ icon, id }, index) => (
            <Fragment key={id}>
              {index > 0 ? (
                <Stack
                  ml="$10"
                  height={0.5}
                  bg="$borderSubdued"
                  opacity={0.5}
                />
              ) : null}
              <XStack alignItems="center" gap="$3">
                <Icon
                  name={icon}
                  size="$7"
                  color="$iconSuccess"
                  flexShrink={0}
                />
                <SizableText flex={1} size="$headingSm" color="$text">
                  {intl.formatMessage({ id })}
                </SizableText>
              </XStack>
            </Fragment>
          ))}
        </YStack>
      </XStack>
    </Stack>
  );
};

// The official site's feature cards (onekey.so/download) set the look: the
// headline top left and product UI on sheets that run off the card's edge.
// Their color ground is left out: the sheets sit on the plain card.

// The panel's corner inside its 1px border.
const HERO_RADIUS = 23;
const HERO_QUOTE_CARD_WIDTH = 300;
// The quote list runs this far past the card's right and bottom edges.
const HERO_QUOTE_CARD_BLEED = 28;
// How much of the quote list stays above the features sheet: the best quote
// and the one under it.
const HERO_QUOTE_CARD_PEEK = 126;
// Sample amounts for the quote list, best first.
const HERO_QUOTE_AMOUNTS = [2601.34, 2598.1, 2594.87];
// The quote list is a backdrop for the features sheet, so its rows are
// faded: the best one less than the rest.
const HERO_QUOTE_OPACITY = { best: 0.5, rest: 0.28 } as const;
const HERO_QUOTE_AMOUNT_FORMAT = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
} as const;

const HERO_SHEET_SHADOW_WEB_STYLE = {
  boxShadow: '0px 8px 24px 0px rgba(0, 0, 0, 0.06)',
} as const;
const HERO_SHEET_SHADOW_NATIVE_STYLE = {
  shadowColor: 'rgba(0, 0, 0, 0.06)',
  shadowOffset: { width: 0, height: 8 },
  shadowOpacity: 1,
  shadowRadius: 24,
} as const;

const SwapPanelBadge = ({
  highlighted,
  children,
}: {
  highlighted?: boolean;
  children: string;
}) => (
  <XStack
    height="$6"
    px="$2.5"
    borderRadius="$full"
    borderWidth={1}
    borderColor={highlighted ? '$borderSuccessSubdued' : '$borderSubdued'}
    bg={highlighted ? '$bgSuccessSubdued' : undefined}
    alignItems="center"
    gap="$1.5"
  >
    {highlighted ? (
      <Stack
        width="$1.5"
        height="$1.5"
        borderRadius="$full"
        bg="$iconSuccess"
      />
    ) : null}
    <SizableText
      size="$bodySmMedium"
      color={highlighted ? '$textSuccess' : '$textSubdued'}
    >
      {children}
    </SizableText>
  </XStack>
);

// A picture of what the panel turns into: provider quotes side by side, the
// best one marked. Drawn like the real quote cards, with sample amounts.
const SwapPanelQuotePreview = () => {
  const intl = useIntl();
  return (
    <YStack
      position="absolute"
      top={0}
      right={-HERO_QUOTE_CARD_BLEED}
      bottom={-HERO_QUOTE_CARD_BLEED}
      width={HERO_QUOTE_CARD_WIDTH}
      p="$3.5"
      gap="$2"
      borderRadius="$6"
      borderWidth={1}
      borderColor="$borderSubdued"
      bg="$bg"
      pointerEvents="none"
      aria-hidden
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      $platform-web={HERO_SHEET_SHADOW_WEB_STYLE}
      style={HERO_SHEET_SHADOW_NATIVE_STYLE}
    >
      {HERO_QUOTE_AMOUNTS.map((amount, index) => {
        const best = index === 0;
        return (
          <XStack
            key={amount}
            alignItems="center"
            gap="$2.5"
            px="$3"
            py="$2.5"
            borderRadius="$4"
            borderWidth={1}
            borderColor={best ? '$borderSuccess' : '$neutral3'}
            opacity={best ? HERO_QUOTE_OPACITY.best : HERO_QUOTE_OPACITY.rest}
          >
            <Stack width="$7" height="$7" borderRadius="$full" bg="$neutral3" />
            <YStack flex={1} gap="$1">
              <SizableText size="$bodyLgMedium" numberOfLines={1}>
                {intl.formatNumber(amount, HERO_QUOTE_AMOUNT_FORMAT)}
              </SizableText>
              <Stack
                width="$14"
                height="$1.5"
                borderRadius="$full"
                bg="$neutral3"
              />
            </YStack>
            {best ? (
              <Badge badgeType="success">
                {intl.formatMessage({
                  id: ETranslations.provider_label_overall_best,
                })}
              </Badge>
            ) : null}
          </XStack>
        );
      })}
    </YStack>
  );
};

interface ISwapProviderPanelHeroProps {
  compact?: boolean;
}

// What the provider panel shows before there is anything to quote.
const SwapProviderPanelHero = ({ compact }: ISwapProviderPanelHeroProps) => {
  const intl = useIntl();
  if (compact) {
    return <SwapProviderPanelCompactHero />;
  }
  return (
    <YStack
      testID="swap-provider-panel-hero"
      flex={1}
      overflow="hidden"
      borderRadius={HERO_RADIUS}
    >
      <YStack px="$7" pt="$7">
        {SWAP_PANEL_TITLE_IDS.map((id) => (
          <SizableText key={id} size="$heading3xl">
            {intl.formatMessage({ id })}
          </SizableText>
        ))}
        <XStack mt="$3.5" gap="$1.5" flexWrap="wrap">
          {SWAP_PANEL_BADGES.map(({ id, highlighted }) => (
            <SwapPanelBadge key={id} highlighted={highlighted}>
              {intl.formatMessage({ id })}
            </SwapPanelBadge>
          ))}
        </XStack>
      </YStack>
      <YStack flex={1} mt="$5">
        <SwapPanelQuotePreview />
        {/* The features sheet lies over the quote list and runs off the
            card's bottom edge; it grows with its copy. */}
        <YStack
          flex={1}
          alignSelf="flex-start"
          width="70%"
          minWidth={290}
          mt={HERO_QUOTE_CARD_PEEK}
          ml="$7"
          px="$5"
          pt="$2.5"
          pb="$4"
          borderTopLeftRadius="$6"
          borderTopRightRadius="$6"
          borderWidth={1}
          borderBottomWidth={0}
          borderColor="$borderSubdued"
          bg="$bg"
          $platform-web={HERO_SHEET_SHADOW_WEB_STYLE}
          style={HERO_SHEET_SHADOW_NATIVE_STYLE}
        >
          <Stack
            alignSelf="center"
            width="$9"
            height="$1"
            mb="$1"
            borderRadius="$full"
            bg="$neutral5"
          />
          {SWAP_PANEL_FEATURES.map(({ icon, id }, index) => (
            <XStack
              key={id}
              alignItems="center"
              gap="$3"
              py="$2.5"
              borderTopWidth={index > 0 ? 1 : 0}
              borderTopColor="$neutral3"
            >
              <Stack
                width="$8"
                height="$8"
                borderRadius="$full"
                bg="$bgSuccess"
                alignItems="center"
                justifyContent="center"
              >
                <Icon name={icon} size="$4.5" color="$iconSuccess" />
              </Stack>
              <SizableText flex={1} size="$bodyMdMedium">
                {intl.formatMessage({ id })}
              </SizableText>
            </XStack>
          ))}
        </YStack>
      </YStack>
    </YStack>
  );
};

export default memo(SwapProviderPanelHero);
