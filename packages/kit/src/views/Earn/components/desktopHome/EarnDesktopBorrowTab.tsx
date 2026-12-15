import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Button,
  Icon,
  IconButton,
  Popover,
  Select,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type { ISelectItem } from '@onekeyhq/components';
import { preloadImages } from '@onekeyhq/components/src/primitives/Image/preload';
import { s } from '@onekeyhq/components/src/utils/scale';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { preloadModalNavigator } from '@onekeyhq/kit/src/routes/LazyRootNavigators';
import { getTokenImagePrewarmSource } from '@onekeyhq/kit/src/utils/tokenImagePrewarm';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { getBorrowMarketLabel } from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { preloadEarnLoanRouter } from '../../../Staking/router';
import { EarnNavigation } from '../../earnUtils';
import { isEarnDesktopApiEnabled } from '../../hooks/earnDesktopApi';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';
import { EARN_ASSET_CLASS_ORDER } from '../../pages/EarnAssetSelect/earnAssetSelect.utils';
import { NetworkFilterControl } from '../NetworkFilterControl';
import { NetworkFilterPill } from '../NetworkFilterPill';

import { EarnAccountMarketsError } from './EarnAccountMarketsError';
import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import {
  EARN_DESKTOP_LOAN_LTV,
  LOAN_SORT_BEST_FIRST,
  collectWalletTokenKeys,
  sortLoanPairs,
} from './earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import {
  buildLoanPairs,
  loanPairMatchesSearch,
  pickWalletLoanPairs,
} from './earnDesktopLoans.utils';
import { EarnDesktopPillScroller } from './EarnDesktopPillScroller';
import { buildKeyboardPressProps } from './earnDesktopPressable';
import {
  EarnDesktopEmptyPlaceholder,
  EarnDesktopSearchEmpty,
} from './EarnDesktopSearchEmpty';
import { EarnDesktopSearchField } from './EarnDesktopSearchField';
import { EarnDesktopSortLabel } from './EarnDesktopSortLabel';
import { EarnDesktopYourLoans } from './EarnDesktopYourLoans';
import { useStableItems } from './useContentStable';
import { useEarnLoanDirectory } from './useEarnLoanDirectory';
import { useEarnStableAssetList } from './useEarnPageAvailableAssets';

import type {
  IEarnDesktopLoanAssetType,
  IEarnDesktopLoanPair,
  IEarnDesktopLoanSort,
  IEarnDesktopMarketReserves,
  IEarnDesktopWalletNetworkGroup,
} from './earnDesktopHome.utils';
import type { IEarnDesktopYourLoansProps } from './EarnDesktopYourLoans';

// The labels and rows share columns, with the Earn table's gap between them
const ROW_GAP = '$3';
const ROW_HEIGHT = 56;
const DESKTOP_WIDE_ROW_HEIGHT = 60;
const PAGE_SIZE = 20;
const column = (
  flex: number,
  align: 'flex-start' | 'flex-end' = 'flex-start',
  minWidth = 0,
) =>
  ({
    flexGrow: flex,
    flexShrink: 1,
    flexBasis: 0,
    minWidth,
    ai: align,
  }) as const;
// A wide row ends with its Borrow button, as wide as the Earn table's last
// column, so the two tabs end their rates at one edge
const ACTION_COLUMN_WIDTH = 96;
const stopPropagation = (event: { stopPropagation: () => void }) =>
  event.stopPropagation();
const COLUMNS = {
  collateral: column(2),
  borrow: column(1.8),
  market: column(2.2),
  supply: column(1.2, 'flex-end'),
  borrowApy: column(1.2, 'flex-end'),
  // Wide enough for its label, the info button and "Net APY (50% LTV)" with
  // its sort chevron, so the label doesn't run into Borrow APY's
  net: column(1.3, 'flex-end', 168),
};
// At a phone's width the network filter is a pill like Collateral and Borrow,
// on the page's edge, with their fill and the lighter one while networks are
// picked (wider, it is the network pill beside the search)
const NETWORK_TRIGGER_PROPS = {
  pl: '$3',
  pr: '$2',
  h: '$8',
  borderRadius: '$full',
  pressStyle: { bg: '$bgActive' },
} as const;
// Hovers ease their color over the app's quick fade; under reduced motion
// the color changes at once
const HOVER_MOTION = {
  transition: 'quick',
  animateOnly: ANIMATE_ONLY_BG_COLOR,
} as const;
// Past the header, the table keeps it at the top of the page, the rows
// passing under it (D150: the table header pinned once passed)
const PINNED_HEADER = {
  position: 'sticky',
  top: 0,
  zIndex: 1,
  bg: '$bgApp',
} as const;
// What the search's miss draws: the rows fade out above the words
const GHOST_MASK = 'linear-gradient(180deg, #000 10%, transparent 100%)';

export type IEarnLoanAssetFilter = 'all' | 'wallet' | IEarnDesktopLoanAssetType;

// The kinds in the order the Earn tab and every picker show them
const ASSET_TYPE_ORDER = EARN_ASSET_CLASS_ORDER;

function useAssetTypeLabel() {
  const { inYourWallet } = useEarnDesktopHomeCopy();
  const intl = useIntl();
  return useCallback(
    (type: IEarnLoanAssetFilter) => {
      switch (type) {
        case 'all':
          return intl.formatMessage({ id: ETranslations.global_all });
        case 'wallet':
          return inYourWallet;
        case 'stable':
          return intl.formatMessage({
            id: ETranslations.earn_stable_tokens__action,
          });
        case 'other':
          return intl.formatMessage({ id: ETranslations.global_others });
        default:
          return type.toUpperCase();
      }
    },
    [inYourWallet, intl],
  );
}

/**
 * A pill like the Earn tab's categories that opens a list: the side it filters
 * in the labels' gray, then the pick. Anything but All reads as on
 */
function AssetFilter({
  testID,
  label,
  value,
  options,
  onChange,
}: {
  testID: string;
  label: string;
  value: IEarnLoanAssetFilter;
  options: IEarnLoanAssetFilter[];
  onChange: (value: IEarnLoanAssetFilter) => void;
}) {
  const getLabel = useAssetTypeLabel();
  const reduceMotion = useReducedMotion();
  const isDesktopDesign = useIsEarnDesktopDesign();
  // Held here so Enter and Space open the list too; a click goes through the
  // Select's own trigger
  const [isOpen, setIsOpen] = useState(false);
  const items = useMemo<ISelectItem[]>(
    () =>
      options.map((option) => ({
        label: getLabel(option),
        value: option,
        ...(isDesktopDesign ? { paddingHorizontal: '$3' as const } : {}),
      })),
    [getLabel, isDesktopDesign, options],
  );
  const isOn = value !== 'all';
  return (
    // Select hands its trigger stacks of its own; left alone they stretch
    <YStack alignSelf="flex-start">
      <Select
        testID={testID}
        title={label}
        items={items}
        value={value}
        onChange={onChange}
        open={isOpen}
        onOpenChange={setIsOpen}
        placement="bottom-start"
        floatingPanelProps={{ width: 220 }}
        renderTrigger={({ onPress }) => (
          <XStack
            role="button"
            ai="center"
            gap="$2"
            h="$8"
            pl="$3"
            pr="$2"
            bg={isOn ? '$bgActive' : '$bgSubdued'}
            borderRadius="$full"
            cursor="pointer"
            userSelect="none"
            hoverStyle={isOn ? undefined : { bg: '$bgHover' }}
            pressStyle={{ bg: '$bgActive' }}
            {...(reduceMotion ? undefined : HOVER_MOTION)}
            onPress={onPress}
            {...buildKeyboardPressProps(() => setIsOpen(true), 2)}
          >
            <SizableText size="$bodyMd" color="$textSubdued">
              {label}
            </SizableText>
            <SizableText size="$bodyMdMedium">{getLabel(value)}</SizableText>
            <Icon
              name="ChevronDownSmallOutline"
              size="$4"
              color="$iconSubdued"
            />
          </XStack>
        )}
      />
    </YStack>
  );
}

// The phone home's Loans tab picks the same way
export const EarnDesktopLoanAssetFilter = AssetFilter;

function HeaderLabel({ children }: { children: string }) {
  return (
    <SizableText size="$bodySmMedium" color="$textSubdued" numberOfLines={1}>
      {children}
    </SizableText>
  );
}

// Pointed at, the (i) shows what Net APY means, under the header so the
// search field above stays clear; a tap opens the same
function NetApyInfo() {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const title = intl.formatMessage({ id: ETranslations.defi_net_apy });
  return (
    <Popover
      hoverable
      placement="bottom-end"
      title={title}
      renderTrigger={
        <IconButton
          testID="earn-desktop-loans-net-apy-info"
          aria-label={intl.formatMessage({ id: ETranslations.global_info })}
          icon="InfoCircleOutline"
          size="small"
          variant="tertiary"
        />
      }
      renderContent={
        <SizableText px="$pagePadding" py="$4">
          {earnCopy.loanNetApyInfo(`${EARN_DESKTOP_LOAN_LTV * 100}%`)}
        </SizableText>
      }
    />
  );
}

const formatRate = (value: number) => `${value.toFixed(2)}%`;
export const formatEarnLoanPairRate = formatRate;

// Green when the collateral earns more than the loan costs. A loss stays in
// the text color, the normal cost of a loan: red is left for what is at
// risk (12-08)
function NetApyText({
  value,
  size = '$bodyLgMedium',
}: {
  value: number;
  size?: '$bodyLgMedium' | '$bodyMdMedium';
}) {
  const rounded = Number(value.toFixed(2));
  const color = rounded > 0 ? '$textSuccess' : '$text';
  return (
    <SizableText size={size} color={color} numberOfLines={1}>
      {formatRate(rounded)}
    </SizableText>
  );
}

// Each logo of the pair icon, and the gap cut around the front one
const PAIR_LOGO = 32;
const PAIR_GAP = 2;

// A see-through circle in the masked element; the soft pixel at its edge
// matches the logos' anti-aliased edges
function getWebHole(x: number, y: number, radius: number): CSSProperties {
  const image = `radial-gradient(circle at ${x}px ${y}px, transparent ${
    radius - 0.5
  }px, #000 ${radius + 0.5}px)`;
  return { WebkitMaskImage: image, maskImage: image };
}

/**
 * The pair for a row too narrow for both columns, as the Pools list stacks a
 * pool's tokens: both logos whole, the collateral in front and the loan behind
 * it, sharing a third. Web cuts the gap out of the back logo, so a hovered row
 * shows through it; native has no hover and paints it the page's color
 */
function PairIcons({ pair }: { pair: IEarnDesktopLoanPair }) {
  const logo = s(PAIR_LOGO);
  const gap = s(PAIR_GAP);
  const backLeft = logo - Math.round(logo / 3);
  const isNative = platformEnv.isNative;
  return (
    <Stack w={backLeft + logo} h={logo} flexShrink={0}>
      <Stack
        position="absolute"
        left={backLeft}
        top={0}
        w={logo}
        h={logo}
        borderRadius="$full"
        overflow="hidden"
        style={
          isNative
            ? undefined
            : getWebHole(logo / 2 - backLeft, logo / 2, logo / 2 + gap)
        }
      >
        <Token size="md" tokenImageUri={pair.borrow.logoURI} />
        {isNative ? (
          <Stack
            position="absolute"
            left={-backLeft - gap}
            top={-gap}
            w={logo + gap * 2}
            h={logo + gap * 2}
            borderRadius="$full"
            bg="$bgApp"
          />
        ) : null}
      </Stack>
      <Stack position="absolute" left={0} top={0}>
        <Token size="md" tokenImageUri={pair.collateral.logoURI} />
      </Stack>
    </Stack>
  );
}

// The Loans router's modal and the navigator it opens in, loaded as a row is
// pointed at, so its first open doesn't wait for them. A failure is left to
// the open, which loads them again
function warmLoanRouter() {
  preloadModalNavigator().catch(() => undefined);
  preloadEarnLoanRouter().catch(() => undefined);
}

function BasicPairRow({
  pair,
  isWide,
  hidesChevron = false,
  onOpenPair,
}: {
  pair: IEarnDesktopLoanPair;
  isWide: boolean;
  // A narrow row among lists whose rows end in their figure (the phone
  // home's sections): no chevron, as theirs have none
  hidesChevron?: boolean;
  onOpenPair: (pair: IEarnDesktopLoanPair) => void;
}) {
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  const [isHovered, setIsHovered] = useState(false);
  const { collateral, borrow, market } = pair;
  const onPress = () => onOpenPair(pair);
  const narrowChevron = hidesChevron ? null : (
    <Icon
      name="ChevronRightSmallOutline"
      size="$5"
      color={isHovered ? '$icon' : '$iconSubdued'}
      flexShrink={0}
    />
  );
  return (
    <ListItem
      testID={`earn-desktop-loan-${pair.key}`}
      role="button"
      minHeight={isWide ? DESKTOP_WIDE_ROW_HEIGHT : ROW_HEIGHT}
      gap={ROW_GAP}
      userSelect="none"
      onPress={onPress}
      onHoverIn={() => {
        setIsHovered(true);
        warmLoanRouter();
      }}
      onHoverOut={() => setIsHovered(false)}
      {...(reduceMotion ? undefined : HOVER_MOTION)}
      {...buildKeyboardPressProps(onPress)}
    >
      {isWide ? (
        <>
          <XStack {...COLUMNS.collateral} ai="center" gap="$3">
            <Token size="md" tokenImageUri={collateral.logoURI} />
            <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
              {collateral.symbol}
            </SizableText>
          </XStack>
          <XStack {...COLUMNS.borrow} ai="center" gap="$3">
            <Token size="md" tokenImageUri={borrow.logoURI} />
            <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
              {borrow.symbol}
            </SizableText>
          </XStack>
          <XStack {...COLUMNS.market} ai="center" gap="$3">
            <Token size="md" tokenImageUri={market.logoURI} />
            <YStack flex={1} minWidth={0}>
              <SizableText size="$bodyMdMedium" numberOfLines={1}>
                {pair.marketLabel}
              </SizableText>
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                numberOfLines={1}
              >
                {market.network?.name}
              </SizableText>
            </YStack>
          </XStack>
          {/* The parts of Net APY in the body's weight, the sum stands out */}
          <Stack {...COLUMNS.supply}>
            <SizableText size="$bodyMd" numberOfLines={1}>
              {formatRate(collateral.apy)}
            </SizableText>
          </Stack>
          <Stack {...COLUMNS.borrowApy}>
            <SizableText size="$bodyMd" numberOfLines={1}>
              {formatRate(borrow.apy)}
            </SizableText>
          </Stack>
        </>
      ) : (
        <XStack flex={1} minWidth={0} ai="center" gap="$3">
          <PairIcons pair={pair} />
          <YStack flex={1} minWidth={0}>
            <SizableText size="$bodyLgMedium" numberOfLines={1}>
              {`${collateral.symbol} / ${borrow.symbol}`}
            </SizableText>
            <XStack ai="center" gap="$1" minWidth={0}>
              <NetworkAvatar networkId={market.networkId} size="$3.5" />
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                numberOfLines={1}
                flexShrink={1}
              >
                {pair.marketLabel}
              </SizableText>
            </XStack>
          </YStack>
        </XStack>
      )}
      <Stack {...(isWide ? COLUMNS.net : { flexShrink: 0, ai: 'flex-end' })}>
        <NetApyText value={pair.netApy} />
      </Stack>
      {/* The row opens a window, not a page: a wide row says what it does,
          as Earn's options do (demo 10-30). The phone keeps its row */}
      {isWide ? (
        <XStack w={ACTION_COLUMN_WIDTH} flexShrink={0} jc="flex-end">
          <Button
            testID={`earn-desktop-loan-borrow-${pair.key}`}
            size="small"
            variant="secondary"
            // The row is the Tab stop with the same action: one stop a
            // row, not two
            tabIndex={-1}
            transition={reduceMotion ? undefined : 'quick'}
            animateOnly={ANIMATE_ONLY_BG_COLOR}
            // Button stops the press at itself, so the window doesn't open
            // twice. Stopping the press-in keeps the row at its hover color
            // while the button is held
            onPressIn={stopPropagation}
            onPress={onPress}
          >
            {intl.formatMessage({ id: ETranslations.global_borrow })}
          </Button>
        </XStack>
      ) : (
        narrowChevron
      )}
    </ListItem>
  );
}

// The tab re-renders when the page loses or regains focus (a modal opening
// or closing); the rows keep their render unless their pair changed
const PairRow = memo(BasicPairRow);
// The phone home's Loans section shows the same rows
export const EarnDesktopLoanPairRow = PairRow;
// And the wide home's Loans card, the pair and its rate
export const EarnDesktopLoanPairIcons = PairIcons;
export const EarnDesktopLoanNetApy = NetApyText;
export const warmEarnLoanRouter = warmLoanRouter;

const getPairKey = (pair: IEarnDesktopLoanPair) => pair.key;

/**
 * A Loans row: the pair in the Loans router, on the row's market. The modal
 * opens wide where the window holds the markets beside the form
 */
export function useEarnDesktopOpenLoanPair() {
  const navigation = useAppNavigation();
  const media = useMedia();
  const isWide = media.gtLg;
  return useCallback(
    (pair: IEarnDesktopLoanPair) => {
      EarnNavigation.pushToEarnLoanRouter(navigation, {
        collateral: pair.collateral.symbol,
        borrow: pair.borrow.symbol,
        routeKey: pair.routeKey ?? pair.key,
        wide: isWide,
      });
    },
    [isWide, navigation],
  );
}

/**
 * Every borrow-against-collateral pair the markets offer. A pair's borrow
 * side counts as stable once the stable token list is in; until then the
 * pairs are not ready to filter by it
 */
export function useEarnDesktopLoanPairs(
  markets: IEarnDesktopMarketReserves[],
  enabled = true,
) {
  const { stableSymbols, ...stableList } = useEarnStableAssetList({ enabled });
  const builtPairs = useMemo(
    () => buildLoanPairs({ markets, stableSymbols }),
    [markets, stableSymbols],
  );
  // A market poll rebuilds every pair; the unchanged ones keep their object
  // and their memoized row
  const pairs = useStableItems(builtPairs, getPairKey);
  return { pairs, ...stableList };
}

/**
 * The table's rows as faint shapes in their own columns, for a list with no
 * row to show
 */
function PairGhostRows({
  isWide,
  hidesChevron = false,
}: {
  isWide: boolean;
  hidesChevron?: boolean;
}) {
  return (
    <>
      {[0, 1, 2].map((index) => (
        <ListItem
          key={index}
          minHeight={isWide ? DESKTOP_WIDE_ROW_HEIGHT : ROW_HEIGHT}
          gap={ROW_GAP}
        >
          {isWide ? (
            <>
              <XStack {...COLUMNS.collateral} ai="center" gap="$3">
                <EarnDesktopEmptyPlaceholder width={32} height={32} />
                <EarnDesktopEmptyPlaceholder width={[44, 35, 40][index]} />
              </XStack>
              <XStack {...COLUMNS.borrow} ai="center" gap="$3">
                <EarnDesktopEmptyPlaceholder width={32} height={32} />
                <EarnDesktopEmptyPlaceholder width={[48, 38, 43][index]} />
              </XStack>
              <XStack {...COLUMNS.market} ai="center" gap="$3">
                <EarnDesktopEmptyPlaceholder width={24} height={24} />
                <EarnDesktopEmptyPlaceholder width={[72, 58, 65][index]} />
              </XStack>
              <Stack {...COLUMNS.supply}>
                <EarnDesktopEmptyPlaceholder width={44} />
              </Stack>
              <Stack {...COLUMNS.borrowApy}>
                <EarnDesktopEmptyPlaceholder width={44} />
              </Stack>
            </>
          ) : (
            <XStack flex={1} ai="center" gap="$3">
              <EarnDesktopEmptyPlaceholder width={32} height={32} />
              <EarnDesktopEmptyPlaceholder width={64} />
            </XStack>
          )}
          <Stack {...(isWide ? COLUMNS.net : { flexShrink: 0 })}>
            <EarnDesktopEmptyPlaceholder width={48} />
          </Stack>
          {hidesChevron ? null : (
            <Stack
              w={isWide ? ACTION_COLUMN_WIDTH : '$5'}
              flexShrink={0}
              ai="flex-end"
            >
              <EarnDesktopEmptyPlaceholder
                width={isWide ? 64 : 16}
                height={isWide ? 28 : 16}
              />
            </Stack>
          )}
        </ListItem>
      ))}
    </>
  );
}

/**
 * A list with no row to show keeps its frame (doc 3.8): its rows fade out as
 * faint shapes, then what happened and, where it helps, what to do
 */
function LoansGhostFrame({
  isWide,
  hidesChevron,
  testID,
  children,
}: {
  isWide: boolean;
  hidesChevron?: boolean;
  testID: string;
  children: ReactNode;
}) {
  return (
    <YStack testID={testID}>
      <YStack
        pointerEvents="none"
        aria-hidden
        style={
          platformEnv.isNative
            ? undefined
            : { WebkitMaskImage: GHOST_MASK, maskImage: GHOST_MASK }
        }
      >
        <PairGhostRows isWide={isWide} hidesChevron={hidesChevron} />
      </YStack>
      <YStack ai="center" pt="$1" pb="$8" gap="$3">
        {children}
      </YStack>
    </YStack>
  );
}
// The phone home's Loans section keeps the same frame
export const EarnDesktopLoansGhostFrame = LoansGhostFrame;

/**
 * A market whose reserves didn't load keeps a row in the list (GLOBAL-08):
 * its name where its pairs' market shows, the figures' faint shapes, what
 * failed and Retry, which reads every market that failed again
 */
function FailedMarketRow({
  market,
  isWide,
  onRetry,
}: {
  market: IBorrowMarketItem;
  isWide: boolean;
  onRetry: () => Promise<void>;
}) {
  const intl = useIntl();
  const earnCopy = useEarnDesktopHomeCopy();
  const [isRetrying, setIsRetrying] = useState(false);
  const retry = async () => {
    setIsRetrying(true);
    try {
      await onRetry();
    } finally {
      setIsRetrying(false);
    }
  };
  const name = (
    <XStack
      {...(isWide ? COLUMNS.market : { flex: 1, minWidth: 0 })}
      ai="center"
      gap="$3"
    >
      <Token size="md" tokenImageUri={market.logoURI} />
      <YStack flex={1} minWidth={0}>
        <SizableText
          size={isWide ? '$bodyMdMedium' : '$bodyLgMedium'}
          numberOfLines={1}
        >
          {getBorrowMarketLabel(market)}
        </SizableText>
        <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
          {earnCopy.loadFailed}
        </SizableText>
      </YStack>
    </XStack>
  );
  const retryButton = (
    <Button
      testID="earn-loans-reserves-retry"
      size="small"
      variant="secondary"
      loading={isRetrying}
      onPress={retry}
    >
      {intl.formatMessage({ id: ETranslations.global_retry })}
    </Button>
  );
  return (
    <ListItem
      testID={`earn-desktop-loans-failed-${buildBorrowMarketKey(market)}`}
      minHeight={isWide ? DESKTOP_WIDE_ROW_HEIGHT : ROW_HEIGHT}
      gap={ROW_GAP}
    >
      {isWide ? (
        <>
          <XStack {...COLUMNS.collateral} ai="center" gap="$3">
            <EarnDesktopEmptyPlaceholder width={32} height={32} />
            <EarnDesktopEmptyPlaceholder width={44} />
          </XStack>
          <XStack {...COLUMNS.borrow} ai="center" gap="$3">
            <EarnDesktopEmptyPlaceholder width={32} height={32} />
            <EarnDesktopEmptyPlaceholder width={48} />
          </XStack>
          {name}
          <Stack {...COLUMNS.supply}>
            <EarnDesktopEmptyPlaceholder width={44} />
          </Stack>
          <Stack {...COLUMNS.borrowApy}>
            <EarnDesktopEmptyPlaceholder width={44} />
          </Stack>
          <Stack {...COLUMNS.net}>
            <EarnDesktopEmptyPlaceholder width={48} />
          </Stack>
          <XStack w={ACTION_COLUMN_WIDTH} flexShrink={0} jc="flex-end">
            {retryButton}
          </XStack>
        </>
      ) : (
        <>
          {name}
          {retryButton}
        </>
      )}
    </ListItem>
  );
}
// The phone home's Loans section names its failed markets the same way
export const EarnDesktopLoanFailedRow = FailedMarketRow;

function MoreRows({ count, onPress }: { count: number; onPress: () => void }) {
  const earnCopy = useEarnDesktopHomeCopy();
  // Subdued until hovered, as the holdings card's "N more"
  const [isHovered, setIsHovered] = useState(false);
  return (
    <XStack
      testID="earn-desktop-loans-more"
      role="button"
      alignSelf="flex-start"
      ai="center"
      gap="$1"
      h={44}
      mx="$5"
      cursor="pointer"
      userSelect="none"
      onHoverIn={() => setIsHovered(true)}
      onHoverOut={() => setIsHovered(false)}
      onPress={onPress}
      {...buildKeyboardPressProps(onPress, 2)}
    >
      <SizableText
        size="$bodyMdMedium"
        color={isHovered ? '$text' : '$textSubdued'}
      >
        {earnCopy.showMore(count)}
      </SizableText>
      <Icon
        name="ChevronDownSmallOutline"
        size="$4"
        color={isHovered ? '$icon' : '$iconSubdued'}
      />
    </XStack>
  );
}
// The phone home's Loans tab pages its rows the same way
export const EarnDesktopLoansMoreRows = MoreRows;

/**
 * The Loans list's picks and what they leave, paged: the desktop tab and the
 * phone home's Loans tab (EarnPhoneLoansTab) filter, search and show the same
 * pairs
 */
export function useEarnLoanPairList({
  markets,
  isLoaded,
  walletNetworkGroups,
  isWalletLoaded = true,
  hasWalletError,
  retryWallet,
  hasListError,
}: {
  markets: IEarnDesktopMarketReserves[];
  isLoaded: boolean;
  walletNetworkGroups: IEarnDesktopWalletNetworkGroup[];
  isWalletLoaded?: boolean;
  hasWalletError?: boolean;
  retryWallet?: () => Promise<void>;
  hasListError?: boolean;
}) {
  const [selectedNetworkIds, setSelectedNetworkIds] = useState<string[]>([]);
  const failedMarkets = markets
    .filter(
      ({ market, reservesUnavailable }) =>
        reservesUnavailable &&
        (!selectedNetworkIds.length ||
          selectedNetworkIds.includes(market.networkId)),
    )
    .map(({ market }) => market);
  const { pairs, isStableListIn, hasStableListError, retryStableList } =
    useEarnDesktopLoanPairs(markets);
  const walletTokenKeys = useMemo(
    () => collectWalletTokenKeys(walletNetworkGroups),
    [walletNetworkGroups],
  );
  const walletPairs = useMemo(
    () => pickWalletLoanPairs(pairs, walletTokenKeys),
    [pairs, walletTokenKeys],
  );

  // Until one is picked: every collateral, and stable tokens to borrow, the
  // loan most take. "In your wallet" is one pick away
  const [pickedCollateral, setPickedCollateral] =
    useState<IEarnLoanAssetFilter>();
  const [pickedBorrow, setPickedBorrow] = useState<IEarnLoanAssetFilter>();
  const collateralFilter = pickedCollateral ?? 'all';
  const walletFilterFailed = collateralFilter === 'wallet' && hasWalletError;
  const borrowFilter = pickedBorrow ?? 'stable';
  const needsStableList = [borrowFilter, collateralFilter].some(
    (filter) => filter === 'stable' || filter === 'other',
  );
  const hasMarketError = Boolean(
    hasListError ||
    walletFilterFailed ||
    failedMarkets.length ||
    (needsStableList && hasStableListError),
  );
  const [searchText, setSearchText] = useState('');
  const [sort, setSort] = useState<{
    key: IEarnDesktopLoanSort;
    direction: 'asc' | 'desc';
  }>({ key: 'net', direction: LOAN_SORT_BEST_FIRST.net });
  const [shownCount, setShownCount] = useState(PAGE_SIZE);

  // Each list offers the groups its side has, in one order
  const collateralOptions = useMemo<IEarnLoanAssetFilter[]>(() => {
    const types = new Set(pairs.map((pair) => pair.collateral.type));
    return [
      'all',
      ...(walletPairs.length ||
      (hasWalletError && retryWallet) ||
      pickedCollateral === 'wallet'
        ? (['wallet'] as const)
        : []),
      ...ASSET_TYPE_ORDER.filter((type) => types.has(type)),
    ];
  }, [
    hasWalletError,
    pairs,
    pickedCollateral,
    retryWallet,
    walletPairs.length,
  ]);
  const borrowOptions = useMemo<IEarnLoanAssetFilter[]>(() => {
    const types = new Set(pairs.map((pair) => pair.borrow.type));
    return ['all', ...ASSET_TYPE_ORDER.filter((type) => types.has(type))];
  }, [pairs]);

  const typedPairs = useMemo(() => {
    const base = collateralFilter === 'wallet' ? walletPairs : pairs;
    return base.filter(
      (pair) =>
        (collateralFilter === 'all' ||
          collateralFilter === 'wallet' ||
          pair.collateral.type === collateralFilter) &&
        (borrowFilter === 'all' || pair.borrow.type === borrowFilter),
    );
  }, [borrowFilter, collateralFilter, pairs, walletPairs]);

  const { availableNetworkIds, networkPairCounts } = useMemo(() => {
    const counts: Record<string, number> = {};
    typedPairs.forEach((pair) => {
      counts[pair.market.networkId] = (counts[pair.market.networkId] ?? 0) + 1;
    });
    return {
      availableNetworkIds: Object.keys(counts),
      networkPairCounts: counts,
    };
  }, [typedPairs]);
  // A network the filters leave no row on lets go, so a stale pick never
  // empties the list with no way to clear it (as the phone home does)
  useEffect(() => {
    if (!availableNetworkIds.length) return;
    setSelectedNetworkIds((prev) => {
      if (!prev.length) return prev;
      const next = prev.filter((networkId) =>
        availableNetworkIds.includes(networkId),
      );
      return next.length === prev.length ? prev : next;
    });
  }, [availableNetworkIds]);

  const rows = useMemo(() => {
    const selected = new Set(selectedNetworkIds);
    const matches = typedPairs.filter(
      (pair) =>
        (selected.size === 0 || selected.has(pair.market.networkId)) &&
        loanPairMatchesSearch(pair, searchText),
    );
    return sortLoanPairs(matches, sort.key, sort.direction);
  }, [searchText, selectedNetworkIds, sort, typedPairs]);

  // A new filter or order starts from the top page again
  const resetPage = () => setShownCount(PAGE_SIZE);
  const pickCollateral = (value: IEarnLoanAssetFilter) => {
    setPickedCollateral(value);
    resetPage();
  };
  const pickBorrow = (value: IEarnLoanAssetFilter) => {
    setPickedBorrow(value);
    resetPage();
  };
  const selectNetworks = (networkIds: string[]) => {
    setSelectedNetworkIds(networkIds);
    resetPage();
  };
  const changeSearch = (text: string) => {
    setSearchText(text);
    resetPage();
  };
  const clearSearch = () => changeSearch('');
  const showMore = () => setShownCount((count) => count + PAGE_SIZE);
  const handleSort = (key: IEarnDesktopLoanSort) => {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'desc' ? 'asc' : 'desc' }
        : { key, direction: LOAN_SORT_BEST_FIRST[key] },
    );
    resetPage();
  };

  const isFiltered = Boolean(
    searchText.trim() ||
    selectedNetworkIds.length ||
    collateralFilter !== 'all' ||
    borrowFilter !== 'all',
  );
  // Reset brings back the list as it opens (every collateral, stable tokens
  // to borrow, every network, no search), so it shows only where the list is
  // elsewhere
  const canReset = Boolean(
    collateralFilter !== 'all' ||
    borrowFilter !== 'stable' ||
    selectedNetworkIds.length ||
    searchText.trim(),
  );
  const handleResetFilters = () => {
    setPickedCollateral(undefined);
    setPickedBorrow(undefined);
    setSelectedNetworkIds([]);
    setSearchText('');
    resetPage();
  };
  const isLoading =
    (!isLoaded && !pairs.length) ||
    (collateralFilter === 'wallet' &&
      !isWalletLoaded &&
      !hasWalletError &&
      !rows.length) ||
    Boolean(
      needsStableList && !isStableListIn && !hasStableListError && !rows.length,
    );
  const isSearchEmpty = Boolean(
    !isLoading &&
    !hasMarketError &&
    !rows.length &&
    searchText.trim() &&
    typedPairs.some(
      (pair) =>
        !selectedNetworkIds.length ||
        selectedNetworkIds.includes(pair.market.networkId),
    ),
  );
  const shown = rows.slice(0, shownCount);
  const moreCount = Math.min(PAGE_SIZE, rows.length - shown.length);

  useWarmPairLogos(shown);

  return {
    failedMarkets,
    pairs,
    isStableListIn,
    hasStableListError,
    retryStableList,
    collateralFilter,
    borrowFilter,
    walletFilterFailed,
    needsStableList,
    hasMarketError,
    searchText,
    sort,
    collateralOptions,
    borrowOptions,
    availableNetworkIds,
    networkPairCounts,
    selectedNetworkIds,
    typedPairs,
    rows,
    isFiltered,
    canReset,
    isLoading,
    isSearchEmpty,
    shown,
    moreCount,
    handleSort,
    handleResetFilters,
    pickCollateral,
    pickBorrow,
    selectNetworks,
    changeSearch,
    clearSearch,
    showMore,
  };
}

function useWarmPairLogos(shown: IEarnDesktopLoanPair[]) {
  // The tab reads its first rows' logos ahead: a logo never shown waits for
  // the page to scroll it into view, unless it was read ahead, and then paints
  // in its first frame
  const areLogosWarmRef = useRef(false);
  const shownLogosKey = Array.from(
    new Set(
      shown.flatMap((pair) => [
        pair.collateral.logoURI,
        pair.borrow.logoURI,
        pair.market.logoURI,
      ]),
    ),
  )
    .filter(Boolean)
    .join('\n');
  useEffect(() => {
    if (areLogosWarmRef.current || !shownLogosKey) {
      return undefined;
    }
    let isCancelled = false;
    void preloadImages(
      shownLogosKey
        .split('\n')
        .map((uri) => getTokenImagePrewarmSource({ uri })),
    ).finally(() => {
      if (!isCancelled) {
        areLogosWarmRef.current = true;
      }
    });
    return () => {
      isCancelled = true;
    };
  }, [shownLogosKey]);
}

type IBorrowTabProps = {
  isActive?: boolean;
  refreshGeneration?: number;
  markets: IEarnDesktopMarketReserves[];
  isLoaded: boolean;
  walletNetworkGroups: IEarnDesktopWalletNetworkGroup[];
  isWalletLoaded?: boolean;
  hasWalletError?: boolean;
  retryWallet?: () => Promise<void>;
  // A row opens the Loans router on its pair, on the market it shows
  onOpenPair: (pair: IEarnDesktopLoanPair) => void;
  /** The account's loans, shown over the list; each opens its market's page */
  yourLoans: IEarnDesktopYourLoansProps;
  hasListError?: boolean;
  retryList?: () => Promise<void>;
  retryFailedReserves?: () => Promise<void>;
};

function DirectoryBorrowTab(props: IBorrowTabProps) {
  const list = useEarnLoanDirectory(props);
  useWarmPairLogos(list.shown);
  return <BorrowTable {...props} list={list} />;
}

function ReserveBorrowTab(props: IBorrowTabProps) {
  const list = useEarnLoanPairList(props);
  return <BorrowTable {...props} list={list} />;
}

function BasicEarnDesktopBorrowTab(props: IBorrowTabProps) {
  const isDesktopDesign = useIsEarnDesktopDesign();
  return isEarnDesktopApiEnabled(isDesktopDesign) ? (
    <DirectoryBorrowTab {...props} />
  ) : (
    <ReserveBorrowTab {...props} />
  );
}

function BorrowTable({
  list,
  retryWallet,
  onOpenPair,
  yourLoans,
  hasListError: hasMarketListError,
  retryList: retryMarkets,
  retryFailedReserves,
}: IBorrowTabProps & {
  list:
    | ReturnType<typeof useEarnLoanDirectory>
    | ReturnType<typeof useEarnLoanPairList>;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const media = useMedia();
  const reduceMotion = useReducedMotion();
  const isWide = media.gtMd;
  const isDesktopDesign = useIsEarnDesktopDesign();

  const directory = 'retry' in list ? list : undefined;
  const legacy = 'failedMarkets' in list ? list : undefined;
  const hasListError = directory ? directory.hasError : hasMarketListError;
  const retryList = directory ? directory.retry : retryMarkets;
  const {
    collateralFilter,
    borrowFilter,
    walletFilterFailed,
    hasMarketError,
    searchText,
    sort,
    collateralOptions,
    borrowOptions,
    availableNetworkIds,
    networkPairCounts,
    selectedNetworkIds,
    rows,
    isFiltered,
    canReset,
    isLoading,
    isSearchEmpty,
    shown,
    moreCount,
    handleSort,
    handleResetFilters,
    pickCollateral,
    pickBorrow,
    selectNetworks,
    changeSearch,
    clearSearch,
    showMore,
  } = list;
  const collateralLabel = intl.formatMessage({
    id: ETranslations.defi_supply,
  });
  const borrowLabel = intl.formatMessage({ id: ETranslations.global_borrow });
  const supplyApyLabel = intl.formatMessage({
    id: ETranslations.defi_supply_apy,
  });
  const borrowApyLabel = intl.formatMessage({
    id: ETranslations.defi_borrow_apy,
  });
  // The loan every row is worked out for, named where the rate is
  const netApyLabel = earnCopy.loanNetApyHeader(
    `${EARN_DESKTOP_LOAN_LTV * 100}%`,
  );

  // Each source that failed keeps a Retry of its own, inside the table
  const errors: ReactNode[] = [];
  if (legacy?.needsStableList && legacy.hasStableListError) {
    errors.push(
      <EarnAccountMarketsError
        key="stable"
        testID="earn-loans-stable-retry"
        title={earnCopy.loadFailed}
        onRetry={legacy.retryStableList}
      />,
    );
  }
  if (walletFilterFailed && retryWallet) {
    errors.push(
      <EarnAccountMarketsError
        key="wallet"
        title={earnCopy.loadFailed}
        onRetry={retryWallet}
        testID="earn-loans-wallet-retry"
      />,
    );
  }
  if (hasListError && retryList) {
    errors.push(
      <EarnAccountMarketsError
        key="list"
        title={earnCopy.loadFailed}
        onRetry={retryList}
        testID="earn-loans-list-retry"
      />,
    );
  }
  // A market that failed keeps a row of its own that names it, the rows
  // that loaded under it
  const failedRows =
    legacy && !hasListError && retryFailedReserves
      ? legacy.failedMarkets.map((market) => (
          <FailedMarketRow
            key={buildBorrowMarketKey(market)}
            market={market}
            isWide={isWide}
            onRetry={retryFailedReserves}
          />
        ))
      : [];

  let body: ReactNode;
  if (hasMarketError && !rows.length) {
    body = (
      <>
        {failedRows}
        {errors.length || !failedRows.length ? (
          <LoansGhostFrame isWide={isWide} testID="earn-desktop-loans-failed">
            {errors.length ? (
              errors
            ) : (
              <SizableText size="$bodyMd" color="$textSubdued">
                {earnCopy.loadFailed}
              </SizableText>
            )}
          </LoansGhostFrame>
        ) : null}
      </>
    );
  } else if (isLoading) {
    body = Array.from({ length: 6 }).map((_, index) => (
      <ListItem
        key={index}
        minHeight={isWide ? DESKTOP_WIDE_ROW_HEIGHT : ROW_HEIGHT}
        gap={ROW_GAP}
      >
        <XStack flex={1} ai="center" gap="$3">
          <Skeleton w="$8" h="$8" radius="round" />
          <Skeleton w={120} h={18} borderRadius="$2" />
        </XStack>
        <Skeleton w={72} h={18} borderRadius="$2" />
      </ListItem>
    ));
  } else if (isSearchEmpty) {
    body = (
      <EarnDesktopSearchEmpty
        query={searchText}
        kind="pairs"
        testID="earn-desktop-loans-clear-search"
        onClear={clearSearch}
      >
        <PairGhostRows isWide={isWide} />
      </EarnDesktopSearchEmpty>
    );
  } else if (!rows.length) {
    // No pairs at all is missing data, not a filter's miss
    body = (
      <LoansGhostFrame isWide={isWide} testID="earn-desktop-loans-empty">
        <SizableText size="$headingMd" textAlign="center">
          {intl.formatMessage({
            id:
              isFiltered && (legacy ? legacy.pairs.length > 0 : canReset)
                ? ETranslations.global_search_no_results_title
                : ETranslations.global_no_data,
          })}
        </SizableText>
        {canReset ? (
          <Button
            testID="earn-desktop-loans-reset-filters"
            size="small"
            variant="secondary"
            onPress={handleResetFilters}
          >
            {intl.formatMessage({ id: ETranslations.global_reset })}
          </Button>
        ) : null}
      </LoansGhostFrame>
    );
  } else {
    body = (
      <>
        {errors.length ? <YStack px="$5">{errors}</YStack> : null}
        {failedRows}
        {shown.map((pair) => (
          <PairRow
            key={pair.key}
            pair={pair}
            isWide={isWide}
            onOpenPair={onOpenPair}
          />
        ))}
      </>
    );
  }

  const assetFilters = (
    <>
      <AssetFilter
        testID="earn-desktop-loans-collateral"
        label={collateralLabel}
        value={collateralFilter}
        options={collateralOptions}
        onChange={pickCollateral}
      />
      <AssetFilter
        testID="earn-desktop-loans-borrow"
        label={borrowLabel}
        value={borrowFilter}
        options={borrowOptions}
        onChange={pickBorrow}
      />
    </>
  );

  return (
    <YStack>
      <EarnDesktopYourLoans
        {...yourLoans}
        onRetry={
          legacy && hasListError && retryList ? undefined : yourLoans.onRetry
        }
      />
      <YStack gap="$4">
        <XStack ai="center" jc="space-between" gap="$4" flexWrap="wrap">
          {isWide ? (
            <XStack gap="$2">{assetFilters}</XStack>
          ) : (
            // A phone's width scrolls the pills sideways, edge to edge, as the
            // Earn tab's categories do, instead of cutting the second one
            <EarnDesktopPillScroller gap="$2">
              {assetFilters}
            </EarnDesktopPillScroller>
          )}
          <XStack ai="center" gap="$3" w={isWide ? undefined : '100%'}>
            <NetworkFilterControl
              testID="earn-desktop-loans-network-filter"
              PillComponent={isWide ? NetworkFilterPill : undefined}
              availableNetworkIds={availableNetworkIds}
              selectedNetworkIds={selectedNetworkIds}
              networkAssetCounts={networkPairCounts}
              countLabel={earnCopy.networkPairs}
              onSelectionChange={selectNetworks}
              triggerProps={{
                ...NETWORK_TRIGGER_PROPS,
                bg: selectedNetworkIds.length ? '$bgActive' : '$bgSubdued',
                hoverStyle: selectedNetworkIds.length
                  ? undefined
                  : { bg: '$bgHover' },
                ...(reduceMotion ? undefined : HOVER_MOTION),
              }}
            />
            <EarnDesktopSearchField
              testID="earn-desktop-loans-search"
              value={searchText}
              isWide={isWide}
              onChangeText={changeSearch}
            />
          </XStack>
        </XStack>
        {/* The table keeps its header whatever it shows: rows, their
            shapes while they load, or what is missing and what to do */}
        <YStack mx="$-5" testID="earn-desktop-loans-table">
          <YStack
            testID="earn-desktop-loans-header"
            {...(isDesktopDesign ? PINNED_HEADER : undefined)}
          >
            <ListItem gap={ROW_GAP} minHeight="$8">
              {isWide ? (
                <>
                  <Stack {...COLUMNS.collateral}>
                    <HeaderLabel>{collateralLabel}</HeaderLabel>
                  </Stack>
                  <Stack {...COLUMNS.borrow}>
                    <HeaderLabel>{borrowLabel}</HeaderLabel>
                  </Stack>
                  <Stack {...COLUMNS.market}>
                    <HeaderLabel>
                      {intl.formatMessage({ id: ETranslations.global_market })}
                    </HeaderLabel>
                  </Stack>
                  <Stack {...COLUMNS.supply}>
                    <EarnDesktopSortLabel
                      sort="supply"
                      current={sort}
                      onPress={handleSort}
                      testID="earn-desktop-loans-sort-supply"
                    >
                      {supplyApyLabel}
                    </EarnDesktopSortLabel>
                  </Stack>
                  <Stack {...COLUMNS.borrowApy}>
                    <EarnDesktopSortLabel
                      sort="borrow"
                      current={sort}
                      onPress={handleSort}
                      testID="earn-desktop-loans-sort-borrow"
                    >
                      {borrowApyLabel}
                    </EarnDesktopSortLabel>
                  </Stack>
                </>
              ) : (
                <Stack flex={1} minWidth={0}>
                  <HeaderLabel>{`${collateralLabel} / ${borrowLabel}`}</HeaderLabel>
                </Stack>
              )}
              <XStack
                {...(isWide ? COLUMNS.net : { flexShrink: 0 })}
                ai="center"
                jc="flex-end"
                gap="$1"
              >
                {/* The label's hint opens on hover or focus only, so the phone
                    layout keeps the (i) a tap opens */}
                {isDesktopDesign ? null : <NetApyInfo />}
                <EarnDesktopSortLabel
                  sort="net"
                  current={sort}
                  onPress={handleSort}
                  testID="earn-desktop-loans-sort-net"
                  hint={
                    isDesktopDesign
                      ? earnCopy.loanNetApyInfo(
                          `${EARN_DESKTOP_LOAN_LTV * 100}%`,
                        )
                      : undefined
                  }
                >
                  {netApyLabel}
                </EarnDesktopSortLabel>
              </XStack>
              <Stack w={isWide ? ACTION_COLUMN_WIDTH : '$5'} flexShrink={0} />
            </ListItem>
          </YStack>
          {body}
          {moreCount > 0 ? (
            <MoreRows count={moreCount} onPress={showMore} />
          ) : null}
        </YStack>
      </YStack>
    </YStack>
  );
}

export const EarnDesktopBorrowTab = memo(BasicEarnDesktopBorrowTab);
