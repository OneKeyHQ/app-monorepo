import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { Platform } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import {
  HeightTransition,
  Icon,
  Image,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  Tooltip,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type { IColorTokens } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { NetworkAvatarBase } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowReserveSide } from '@onekeyhq/shared/src/routes';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { getBorrowMarketLabel } from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { ProtocolImage } from '../../../Staking/components/ProtocolDisplayShared';
import { EarnAccountMarketsError } from '../../components/desktopHome/EarnAccountMarketsError';
import { ANIMATE_ONLY_BG_COLOR } from '../../components/desktopHome/earnDesktopColorEase';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import {
  EARN_PICK_ROW_GAP,
  EarnPickCheck,
  EarnProtocolLogo,
  useEarnPickRow,
} from '../../components/desktopHome/EarnDesktopPickRow';
import {
  EarnDesktopSurfaceProvider,
  buildKeyboardPressProps,
} from '../../components/desktopHome/earnDesktopPressable';
import { EarnHeaderNetworkMenu } from '../../components/desktopHome/EarnHeaderNetworkMenu';
import {
  EarnHeaderPickArrow,
  EarnHeaderPickCell,
  EarnHeaderPickRow,
} from '../../components/desktopHome/EarnHeaderPick';
import { EarnEmptyPlaceholder } from '../../components/EarnListEmptyState';
import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
} from '../../hooks/useEarnLayout';
import { getEarnAssetClassLabel } from '../EarnAssetSelect/earnAssetClassLabel';
import { EarnAssetLogos } from '../EarnAssetSelect/EarnAssetLogos';
import { sortAssetSelectTokens } from '../EarnAssetSelect/earnAssetSelect.utils';
import { warmSwapNetworkParents } from '../EarnAssetSelect/earnAssetSelectNetworkParents';
import {
  ACCOUNT_WARNING_LIGHT,
  OfferMark,
} from '../EarnRouter/EarnOfferOptionCard';

import { useLoanToneColors } from './loanToneColors';

import type {
  ILoanPayPath,
  ILoanRoute,
  ILoanRouteBlock,
  ILoanRouteFacts,
  ILoanRouteMetrics,
} from './loanRouter.utils';
import type { IEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import type {
  IEarnAssetPick,
  IEarnAssetSelectNetwork,
  IEarnAssetSelectPurpose,
  IEarnAssetSelectToken,
} from '../EarnAssetSelect/earnAssetSelect.utils';

export const formatLoanPercent = (value?: number) =>
  value === undefined || !Number.isFinite(value)
    ? '–'
    : `${new BigNumber(value).toFixed(2)}%`;

// "73.00", "76.61": every LTV on the page to two places, as the details page
// writes a market's
export const formatLoanLtvNumber = (fraction: number) =>
  new BigNumber(fraction * 100).toFixed(2);
export const formatLoanLtv = (fraction: number) =>
  `${formatLoanLtvNumber(fraction)}%`;

// The market doesn't lend the token to the account at all: no limit applies
export const isLendingClosed = (block?: ILoanRouteBlock) =>
  block?.kind === 'account' || block?.kind === 'borrowable';

export const formatLoanFiat = (value: number, currency: string) =>
  numberFormat(String(value), {
    formatter: 'value',
    formatterOptions: { currency },
  });

// A cost, however small; what float sums leave around zero is nothing
export const isLoanLoss = (value?: number) =>
  value !== undefined && value < -1e-9;

// A plan whose collateral earns more than the loan costs: its Net APY in
// green; a loss stays in the text color, the normal cost of a loan, and red
// is left for what is at risk (12-08)
export const isLoanGain = (value?: number) =>
  value !== undefined && value > 1e-9;

// "-$0.04", "-< $0.01": what a plan makes a year where no rate holds
export const formatLoanNet = (value: number, currency: string) => {
  const amount = formatLoanFiat(Math.abs(value), currency);
  return isLoanLoss(value) ? `-${amount}` : amount;
};

const formatCompactFiat = (value: number, currency: string) =>
  numberFormat(String(value), {
    formatter: 'marketCap',
    formatterOptions: { currency },
  });

export function getLoanBlockText({
  block,
  route,
  currency,
  earnCopy,
  intl,
  canCreateAddress,
}: {
  block: ILoanRouteBlock;
  route: ILoanRoute;
  currency: string;
  earnCopy: Pick<
    IEarnDesktopHomeCopy,
    | 'loanNoAccount'
    | 'loanNotLent'
    | 'loanLiquidity'
    | 'loanMaxLtv'
    | 'loanDataUnavailable'
  >;
  intl: ReturnType<typeof useIntl>;
  canCreateAddress: boolean;
}) {
  switch (block.kind) {
    case 'account':
      return canCreateAddress
        ? intl.formatMessage({ id: ETranslations.wallet_no_address_desc })
        : earnCopy.loanNoAccount(route.market.network.name);
    case 'borrowable':
      return earnCopy.loanNotLent(route.borrow.symbol, block.eModeLabel);
    case 'collateralOff':
      return intl.formatMessage({
        id: ETranslations.defi_enable_as_collateral__title,
      });
    case 'dataUnavailable':
      return earnCopy.loanDataUnavailable;
    case 'liquidity':
      return earnCopy.loanLiquidity(
        formatCompactFiat(block.liquidity, currency),
      );
    case 'maxLtv':
      return earnCopy.loanMaxLtv(
        formatLoanLtv(block.maxLtv),
        block.ltv === undefined ? undefined : formatLoanLtv(block.ltv),
      );
    default:
      return '';
  }
}

// ---------- The markets ----------

export type ILoanRouteItem = {
  route: ILoanRoute;
  facts?: ILoanRouteFacts;
  metrics: ILoanRouteMetrics;
  // A kind of token on a side: the card names its own pair
  pairLabel?: string;
  // Pay with doesn't pay with this collateral there: a swap buys it first,
  // or a bridge brings it from another network
  payPath?: Exclude<ILoanPayPath, 'direct'>;
  // The market can't take the plan as typed, so it can't be picked. Without
  // it, any reason the market has stops it
  isBlocked?: boolean;
};

// A reserve page of the picked market: its supplied token's or its loan's
export type ILoanReserveSide = IBorrowReserveSide;

/**
 * The route the check goes to unpicked: the best one Pay with pays directly
 * (the wallet's largest holding of the collateral is there), else the best
 * one that lends the pair, then one that takes a supply alone. Given a
 * market, only that market's routes (a reserve page's Borrow, P293)
 */
export function pickUsableLoanItem<T extends ILoanRouteItem>(
  items: T[],
  {
    paysDirectly,
    stopsPlan,
    marketKey,
  }: {
    paysDirectly: (item: T) => boolean;
    stopsPlan: (block?: ILoanRouteBlock) => boolean;
    marketKey?: string;
  },
): T | undefined {
  const list = marketKey
    ? items.filter(
        (item) => buildBorrowMarketKey(item.route.market) === marketKey,
      )
    : items;
  return (
    list.find((item) => !item.metrics.block && paysDirectly(item)) ??
    list.find((item) => !item.metrics.block) ??
    list.find((item) => !stopsPlan(item.metrics.block) && paysDirectly(item)) ??
    list.find((item) => !stopsPlan(item.metrics.block))
  );
}

// Under the market's name, past its logo and 12 px: the desktop's logo is 32,
// as in every list there, the phone's 36
const FIGURES_INDENT = { desktop: 44, phone: 48 } as const;
// Past the pair's two logos instead, comparing a kind of token
const PAIR_FIGURES_INDENT = { desktop: 66, phone: 70 } as const;
const CHECK_SIZE = '$6';
// The line under the figures that says why a market can't take the loan,
// and the card's gap above it
const REASON_LINE_HEIGHT = 16;
const CARD_GAP = 12;
const FADE_IN = { opacity: 0 } as const;
// Cards that change places slide there, on the app's smooth curve
const SLIDE_MS = 220;
const SLIDE_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const REASON_LINE_TRANSITION = ['smooth', { duration: 200 }] as [
  'smooth',
  { duration: number },
];
// The web driver writes animateOnly keys into the CSS transition as they
// are, where only the hyphenated name works; native takes the style key
const ANIMATE_ONLY_HEIGHT_MARGIN = Platform.select({
  web: ['height', 'margin-top'],
  default: ['height', 'marginTop'],
});
const ANIMATE_ONLY_BG_OPACITY = [...ANIMATE_ONLY_BG_COLOR, 'opacity'];

type ICardPlace = { top: number; color: string };

// Where each card shows in their list (the cards' parent), a slide under way
// included, and the color it shows
const readCardPlaces = (nodes: Map<string, HTMLElement>) => {
  const places = new Map<string, ICardPlace>();
  const list = [...nodes.values()][0]?.parentElement;
  if (!list) {
    return places;
  }
  const listTop = list.getBoundingClientRect().top;
  nodes.forEach((node, key) => {
    places.set(key, {
      top: node.getBoundingClientRect().top - listTop,
      color: getComputedStyle(node).backgroundColor,
    });
  });
  return places;
};

const colorChannels = (color: string) =>
  (color.match(/[\d.]+/g) ?? []).map(Number);

// The picked card's color is see-through, and a card rising passes over the
// others: it slides in its colors laid over what is under the list, from
// the one it showed to the one it ends on, in place of its own ease
function solidSlideColors(
  node: HTMLElement,
  shownColor: string,
): [string, string] | undefined {
  let under = node.parentElement;
  while (
    under &&
    (colorChannels(getComputedStyle(under).backgroundColor)[3] ?? 1) < 1
  ) {
    under = under.parentElement;
  }
  if (!under) {
    return undefined;
  }
  const [underR, underG, underB] = colorChannels(
    getComputedStyle(under).backgroundColor,
  );
  const solid = (color: string) => {
    const [r, g, b, alpha = 1] = colorChannels(color);
    const mix = (top: number, bottom: number) =>
      Math.round(top * alpha + bottom * (1 - alpha));
    return `rgb(${mix(r, underR)}, ${mix(g, underG)}, ${mix(b, underB)})`;
  };
  const { transition } = node.style;
  node.style.transition = 'none';
  const endColor = getComputedStyle(node).backgroundColor;
  node.style.transition = transition;
  return [solid(shownColor), solid(endColor)];
}

const netApyColor = (value?: number): IColorTokens | undefined =>
  isLoanGain(value) ? '$textSuccess' : undefined;

// Comparing pairs across a kind of token, the pair leads: the collateral's
// logo and the borrowed token's, overlapped as the app's token groups are,
// the market's on them where a network's would be, as the deposit modal
// puts the protocol's on a token
function PairOnMarketImage({
  route,
  ringColor,
  hoverRingColor,
}: {
  route: ILoanRoute;
  ringColor: IColorTokens;
  hoverRingColor?: IColorTokens;
}) {
  const isDesktopDesign = useIsEarnDesktopDesign();
  return (
    <Stack
      position="relative"
      flexShrink={0}
      // The rings stand outside the row's own edge, so the logos and the name
      // line up with the rows of one logo
      m={isDesktopDesign ? '$-0.5' : undefined}
    >
      <EarnAssetLogos
        logos={[route.collateral.logoURI ?? '', route.borrow.logoURI ?? '']}
        size="md"
        ringColor={ringColor}
        groupHoverRingColor={hoverRingColor}
      />
      {route.market.logoURI ? (
        <Stack
          position="absolute"
          bottom={-2}
          right={-2}
          // A 1 px ring of the page's color around the network logo: a stroke,
          // not spacing
          p={1}
          bg="$bgApp"
          borderRadius="$1.5"
        >
          <Image
            w="$4"
            h="$4"
            borderRadius="$1"
            source={{ uri: route.market.logoURI }}
          />
        </Stack>
      ) : null}
    </Stack>
  );
}

// The market's logo and name, its network and what comes before the supply
// as marks; the phone panel's market card leads with it too
export function LoanMarketCell({
  route,
  pairLabel,
  payPath,
  ringColor,
  hoverRingColor,
}: {
  route: ILoanRoute;
  pairLabel?: string;
  payPath?: Exclude<ILoanPayPath, 'direct'>;
  // The card's color around the pair's logos, and as it is hovered
  ringColor: IColorTokens;
  hoverRingColor?: IColorTokens;
}) {
  const intl = useIntl();
  const isDesktopDesign = useIsEarnDesktopDesign();
  // On the desktop the market's logo carries its network, as in every list
  // there; a pair's logos have the market on their corner, so the network
  // stays after the name
  const isNetworkOnLogo = isDesktopDesign && !pairLabel;
  let logo = <ProtocolImage logoURI={route.market.logoURI} />;
  if (pairLabel) {
    logo = (
      <PairOnMarketImage
        route={route}
        ringColor={ringColor}
        hoverRingColor={hoverRingColor}
      />
    );
  } else if (isNetworkOnLogo) {
    logo = (
      <EarnProtocolLogo
        logoURI={route.market.logoURI}
        networkId={route.market.networkId}
        networkName={route.market.network.name}
      />
    );
  }
  return (
    <XStack ai="center" gap="$3" minWidth={0} flex={1}>
      {logo}
      <YStack flex={1} minWidth={0}>
        {/* The market, then its network and what comes before the supply
            (a swap, a bridge) as marks, as on the Earn window's cards */}
        <XStack ai="center" columnGap="$2" minWidth={0} flexWrap="wrap">
          <SizableText
            size="$bodyLgMedium"
            numberOfLines={1}
            flexShrink={1}
            minWidth={0}
          >
            {route.marketLabel}
          </SizableText>
          <XStack ai="center" gap="$1" flexShrink={0}>
            {isNetworkOnLogo ? null : (
              <OfferMark
                label={route.market.network.name}
                imageUri={route.market.network.logoURI}
              />
            )}
            {payPath ? (
              <OfferMark
                testID={`earn-loan-route-${payPath}-${route.key}`}
                label={intl.formatMessage({
                  id:
                    payPath === 'bridge'
                      ? ETranslations.swap_page_bridge
                      : ETranslations.global_swap,
                })}
                icon={
                  payPath === 'bridge' ? 'BridgeOutline' : 'SwitchHorOutline'
                }
                tone="info"
              />
            ) : null}
          </XStack>
        </XStack>
        {/* The pair is what tells a kind's cards apart */}
        {pairLabel ? (
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {pairLabel}
          </SizableText>
        ) : null}
      </YStack>
    </XStack>
  );
}

function RouteCheck({
  isSelected,
  isBlocked,
  isWaiting,
}: {
  isSelected: boolean;
  isBlocked: boolean;
  isWaiting: boolean;
}) {
  if (isBlocked) {
    return <Stack w={CHECK_SIZE} h={CHECK_SIZE} flexShrink={0} />;
  }
  if (isWaiting) {
    return (
      <Stack
        w={CHECK_SIZE}
        h={CHECK_SIZE}
        ai="center"
        jc="center"
        flexShrink={0}
      >
        <Skeleton w="$5" h="$5" borderRadius="$full" />
      </Stack>
    );
  }
  return (
    <Icon
      name={isSelected ? 'CheckRadioSolid' : 'CirclePlaceholderOnOutline'}
      color={isSelected ? '$icon' : '$iconSubdued'}
      size={CHECK_SIZE}
      flexShrink={0}
    />
  );
}

// The desktop's rows keep their figures in thirds, two of them where the
// limit is left out; the phone's cards share their width among them
const DESKTOP_ROW_PADDING = { px: '$3', pt: '$4', pb: '$3' } as const;
const FIGURE_COLUMN = {
  // A name cut short in a long language keeps off the next one
  desktop: { w: '33.33%', pr: '$0.5' },
  phone: { flex: 1 },
} as const;

// A figure the table had a column for, its name over it.
function RouteFigure({
  label,
  value,
  color,
  isLoading,
}: {
  label: string;
  value: string;
  color?: IColorTokens;
  isLoading?: boolean;
}) {
  const isDesktopDesign = useIsEarnDesktopDesign();
  return (
    <YStack
      {...FIGURE_COLUMN[isDesktopDesign ? 'desktop' : 'phone']}
      minWidth={0}
    >
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {label}
      </SizableText>
      {isLoading ? (
        <Stack h="$5" jc="center">
          <Skeleton w="$12" h="$3" />
        </Stack>
      ) : (
        <SizableText size="$bodyMd" color={color} numberOfLines={1}>
          {value}
        </SizableText>
      )}
    </YStack>
  );
}

// Why the market can't take the loan, under its figures, the market's
// liquidity among the reasons. Until every market's figures are in, a
// line's room is kept, so a card that turns out not to take the loan doesn't
// grow; the room of one that can closes, and a reason that comes later (an
// amount past its liquidity) opens
function RouteReasonLine({
  text,
  color,
  isReserved,
  indent,
  testID,
}: {
  text?: string;
  color?: string;
  isReserved: boolean;
  // Under the market's name
  indent: number;
  testID: string;
}) {
  const noteColor = useLoanToneColors().note;
  const reduceMotion = useReducedMotion();
  const [textHeight, setTextHeight] = useState(REASON_LINE_HEIGHT);
  let height = 0;
  if (text) {
    height = textHeight;
  } else if (isReserved) {
    height = REASON_LINE_HEIGHT;
  }
  return (
    <YStack
      height={height}
      // Without a line, the card's gap above it goes too
      mt={height ? 0 : -CARD_GAP}
      overflow="hidden"
      transition={reduceMotion ? undefined : REASON_LINE_TRANSITION}
      animateOnly={ANIMATE_ONLY_HEIGHT_MARGIN}
    >
      {text ? (
        <YStack
          position="absolute"
          top={0}
          left={0}
          right={0}
          onLayout={(event) =>
            setTextHeight(Math.ceil(event.nativeEvent.layout.height))
          }
        >
          <SizableText
            size="$bodySm"
            style={{ color: color ?? noteColor }}
            pl={indent}
            testID={testID}
            transition={reduceMotion ? undefined : 'quick'}
            animateOnly={ANIMATE_ONLY_OPACITY}
            enterStyle={reduceMotion ? undefined : FADE_IN}
          >
            {text}
          </SizableText>
        </YStack>
      ) : null}
    </YStack>
  );
}

// A card as it shows while the markets load: the logo, name and network,
// the result, the three figures and the reason line's room, so the cards
// that come take the place it held
function RouteRowSkeleton() {
  const isDesktopDesign = useIsEarnDesktopDesign();
  if (isDesktopDesign) {
    return (
      <YStack gap="$3" {...DESKTOP_ROW_PADDING} aria-hidden>
        <XStack h="$9" ai="center" gap="$3">
          <Skeleton w={32} h={32} radius={8} />
          <Stack flex={1} minWidth={0}>
            <Skeleton w={96} h={12} radius={6} />
          </Stack>
          <Skeleton w={56} h={12} radius={6} />
          <EarnPickCheck isPicked={false} />
        </XStack>
        <XStack pl={FIGURES_INDENT.desktop}>
          {[0, 1, 2].map((index) => (
            <YStack
              key={index}
              {...FIGURE_COLUMN.desktop}
              h={36}
              gap="$2"
              pt="$1"
            >
              <Skeleton w={56} h={8} radius={6} />
              <Skeleton w={48} h={10} radius={6} />
            </YStack>
          ))}
        </XStack>
      </YStack>
    );
  }
  // The card it stands in for has one shape at every width
  if (isEarnDesktopDesignPlatform()) {
    return (
      <YStack
        gap="$3"
        px="$4"
        py="$4"
        bg="$bgSubdued"
        borderRadius="$3"
        borderCurve="continuous"
        aria-hidden
      >
        <XStack h={42} ai="center" gap="$3">
          <Skeleton w={36} h={36} radius={8} />
          <YStack flex={1} minWidth={0} gap="$3">
            <Skeleton w={96} h={12} radius={6} />
            <Skeleton w={56} h={8} radius={6} />
          </YStack>
          <YStack ai="flex-end" gap="$3">
            <Skeleton w={56} h={12} radius={6} />
            <Skeleton w={48} h={8} radius={6} />
          </YStack>
          <Stack w={CHECK_SIZE} h={CHECK_SIZE} flexShrink={0} />
        </XStack>
        <XStack pl={FIGURES_INDENT.phone} pr="$9" gap="$3">
          {[0, 1, 2].map((index) => (
            <YStack key={index} flex={1} minWidth={0} gap="$2" pt="$1">
              <Skeleton w={56} h={8} radius={6} />
              <Skeleton w={48} h={10} radius={6} />
            </YStack>
          ))}
        </XStack>
        {/* The reason line's room, where the card has the line (P) */}
        <Stack h={REASON_LINE_HEIGHT} />
      </YStack>
    );
  }
  return (
    <YStack
      gap="$3"
      px="$4"
      // As the card: its 12 px and its 1 px border
      py={13}
      bg="$bgSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      aria-hidden
    >
      <XStack ai="center" gap="$3">
        <XStack ai="center" gap="$3" flex={1} minWidth={0}>
          <Skeleton w="$9" h="$9" borderRadius="$2" />
          <YStack>
            <Skeleton.BodyLg w={96} />
            <Skeleton.BodySm w={56} />
          </YStack>
        </XStack>
        <YStack ai="flex-end">
          <Skeleton.BodyLg w={56} />
          <Skeleton.BodySm w={48} />
        </YStack>
        <Stack w={CHECK_SIZE} h={CHECK_SIZE} flexShrink={0} />
      </XStack>
      <XStack pl={FIGURES_INDENT.phone} pr="$9" gap="$3">
        {[0, 1, 2].map((index) => (
          <YStack key={index} flex={1} minWidth={0}>
            <Skeleton.BodySm w={56} />
            <Skeleton.BodyMd w={48} />
          </YStack>
        ))}
      </XStack>
      <Stack h={REASON_LINE_HEIGHT} />
    </YStack>
  );
}

// A market whose reserves didn't load keeps a card among the markets
// (GLOBAL-08): its logo, name and network over grey figures, what failed and
// Retry, which reads every market that failed again. Nothing in it moves
// until Retry is pressed
function RouteRowFailed({
  market,
  onRetry,
}: {
  market: IBorrowMarketItem;
  onRetry: () => Promise<void>;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const isDesktopPlatform = isEarnDesktopDesignPlatform();
  const isDesktopDesign = useIsEarnDesktopDesign();
  // The color of a row at rest, for the ring of its logo
  const { surface } = useEarnPickRow({});
  const indent = FIGURES_INDENT[isDesktopDesign ? 'desktop' : 'phone'];
  const look = isDesktopDesign
    ? DESKTOP_ROW_PADDING
    : ({
        px: '$4',
        // As the card: the D card's 16 px, the P card's 12 px and its border
        py: isDesktopPlatform ? '$4' : 13,
        bg: '$bgSubdued',
      } as const);
  return (
    <YStack
      testID={`earn-loan-route-failed-${buildBorrowMarketKey(market)}`}
      gap="$3"
      {...look}
      borderRadius="$3"
      borderCurve="continuous"
    >
      <XStack ai="center" gap="$3" minHeight={isDesktopDesign ? '$9' : 42}>
        <XStack ai="center" gap="$3" minWidth={0} flex={1}>
          {isDesktopDesign ? (
            <EarnDesktopSurfaceProvider value={surface}>
              <EarnProtocolLogo
                logoURI={market.logoURI}
                networkId={market.networkId}
                networkName={market.network.name}
              />
            </EarnDesktopSurfaceProvider>
          ) : (
            <ProtocolImage logoURI={market.logoURI} />
          )}
          <XStack
            ai="center"
            columnGap="$2"
            minWidth={0}
            flex={1}
            flexWrap="wrap"
          >
            <SizableText
              size="$bodyLgMedium"
              numberOfLines={1}
              flexShrink={1}
              minWidth={0}
            >
              {getBorrowMarketLabel(market)}
            </SizableText>
            {isDesktopDesign ? null : (
              <OfferMark
                label={market.network.name}
                imageUri={market.network.logoURI}
              />
            )}
          </XStack>
        </XStack>
        <YStack ai="flex-end" gap="$2" aria-hidden>
          <EarnEmptyPlaceholder width={56} />
          <EarnEmptyPlaceholder width={48} height={8} />
        </YStack>
        {isDesktopDesign ? (
          <EarnPickCheck isPicked={false} />
        ) : (
          <Stack w={CHECK_SIZE} h={CHECK_SIZE} flexShrink={0} />
        )}
      </XStack>
      <XStack
        pl={indent}
        pr={isDesktopDesign ? undefined : '$9'}
        gap={isDesktopDesign ? undefined : '$3'}
        aria-hidden
      >
        {[0, 1, 2].map((index) => (
          <YStack
            key={index}
            {...FIGURE_COLUMN[isDesktopDesign ? 'desktop' : 'phone']}
            minWidth={0}
            gap="$2"
            pt="$1"
          >
            <EarnEmptyPlaceholder width={56} height={8} />
            <EarnEmptyPlaceholder width={48} height={10} />
          </YStack>
        ))}
      </XStack>
      <YStack pl={indent}>
        <EarnAccountMarketsError
          testID="earn-loan-router-reserves-retry"
          title={earnCopy.loadFailed}
          onRetry={onRetry}
        />
      </YStack>
    </YStack>
  );
}

// The picked card's links fold out under its figures as fast as its reason
// line does
const RESERVE_LINKS_MS = 200;

// A way from the picked market to one of its reserve pages, under its
// figures. It doesn't pick the card it sits in
function ReserveLink({
  testID,
  token,
  marketLabel,
  isShown,
  onPress,
}: {
  testID: string;
  token: { symbol: string; logoURI: string };
  marketLabel: string;
  // Folded away, it takes no focus
  isShown: boolean;
  onPress: () => void;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  return (
    <XStack
      testID={testID}
      role="link"
      aria-label={earnCopy.loanAssetOn(token.symbol, marketLabel)}
      alignSelf="flex-start"
      maxWidth="100%"
      ai="center"
      gap="$2"
      h="$6"
      // The logo keeps the figures' edge; the pressed fill reaches past it
      mx="$-2"
      px="$2"
      borderRadius="$2"
      borderCurve="continuous"
      userSelect="none"
      cursor="pointer"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      onPress={(event: { stopPropagation: () => void }) => {
        event.stopPropagation();
        onPress();
      }}
      {...buildKeyboardPressProps(isShown ? onPress : undefined, 2)}
    >
      <Token size="xs" tokenImageUri={token.logoURI} />
      {/* The card names the market: the token alone here */}
      <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
        {token.symbol}
      </SizableText>
      <Icon
        name="ChevronRightSmallOutline"
        size="$4"
        color="$iconSubdued"
        flexShrink={0}
      />
    </XStack>
  );
}

/**
 * Beside the form, the picked market's reserve pages stand under the form's
 * button, so every market card keeps one height and a pick moves no card:
 * the market by its logo and name, then its two tokens' pages
 */
export function LoanMarketLinks({
  route,
  needsAccount,
  onOpenReserve,
}: {
  route: ILoanRoute;
  needsAccount?: boolean;
  onOpenReserve: (route: ILoanRoute, side: ILoanReserveSide) => void;
}) {
  return (
    <XStack
      testID="earn-loan-market-links"
      ai="center"
      gap="$3"
      bg="$bgSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      // In line with the rows over it and the Earn window's offer card
      // (their 14 px inset)
      px="$3.5"
      py="$3"
    >
      {route.market.logoURI ? (
        <Image
          w="$6"
          h="$6"
          borderRadius="$1.5"
          flexShrink={0}
          source={{ uri: route.market.logoURI }}
        />
      ) : null}
      <SizableText
        size="$bodyMd"
        color="$textSubdued"
        numberOfLines={1}
        flex={1}
        minWidth={0}
      >
        {route.marketLabel}
      </SizableText>
      <XStack ai="center" gap={needsAccount ? '$6' : '$4'} flexShrink={0}>
        <ReserveLink
          testID={`earn-loan-route-reserve-supply-${route.key}`}
          token={route.collateral}
          marketLabel={route.marketLabel}
          isShown
          onPress={() => onOpenReserve(route, 'supply')}
        />
        <ReserveLink
          testID={`earn-loan-route-reserve-borrow-${route.key}`}
          token={route.borrow}
          marketLabel={route.marketLabel}
          isShown
          onPress={() => onOpenReserve(route, 'borrow')}
        />
      </XStack>
    </XStack>
  );
}

function RouteRow({
  item,
  isSelected,
  isSettled,
  currency,
  onSelect,
  onOpenReserve,
  nodeRef,
}: {
  item: ILoanRouteItem;
  isSelected: boolean;
  isSettled: boolean;
  currency: string;
  onSelect: (key: string) => void;
  onOpenReserve?: (route: ILoanRoute, side: ILoanReserveSide) => void;
  // The card's element on web, for the list to slide it to a new place
  nodeRef: (node: unknown) => void;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  const isDesktopDesign = useIsEarnDesktopDesign();
  const isLight = useThemeVariant() === 'light';
  const { route, metrics } = item;
  const { block } = metrics;
  const isBlocked = item.isBlocked ?? Boolean(block);
  const needsAccount = block?.kind === 'account';
  const select = () => onSelect(route.key);
  // The picked card opens on the market's pages for its two tokens
  const isOpen = isSelected && isSettled;
  // Until every market's figures are in, nothing can be picked: one that
  // looks open may turn out not to lend the token
  const isPressable = !isBlocked && isSettled;
  const textColor = isBlocked ? '$textDisabled' : undefined;
  // A change of account can unlock this very market. Keep the check on it.
  const isLit = isOpen && !(isBlocked && block?.kind === 'borrowable');
  const pickRow = useEarnPickRow({
    isPicked: isLit,
    onPress: isPressable ? select : undefined,
  });
  // As in the deposit window, only usable picks are white on light.
  let cardColor: IColorTokens = '$bgSubdued';
  if (isLit) cardColor = isLight && !needsAccount ? '$bg' : '$bgActive';
  // A market the plan can't use has no check, but one that waits on another
  // account keeps it
  const hasCheck = !isBlocked || (needsAccount && isSelected);
  // As the deposit window's offers: one that can't be pressed is still a choice
  const choiceProps = {
    role: 'radio',
    'aria-checked': isOpen && hasCheck,
    'aria-disabled': isPressable ? undefined : true,
  } as const;
  // A kind of token on a side: the pair's logos lead, the figures and the
  // reason line start under the market's name past them
  const isPair = Boolean(item.pairLabel);
  const indent = (isPair ? PAIR_FIGURES_INDENT : FIGURES_INDENT)[
    isDesktopDesign ? 'desktop' : 'phone'
  ];
  // Show the plan's own Net APY, or its annual amount without positive net value.
  const yearly = metrics.netApy === undefined ? metrics.annualNet : undefined;
  // Why the market can't take the loan. An exceeded limit is said by the
  // limit itself, in red: nothing repeats it (11-12)
  const blockText =
    block && block.kind !== 'maxLtv'
      ? getLoanBlockText({
          block,
          route,
          currency,
          earnCopy,
          intl,
          canCreateAddress: Boolean(item.facts?.createAddress),
        })
      : undefined;
  // 42 px as the canvas's card top, its lines centred in it; marks that
  // wrap on a narrow card may grow it
  const topRow = (
    <XStack ai="center" gap="$3" minHeight={isDesktopDesign ? '$9' : 42}>
      <LoanMarketCell
        route={route}
        pairLabel={item.pairLabel}
        payPath={item.payPath}
        ringColor={isDesktopDesign ? pickRow.surface : cardColor}
        hoverRingColor={
          isDesktopDesign || isSelected || !isPressable ? undefined : '$bgHover'
        }
      />
      {/* What the plan makes here, named under it */}
      <YStack ai="flex-end" flexShrink={0}>
        <SizableText
          size="$bodyLgMedium"
          color={textColor ?? netApyColor(yearly ?? metrics.netApy)}
          numberOfLines={1}
        >
          {yearly !== undefined
            ? formatLoanNet(yearly, currency)
            : formatLoanPercent(metrics.netApy)}
        </SizableText>
        {/* The rate alone, with no label: everyone reads it as the Net
            APY (12-08). A year's amount keeps its unit */}
        {yearly !== undefined ? (
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {earnCopy.aYear}
          </SizableText>
        ) : null}
      </YStack>
      {isDesktopDesign ? (
        <EarnPickCheck isPicked={isOpen && hasCheck} />
      ) : (
        <RouteCheck
          isSelected={isSelected}
          isBlocked={!hasCheck}
          isWaiting={!isSettled}
        />
      )}
    </XStack>
  );
  const content = (
    <>
      {/* Account actions need an explanation even without hover. */}
      {isDesktopDesign && !needsAccount && blockText ? (
        <Tooltip
          placement="top"
          renderContent={blockText}
          renderTrigger={topRow}
          triggerAsChild
        />
      ) : (
        topRow
      )}
      <XStack
        pl={indent}
        pr={isDesktopDesign ? undefined : '$9'}
        gap={isDesktopDesign ? undefined : '$3'}
      >
        <RouteFigure
          label={intl.formatMessage({ id: ETranslations.defi_supply_apy })}
          value={formatLoanPercent(route.collateral.supplyApy)}
          color={textColor}
        />
        <RouteFigure
          label={intl.formatMessage({ id: ETranslations.defi_borrow_apy })}
          value={formatLoanPercent(route.borrow.borrowApy)}
          color={textColor}
        />
        {/* The limit the form and the reasons go by */}
        {needsAccount ? null : (
          <RouteFigure
            label={intl.formatMessage({ id: ETranslations.defi_max_ltv })}
            value={
              metrics.maxLtv !== undefined && !isLendingClosed(block)
                ? formatLoanLtv(metrics.maxLtv)
                : '–'
            }
            // The plan asks for more than the market lends against this
            // collateral: its limit is the figure that says so, in red. The
            // check stays where it is; nothing picks another market (11-12)
            color={block?.kind === 'maxLtv' ? '$textCritical' : textColor}
            // The market's own figures on their way
            isLoading={!item.facts}
          />
        )}
      </XStack>
      {isDesktopDesign && !needsAccount ? null : (
        <RouteReasonLine
          text={blockText}
          color={needsAccount && isLight ? ACCOUNT_WARNING_LIGHT : undefined}
          isReserved={!isSettled}
          indent={indent}
          testID={`earn-loan-route-block-${route.key}`}
        />
      )}
      {onOpenReserve ? (
        // Folded, the card's gap above them goes too
        <YStack mt={-CARD_GAP}>
          <HeightTransition
            hide={!isOpen}
            duration={reduceMotion ? 0 : RESERVE_LINKS_MS}
          >
            <XStack
              pt={CARD_GAP}
              pl={indent}
              columnGap="$5"
              rowGap="$1"
              flexWrap="wrap"
              aria-hidden={!isOpen}
            >
              <ReserveLink
                testID={`earn-loan-route-reserve-supply-${route.key}`}
                token={route.collateral}
                marketLabel={route.marketLabel}
                isShown={isOpen}
                onPress={() => onOpenReserve(route, 'supply')}
              />
              <ReserveLink
                testID={`earn-loan-route-reserve-borrow-${route.key}`}
                token={route.borrow}
                marketLabel={route.marketLabel}
                isShown={isOpen}
                onPress={() => onOpenReserve(route, 'borrow')}
              />
            </XStack>
          </HeightTransition>
        </YStack>
      ) : null}
    </>
  );
  // Its color eases as it is hovered and picked; one that comes in (the
  // markets for another token) fades in
  const motion = {
    transition: reduceMotion ? undefined : 'quick',
    animateOnly: ANIMATE_ONLY_BG_OPACITY,
    enterStyle: reduceMotion ? undefined : FADE_IN,
  } as const;
  // The desktop lists its markets as flat rows, as the deposit window its
  // offers; the phone as cards in the app's active border
  if (isDesktopDesign) {
    return (
      <EarnDesktopSurfaceProvider value={pickRow.surface}>
        <ListItem
          // @ts-expect-error The row forwards its ref; its type leaves it out
          ref={nodeRef}
          testID={`earn-loan-route-${route.key}`}
          {...pickRow.rowProps}
          {...choiceProps}
          {...DESKTOP_ROW_PADDING}
          flexDirection="column"
          alignItems="stretch"
          {...motion}
        >
          {content}
        </ListItem>
      </EarnDesktopSurfaceProvider>
    );
  }
  const cardPressProps = isPressable
    ? {
        cursor: 'pointer',
        hoverStyle: isSelected ? undefined : { bg: '$bgHover' },
        pressStyle: { bg: '$bgActive' },
        onPress: select,
        ...buildKeyboardPressProps(select, 2),
      }
    : undefined;
  return (
    <YStack
      ref={nodeRef}
      testID={`earn-loan-route-${route.key}`}
      gap="$3"
      px="$4"
      // The border's own width comes off the padding
      py={13}
      bg={cardColor}
      borderWidth={1}
      borderColor={isLit ? '$borderActive' : '$transparent'}
      borderRadius="$3"
      borderCurve="continuous"
      userSelect="none"
      // The logos' rings follow its color as it is hovered
      group
      {...motion}
      {...choiceProps}
      {...cardPressProps}
    >
      {content}
    </YStack>
  );
}

/**
 * Every market for the pair, as the deposit modal lists its protocols: each
 * a card, the one picked lighter with a check. Those that can't take the
 * loan come last, with why, and can't be picked unless the plan is a supply
 * alone they take
 */
export function LoanRouteList({
  items,
  selectedKey,
  isLoading,
  isSettled,
  currency,
  emptyText,
  onSelect,
  onOpenReserve,
  failedMarkets = [],
  onRetryFailed,
}: {
  items: ILoanRouteItem[];
  selectedKey?: string;
  isLoading: boolean;
  // Every market's figures are in
  isSettled: boolean;
  currency: string;
  emptyText: string;
  onSelect: (key: string) => void;
  onOpenReserve?: (route: ILoanRoute, side: ILoanReserveSide) => void;
  // Markets whose reserves didn't load: a card each after the ones that did
  failedMarkets?: IBorrowMarketItem[];
  onRetryFailed?: () => Promise<void>;
}) {
  const intl = useIntl();
  const listGap = useIsEarnDesktopDesign() ? EARN_PICK_ROW_GAP : '$2';
  const reduceMotion = useReducedMotion();
  // Cards that change places (the figures in, a drag let go, a market
  // picked) slide from where they showed to their new places. Where they
  // showed is read before the new order is drawn
  const nodesRef = useRef(new Map<string, HTMLElement>());
  const nodeRefs = useRef(new Map<string, (node: unknown) => void>());
  const slidesRef = useRef(new WeakMap<HTMLElement, Animation>());
  const orderKey = items.map((item) => item.route.key).join('|');
  const drawnOrderRef = useRef(orderKey);
  const shownPlacesRef = useRef<Map<string, ICardPlace> | undefined>(undefined);
  if (orderKey === drawnOrderRef.current) {
    shownPlacesRef.current = undefined;
  } else if (
    platformEnv.isRuntimeBrowser &&
    nodesRef.current.size &&
    !shownPlacesRef.current
  ) {
    shownPlacesRef.current = readCardPlaces(nodesRef.current);
  }
  useLayoutEffect(() => {
    const shownPlaces = shownPlacesRef.current;
    shownPlacesRef.current = undefined;
    drawnOrderRef.current = orderKey;
    if (!shownPlaces || reduceMotion) {
      return;
    }
    nodesRef.current.forEach((node) => slidesRef.current.get(node)?.cancel());
    const places = readCardPlaces(nodesRef.current);
    places.forEach(({ top }, key) => {
      const node = nodesRef.current.get(key);
      const shown = shownPlaces.get(key);
      if (!node || !shown || Math.abs(shown.top - top) < 1) {
        return;
      }
      const from = { transform: `translateY(${shown.top - top}px)` };
      const to = { transform: 'translateY(0px)' };
      // A card moving up passes over the ones it overtakes
      const colors =
        shown.top > top ? solidSlideColors(node, shown.color) : undefined;
      slidesRef.current.set(
        node,
        node.animate(
          colors
            ? [
                { ...from, zIndex: 1, backgroundColor: colors[0] },
                { ...to, zIndex: 1, backgroundColor: colors[1] },
              ]
            : [from, to],
          { duration: SLIDE_MS, easing: SLIDE_EASING },
        ),
      );
    });
  }, [orderKey, reduceMotion]);
  const getNodeRef = (key: string) => {
    let ref = nodeRefs.current.get(key);
    if (!ref) {
      ref = (node: unknown) => {
        if (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement) {
          nodesRef.current.set(key, node);
        } else {
          nodesRef.current.delete(key);
        }
      };
      nodeRefs.current.set(key, ref);
    }
    return ref;
  };
  if (isLoading && !items.length) {
    return (
      <YStack gap={listGap}>
        {[0, 1, 2].map((index) => (
          <RouteRowSkeleton key={index} />
        ))}
      </YStack>
    );
  }
  const failedCards = onRetryFailed
    ? failedMarkets.map((market) => (
        <RouteRowFailed
          key={buildBorrowMarketKey(market)}
          market={market}
          onRetry={onRetryFailed}
        />
      ))
    : [];
  // Where only a failed market could have offered the pair, its card says
  // so: "no market" would not be true
  if (!items.length && failedCards.length) {
    return <YStack gap={listGap}>{failedCards}</YStack>;
  }
  if (!items.length) {
    return (
      <YStack
        testID="earn-loan-routes-empty"
        py="$10"
        ai="center"
        bg="$bgSubdued"
        borderRadius="$3"
      >
        <SizableText size="$bodyLg" color="$textSubdued">
          {emptyText}
        </SizableText>
      </YStack>
    );
  }
  const list = (
    <YStack
      testID="earn-loan-routes"
      role="radiogroup"
      aria-label={intl.formatMessage({ id: ETranslations.global_market })}
      gap={listGap}
    >
      {items.map((item) => (
        <RouteRow
          key={item.route.key}
          item={item}
          isSelected={item.route.key === selectedKey}
          isSettled={isSettled}
          currency={currency}
          onSelect={onSelect}
          onOpenReserve={onOpenReserve}
          nodeRef={getNodeRef(item.route.key)}
        />
      ))}
    </YStack>
  );
  // A failed card can't be picked: it stands after the group, not in it
  return failedCards.length ? (
    <YStack gap={listGap}>
      {list}
      {failedCards}
    </YStack>
  ) : (
    list
  );
}

// ---------- The picks ----------

// Between the two halves, as between the amount boxes under them
const PICK_SEAM = 8;
// The arrow on the seam, in a ring of the window's color as the one between
// the amount boxes; a half's text keeps clear of it
const PICK_ARROW_SIZE = 28;
const PICK_ARROW_CLEARANCE = 20;

export type ILoanPickSide = {
  testID: string;
  // The side's role in the steps' words: "Supply", "Borrow"
  caption: string;
  pick: IEarnAssetPick;
  tokens: IEarnAssetSelectToken[];
  purpose: IEarnAssetSelectPurpose;
  disabled?: boolean;
  // Held while a press runs: inert, at full opacity (LOANS-17)
  locked?: boolean;
  loading?: boolean;
  // The token's logo before the list is in
  fallbackLogoURI?: string;
  onPress: () => void;
};

function LoanPickHalf({
  side,
  network,
  isTrailing,
  hasArrow,
}: {
  side: ILoanPickSide;
  // The network both picks are on; none, every network
  network?: IEarnAssetSelectNetwork;
  // The right half, past the seam
  isTrailing: boolean;
  // The arrow sits on the seam: the text keeps clear of it
  hasArrow: boolean;
}) {
  const intl = useIntl();
  const { testID, caption, pick, tokens, purpose, fallbackLogoURI, onPress } =
    side;
  // 14 px: the amount box's own inset, so the pick's text lines up with
  // the amount under it
  const seamPadding = hasArrow ? PICK_ARROW_CLEARANCE : '$3.5';
  const kindLogos = useMemo(
    () =>
      pick.kind === 'class'
        ? sortAssetSelectTokens(
            tokens.filter((token) => token.type === pick.assetClass),
            purpose,
          ).map((token) => token.logoURI)
        : [],
    [pick, purpose, tokens],
  );
  const token =
    pick.kind === 'token'
      ? tokens.find(
          (item) => item.symbol.toUpperCase() === pick.symbol.toUpperCase(),
        )
      : undefined;
  const label =
    pick.kind === 'class'
      ? getEarnAssetClassLabel(intl, pick.assetClass)
      : (token?.symbol ?? pick.symbol);
  const isInert = Boolean(side.disabled || side.locked);
  return (
    <YStack
      testID={testID}
      role="button"
      disabled={isInert}
      aria-disabled={isInert}
      opacity={side.disabled ? 0.5 : 1}
      // The logos' rings follow its color as it is hovered
      group
      flex={1}
      flexBasis={0}
      minWidth={0}
      gap="$1"
      py="$2"
      pl={isTrailing ? seamPadding : '$3.5'}
      pr={isTrailing ? '$3.5' : seamPadding}
      bg="$bgSubdued"
      hoverStyle={isInert ? undefined : { bg: '$bgHover' }}
      pressStyle={isInert ? undefined : { bg: '$bgActive' }}
      borderRadius="$3"
      borderCurve="continuous"
      userSelect="none"
      cursor={isInert ? 'default' : 'pointer'}
      onPress={isInert ? undefined : onPress}
      {...buildKeyboardPressProps(isInert ? undefined : onPress, 2)}
    >
      {/* The side's role, then where it is, as Swap's boxes say "From" and
          the network */}
      <XStack testID={`${testID}-network`} ai="center" gap="$2" minWidth={0}>
        <SizableText
          size="$bodySm"
          color="$textSubdued"
          numberOfLines={1}
          flexShrink={0}
        >
          {caption}
        </SizableText>
        <XStack ai="center" gap="$1" minWidth={0} flexShrink={1}>
          <NetworkAvatarBase
            logoURI={network?.logoURI ?? ''}
            isAllNetworks={!network}
            size="$3.5"
          />
          <SizableText size="$bodySm" numberOfLines={1} flexShrink={1}>
            {network?.name ??
              intl.formatMessage({ id: ETranslations.global_all_networks })}
          </SizableText>
        </XStack>
      </XStack>
      <XStack ai="center" gap="$2" minWidth={0}>
        {pick.kind === 'class' ? (
          <EarnAssetLogos
            logos={kindLogos}
            size="xs"
            ringColor="$bgSubdued"
            groupHoverRingColor="$bgHover"
          />
        ) : (
          // The line above names the network, as Swap's boxes do: the logo
          // carries no badge of it
          <Token size="sm" tokenImageUri={token?.logoURI || fallbackLogoURI} />
        )}
        <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
          {label}
        </SizableText>
        {side.loading ? (
          <Spinner size="small" />
        ) : (
          <Icon
            name="ChevronDownSmallOutline"
            size="$5"
            color="$iconSubdued"
            flexShrink={0}
            ml="$-1"
          />
        )}
      </XStack>
    </YStack>
  );
}

// A pick in the window's header: its role, then its token, as a field
// without its box
function LoanPickCell({ side }: { side: ILoanPickSide }) {
  const intl = useIntl();
  const { testID, caption, pick, tokens, purpose, fallbackLogoURI, onPress } =
    side;
  const kindLogos = useMemo(
    () =>
      pick.kind === 'class'
        ? sortAssetSelectTokens(
            tokens.filter((token) => token.type === pick.assetClass),
            purpose,
          ).map((token) => token.logoURI)
        : [],
    [pick, purpose, tokens],
  );
  const token =
    pick.kind === 'token'
      ? tokens.find(
          (item) => item.symbol.toUpperCase() === pick.symbol.toUpperCase(),
        )
      : undefined;
  return (
    <EarnHeaderPickCell
      disabled={side.disabled}
      locked={side.locked}
      loading={side.loading}
      testID={testID}
      label={caption}
      logo={
        pick.kind === 'class' ? (
          <EarnAssetLogos logos={kindLogos} size="xs" />
        ) : (
          <Token size="xs" tokenImageUri={token?.logoURI || fallbackLogoURI} />
        )
      }
      value={
        pick.kind === 'class'
          ? getEarnAssetClassLabel(intl, pick.assetClass)
          : (token?.symbol ?? pick.symbol)
      }
      onPress={onPress}
    />
  );
}

// The network both picks are on, in the wide window's header over the
// markets' column, and over the cards of the phone's Markets page. Its menu
// lists where the collateral can be supplied and changes the network alone;
// the token lists are the picks' own (11-11)
export function LoanPickNetwork({
  disabled,
  locked,
  network,
  networks,
  onSelect,
}: {
  disabled?: boolean;
  // Held while a press runs (LOANS-17)
  locked?: boolean;
  // None, every network
  network?: IEarnAssetSelectNetwork;
  networks: IEarnAssetSelectNetwork[];
  onSelect: (networkId?: string) => void;
}) {
  const isDesktopDesign = useIsEarnDesktopDesign();
  const menu = (
    <EarnHeaderNetworkMenu
      testID="earn-loan-pick-network"
      // Unnamed in the header, as in the deposit window (OK-70467)
      showLabel={!isDesktopDesign}
      disabled={disabled}
      locked={locked}
      selectedId={network?.id}
      selected={network}
      networks={networks}
      onSelect={onSelect}
    />
  );
  // Level with the picks' tokens: their roles take the 16 px line over them
  return isDesktopDesign ? <Stack mt="$4">{menu}</Stack> : menu;
}

/**
 * The two picks heading the Loans form, as a flight search's from and to: what
 * is supplied on the left, what is borrowed on the right, an arrow on the
 * seam. Each half says its role and the network over its token and opens its
 * own list; one row at every width, a long name cut short. The two share the
 * network, a loan being one market's (11-05). At phone width the halves meet
 * without the arrow, their captions alone saying which side is which
 */
export function LoanPickBar({
  supply,
  borrow,
  network,
  inHeader,
}: {
  supply: ILoanPickSide;
  borrow: ILoanPickSide;
  // The network both picks are on; none, every network
  network?: IEarnAssetSelectNetwork;
  // As the wide window's header: each pick under its role, as the Earn
  // window's header reads. The network they share stands over the markets
  // (LoanPickNetwork)
  inHeader?: boolean;
}) {
  const { gtMd } = useMedia();
  // The selectors the halves open group their networks by Swap's list
  useEffect(warmSwapNetworkParents, []);
  if (inHeader) {
    return (
      <EarnHeaderPickRow testID="earn-loan-pick-bar">
        <LoanPickCell side={supply} />
        <EarnHeaderPickArrow />
        <LoanPickCell side={borrow} />
      </EarnHeaderPickRow>
    );
  }
  return (
    <XStack testID="earn-loan-pick-bar" gap={PICK_SEAM} position="relative">
      <LoanPickHalf
        side={supply}
        network={network}
        isTrailing={false}
        hasArrow={gtMd}
      />
      <LoanPickHalf
        side={borrow}
        network={network}
        isTrailing
        hasArrow={gtMd}
      />
      {gtMd ? (
        <Stack
          position="absolute"
          top="50%"
          left="50%"
          mt={-PICK_ARROW_SIZE / 2}
          ml={-PICK_ARROW_SIZE / 2}
          w={PICK_ARROW_SIZE}
          h={PICK_ARROW_SIZE}
          ai="center"
          jc="center"
          borderRadius="$full"
          bg="$bgApp"
          pointerEvents="none"
          aria-hidden
        >
          <Stack
            w="$6"
            h="$6"
            ai="center"
            jc="center"
            borderRadius="$full"
            bg="$bgSubdued"
          >
            <Icon name="ArrowRightOutline" size="$3.5" color="$iconSubdued" />
          </Stack>
        </Stack>
      ) : null}
    </XStack>
  );
}

// ---------- The pair's title ----------

// The done view's title: what went in, written as the picks are. A supply
// alone names its token only
export function LoanPairTitle({
  collateral,
  borrow,
}: {
  collateral?: { symbol: string; logoURI?: string };
  borrow?: { symbol: string; logoURI?: string };
}) {
  const intl = useIntl();
  const side = (role: string, token: { symbol: string; logoURI?: string }) => (
    <XStack ai="center" gap="$2" minWidth={0} flexShrink={1}>
      <SizableText size="$headingLg" color="$textSubdued" flexShrink={0}>
        {role}
      </SizableText>
      <Token size="sm" tokenImageUri={token.logoURI} />
      <SizableText size="$headingLg" numberOfLines={1} flexShrink={1}>
        {token.symbol}
      </SizableText>
    </XStack>
  );
  return (
    <XStack gap="$2" ai="center" minWidth={0}>
      {collateral
        ? side(
            intl.formatMessage({ id: ETranslations.defi_supply }),
            collateral,
          )
        : null}
      {collateral && borrow ? (
        <Icon
          name="ArrowRightOutline"
          size="$4"
          color="$iconSubdued"
          flexShrink={0}
        />
      ) : null}
      {borrow
        ? side(intl.formatMessage({ id: ETranslations.global_borrow }), borrow)
        : null}
    </XStack>
  );
}
