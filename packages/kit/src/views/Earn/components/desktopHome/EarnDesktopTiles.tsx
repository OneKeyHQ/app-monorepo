import type { ReactNode } from 'react';
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Icon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import { NetworkAvatar } from '@onekeyhq/kit/src/components/NetworkAvatar';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { EarnNavigation } from '../../earnUtils';
import { useEarnAllProtocols } from '../../hooks/useEarnAllProtocols';
import { useWarmOffersDeposit } from '../../pages/EarnRouter/useWarmOffersDeposit';
import { EarnGuidePulse } from '../phoneGuide/EarnGuidePulse';
import { EarnGuideEntryCard } from '../phoneGuide/EarnPhoneGuideCard';

import {
  compareCatalogValues,
  getCatalogDepositRoute,
  isCatalogEntryAvailable,
} from './desktopCatalog';
import { EarnAccountMarketsError } from './EarnAccountMarketsError';
import {
  EarnDesktopLoanNetApy,
  EarnDesktopLoanPairIcons,
  useEarnDesktopLoanPairs,
  warmEarnLoanRouter,
} from './EarnDesktopBorrowTab';
import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import {
  EarnDesktopHoldCard,
  EarnDesktopHoldCardSkeleton,
  OfferRate,
} from './EarnDesktopHoldCard';
import {
  EARN_DESKTOP_LOAN_LTV,
  buildOfferRows,
  collectTokenOffers,
  pickEarnHomeTrendingRows,
  pickHomeOfferSlot,
  pickLoanPreviewPairs,
} from './earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import {
  EarnDesktopSurfaceProvider,
  SurfaceToken,
  buildKeyboardPressProps,
  usePressableSurface,
} from './earnDesktopPressable';
import { SkeletonLine } from './EarnDesktopProtocolSplit';
import { findGuideEntryRowKey } from './earnGuide.utils';
import { renderEarnBonusMark } from './renderEarnBonusMark';
import { useEarnDesktopSurfaces } from './useEarnDesktopSurfaces';
import { useEarnLoanPreview } from './useEarnLoanDirectory';

import type { IDesktopCatalogRow } from './desktopCatalog';
import type {
  IEarnDesktopHoldOffer,
  IEarnDesktopHoldRow,
  IEarnDesktopLendingOffer,
  IEarnDesktopLoanPair,
  IEarnDesktopMarketReserves,
  IEarnDesktopOfferKind,
  IEarnDesktopOfferRow,
} from './earnDesktopHome.utils';
import type { IEarnGuideHome } from './useEarnGuideHome';

const ROW_LIMIT = 3;
const ROW_HEIGHT = 48;

// A second line that repeats the first ("sUSD3" under "sUSD3") says nothing
const distinctName = (name: string | undefined, symbol: string) =>
  name && name.trim().toLowerCase() !== symbol.trim().toLowerCase()
    ? name
    : undefined;

// ---------- Tile parts ----------

// One column of the tile row; the frame inside grows to the row's height
// What stands under the hero changes as the page loads: the loading tiles,
// then the holdings or the offers. When the new content's height differs,
// the box eases to it instead of moving the page at once: on a phone a
// holding with a badge takes a line more than its loading tile did
const SWAP_EASE_MS = 250;

function SwapHeightEase({
  contentKey,
  children,
}: {
  contentKey: string;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const boxRef = useRef<IElement>(null);
  const keyRef = useRef(contentKey);
  // The content's own height as last laid out
  const heightRef = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const box = boxRef.current as HTMLElement | null;
    if (!box?.getBoundingClientRect) {
      return undefined;
    }
    if (keyRef.current === contentKey) {
      heightRef.current = box.getBoundingClientRect().height;
      return undefined;
    }
    keyRef.current = contentKey;
    // Mid-ease the box shows the height it is pinned to
    const from = box.style.height
      ? box.getBoundingClientRect().height
      : heightRef.current;
    const release = () =>
      ['transition', 'height', 'overflow'].forEach((property) =>
        box.style.removeProperty(property),
      );
    release();
    const to = box.getBoundingClientRect().height;
    heightRef.current = to;
    if (reduceMotion || from === undefined || Math.abs(from - to) < 1) {
      return undefined;
    }
    box.style.overflow = 'hidden';
    box.style.height = `${from}px`;
    void box.offsetHeight;
    box.style.transition = `height ${SWAP_EASE_MS}ms cubic-bezier(0.2, 0, 0, 1)`;
    box.style.height = `${to}px`;
    const timer = setTimeout(release, SWAP_EASE_MS + 50);
    return () => clearTimeout(timer);
  }, [contentKey, reduceMotion]);
  return (
    <YStack
      ref={boxRef}
      onLayout={(event) => {
        if (!(boxRef.current as HTMLElement | null)?.style?.height) {
          heightRef.current = event.nativeEvent.layout.height;
        }
      }}
    >
      {children}
    </YStack>
  );
}

function TileSlot({ children }: { children: ReactNode }) {
  return (
    <YStack flex={1} flexBasis={0} minWidth={0}>
      {children}
    </YStack>
  );
}

function TileFrame({ children }: { children: ReactNode }) {
  const surfaces = useEarnDesktopSurfaces();
  return (
    // The last row's text sits as far from the bottom edge as the title does
    // from the top
    <YStack
      flexGrow={1}
      bg={surfaces.rest}
      borderRadius="$5"
      borderCurve="continuous"
      px="$4"
      pt="$4"
      pb="$4"
    >
      {children}
    </YStack>
  );
}

function TileHead({
  title,
  caption,
  onPress,
}: {
  title: string;
  /** What the rows' rate is, on the right, as the Loans list's header says */
  caption?: string;
  onPress?: () => void;
}) {
  // Subdued until hovered, the way the tabs below brighten
  const [isHovered, setIsHovered] = useState(false);
  const head = (
    <XStack
      ai="center"
      gap="$1"
      alignSelf="flex-start"
      // oxlint-disable-next-line onekey/no-unsafe-android-fabric-flattening -- EarnHome only mounts these tiles outside native.
      {...(onPress
        ? {
            role: 'button' as const,
            cursor: 'pointer' as const,
            userSelect: 'none' as const,
            borderRadius: '$1' as const,
            pressStyle: { opacity: 0.6 },
            onHoverIn: () => setIsHovered(true),
            onHoverOut: () => setIsHovered(false),
            onPress,
          }
        : undefined)}
      {...buildKeyboardPressProps(onPress, 2)}
    >
      <SizableText
        size="$bodyMdMedium"
        color={isHovered ? '$text' : '$textSubdued'}
      >
        {title}
      </SizableText>
      {onPress ? (
        <Icon
          name="ChevronRightSmallOutline"
          size="$4"
          color={isHovered ? '$icon' : '$iconSubdued'}
        />
      ) : null}
    </XStack>
  );
  if (!caption) {
    return head;
  }
  return (
    <XStack ai="center" jc="space-between" gap="$3">
      {head}
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {caption}
      </SizableText>
    </XStack>
  );
}

function TileRow({
  icon,
  primary,
  secondary,
  right,
  testID,
  onPress,
  onWarm,
}: {
  icon: ReactNode;
  primary: ReactNode;
  secondary?: ReactNode;
  right?: ReactNode;
  testID?: string;
  onPress?: () => void;
  /** Gets what the row opens ready while the pointer rests on it */
  onWarm?: () => void;
}) {
  // Opaque card steps rather than a translucent wash, so the network badges'
  // rings take the row's color as it changes
  const { surface, isActive, handlers } = usePressableSurface(!!onPress);
  const reduceMotion = useReducedMotion();
  return (
    <EarnDesktopSurfaceProvider value={surface}>
      <XStack
        testID={testID}
        ai="center"
        gap="$3"
        minHeight={ROW_HEIGHT}
        // Eases with the badges' rings, which ease the same way
        transition={reduceMotion ? undefined : 'quick'}
        animateOnly={ANIMATE_ONLY_BG_COLOR}
        // oxlint-disable-next-line onekey/no-unsafe-android-fabric-flattening -- EarnHome only mounts these tiles outside native.
        {...(onPress
          ? {
              // Highlights like the table rows. The negative margin lets the
              // highlight reach into the tile's padding while the content
              // stays in line with the tile's title
              role: 'button' as const,
              px: '$2',
              mx: '$-2',
              borderRadius: '$3',
              borderCurve: 'continuous' as const,
              bg: isActive ? surface : undefined,
              cursor: 'pointer' as const,
              userSelect: 'none' as const,
              onPress,
              ...handlers,
              onHoverIn: () => {
                handlers?.onHoverIn();
                onWarm?.();
              },
            }
          : undefined)}
        {...buildKeyboardPressProps(onPress)}
      >
        {icon}
        <YStack flex={1} minWidth={0}>
          {primary}
          {secondary}
        </YStack>
        {right ? (
          <XStack flexShrink={0} ai="center">
            {right}
          </XStack>
        ) : null}
      </XStack>
    </EarnDesktopSurfaceProvider>
  );
}

function RowText({
  children,
  subdued,
}: {
  children: ReactNode;
  subdued?: boolean;
}) {
  return (
    <SizableText
      size={subdued ? '$bodySm' : '$bodyMdMedium'}
      color={subdued ? '$textSubdued' : '$text'}
      numberOfLines={1}
    >
      {children}
    </SizableText>
  );
}

// A loaded tile's boxes, so the row keeps its height when the data lands
function TileSkeleton() {
  return (
    <TileFrame>
      {/* In the title's line, then the rows' two lines */}
      <SkeletonLine height={20} width={88} barHeight={14} />
      <YStack mt="$2">
        {Array.from({ length: ROW_LIMIT }).map((_, index) => (
          <XStack key={index} ai="center" gap="$3" h={ROW_HEIGHT}>
            <Skeleton w="$8" h="$8" radius="round" />
            <YStack flex={1}>
              <SkeletonLine height={20} width="70%" barHeight={14} />
              <SkeletonLine height={16} width="40%" barHeight={12} />
            </YStack>
          </XStack>
        ))}
      </YStack>
    </TileFrame>
  );
}

// ---------- Offers for empty tiles ----------

function compareOffers(a: IEarnDesktopHoldOffer, b: IEarnDesktopHoldOffer) {
  return compareCatalogValues(
    a.catalogOffer?.rate?.value,
    b.catalogOffer?.rate?.value,
    true,
  );
}

// Both preview cards show a single network on each row. Keep the selected
// offer's identity, including the vault or lending reserve, for the modal.
function getCatalogPreviews(
  rows: IDesktopCatalogRow[],
  hasGuideEntry: boolean,
) {
  const trending: IEarnDesktopOfferRow[] = [];
  const fixed: IEarnDesktopOfferRow[] = [];
  for (const { item, asset, offers } of rows) {
    const byNetwork = new Map<string, IEarnDesktopOfferRow>();
    offers.forEach((offer) => {
      const entry = offer.catalogOffer;
      if (!entry || !isCatalogEntryAvailable(entry)) return;
      const { networkId } = entry;
      let row = byNetwork.get(networkId);
      if (!row) {
        row = {
          key: JSON.stringify([item.assetId, item.productType, networkId]),
          networkId,
          asset,
          offers: [],
          tvl: 0,
        };
        byNetwork.set(networkId, row);
      }
      row.offers.push(offer);
      // As in buildOfferRows, only protocol TVL contributes to Trending.
      if (entry.kind === 'protocol' && entry.tvlFiatValue !== null) {
        row.tvl += Number(entry.tvlFiatValue);
      }
    });
    for (const row of byNetwork.values()) {
      row.offers.sort(compareOffers);
      (item.productType === 'fixed' ? fixed : trending).push(row);
    }
  }
  return {
    trending: pickEarnHomeTrendingRows({
      rows: trending,
      count: ROW_LIMIT,
      findPinnedKey: hasGuideEntry ? findGuideEntryRowKey : undefined,
    }),
    fixed: fixed
      .toSorted((a, b) => compareOffers(a.offers[0], b.offers[0]))
      .slice(0, ROW_LIMIT),
  };
}

// A token on one network: its chain on the icon, the best rate there
function NetworkOfferRow({
  row,
  onPress,
  onWarm,
}: {
  row: IEarnDesktopOfferRow;
  onPress: () => void;
  onWarm: () => void;
}) {
  const [best] = row.offers;
  const symbol = earnUtils.getDisplaySymbol(row.asset);
  // The rate shown is the best offer's, so its badge (a bonus) is too
  const bonus = best.catalogOffer?.bonusLabel;
  const protocolBadges =
    best.kind === 'protocol' ? best.item.provider.badges : undefined;
  const badges = bonus
    ? [{ tagKey: 'earn_bonus', tag: bonus }]
    : protocolBadges;
  return (
    <TileRow
      testID={`earn-desktop-offer-${row.networkId}-${row.asset.symbol}`}
      onPress={onPress}
      onWarm={onWarm}
      icon={
        <SurfaceToken
          size="md"
          tokenImageUri={row.asset.logoURI}
          networkId={row.networkId}
        />
      }
      primary={
        <XStack ai="center" gap="$2" minWidth={0}>
          <SizableText size="$bodyMdMedium" numberOfLines={1} flexShrink={1}>
            {symbol}
          </SizableText>
          {renderEarnBonusMark(badges)}
        </XStack>
      }
      secondary={
        distinctName(row.asset.name, symbol) ? (
          <RowText subdued>{row.asset.name}</RowText>
        ) : undefined
      }
      right={<OfferRate offer={best} size="$bodyMdMedium" showsUnit />}
    />
  );
}

type IOfferLists = {
  trending: IEarnDesktopOfferRow[];
  fixed: IEarnDesktopOfferRow[];
  loans: IEarnDesktopLoanPair[];
};

// The guide's entry card on its Trending row (D120)
type IOfferTileGuideEntry = {
  rowKey: string;
  card: ReactNode;
  /** While the card shows with a wallet, the row opens the guide's window */
  onPressRow?: () => void;
};

// A Trending row's highlight reaches 8 px into the tile's padding; the
// guide's ring goes round it
const GUIDE_ROW_RING = { x: -8, y: 0 };
// The entry card's pointer at the row's token
const GUIDE_ENTRY_ARROW_OFFSET = 10;

type IOfferTileActions = {
  /** The Trending card's title: the Earn tab */
  onOpenTokens: () => void;
  /** The Fixed Income card's title: the Earn tab on Fixed Income */
  onOpenFixedIncome: () => void;
  /** The Loans card's title: the Loans tab */
  onOpenLoans: () => void;
  /** A token row: the Earn window on every network, at the row's offer */
  onOpenOfferRow: (row: IEarnDesktopOfferRow) => void;
  onWarmOfferRow: (row: IEarnDesktopOfferRow) => void;
  /** A pair row: the Loans window on that pair */
  onOpenLoanPair: (pair: IEarnDesktopLoanPair) => void;
};

// A card is its title over three rows; the rows say the rates. Every row
// opens a window on what it shows, as the holdings' rows do
function OfferTile({
  kind,
  lists,
  actions,
  guideEntry,
}: {
  kind: IEarnDesktopOfferKind;
  lists: IOfferLists;
  actions: IOfferTileActions;
  guideEntry?: IOfferTileGuideEntry;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const { trending, fixed, loans } = lists;

  if (kind === 'trending' || kind === 'fixedIncome') {
    const isTrending = kind === 'trending';
    const rows = isTrending ? trending : fixed;
    if (!rows.length) {
      return <TileSkeleton />;
    }
    return (
      <TileFrame>
        <TileHead
          title={intl.formatMessage({
            id: isTrending
              ? ETranslations.trending_tokens__title
              : ETranslations.earn_fixed_income,
          })}
          onPress={
            isTrending ? actions.onOpenTokens : actions.onOpenFixedIncome
          }
        />
        <YStack mt="$2">
          {rows.map((row) => {
            const entry =
              isTrending && row.key === guideEntry?.rowKey
                ? guideEntry
                : undefined;
            const offerRow = (
              <NetworkOfferRow
                key={row.key}
                row={row}
                onPress={
                  entry?.onPressRow ?? (() => actions.onOpenOfferRow(row))
                }
                onWarm={() => actions.onWarmOfferRow(row)}
              />
            );
            if (!entry) return offerRow;
            return (
              // Over the rows and the sections below, the card hangs under
              // its row
              <YStack key={row.key} position="relative" zIndex={41}>
                <EarnGuidePulse
                  isActive
                  ringInset={GUIDE_ROW_RING}
                  testID="earn-guide-entry-ring"
                >
                  {offerRow}
                </EarnGuidePulse>
                <YStack
                  position="absolute"
                  top="100%"
                  left={0}
                  pt="$2"
                  zIndex={70}
                >
                  {entry.card}
                </YStack>
              </YStack>
            );
          })}
        </YStack>
      </TileFrame>
    );
  }

  if (kind === 'borrow') {
    if (!loans.length) {
      return <TileSkeleton />;
    }
    return (
      <TileFrame>
        <TileHead
          title={intl.formatMessage({ id: ETranslations.earn_loans__action })}
          caption={earnCopy.loanNetApyHeader(`${EARN_DESKTOP_LOAN_LTV * 100}%`)}
          onPress={actions.onOpenLoans}
        />
        <YStack mt="$2">
          {loans.map((pair) => (
            <TileRow
              key={pair.key}
              testID={`earn-desktop-loan-card-${pair.key}`}
              onPress={() => actions.onOpenLoanPair(pair)}
              onWarm={warmEarnLoanRouter}
              icon={<EarnDesktopLoanPairIcons pair={pair} />}
              primary={
                <RowText>{`${pair.collateral.symbol} / ${pair.borrow.symbol}`}</RowText>
              }
              secondary={
                <XStack ai="center" gap="$1" minWidth={0}>
                  <NetworkAvatar
                    networkId={pair.market.networkId}
                    size="$3.5"
                  />
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    numberOfLines={1}
                    flexShrink={1}
                  >
                    {pair.marketLabel}
                  </SizableText>
                </XStack>
              }
              right={
                <EarnDesktopLoanNetApy
                  value={pair.netApy}
                  size="$bodyMdMedium"
                />
              }
            />
          ))}
        </YStack>
      </TileFrame>
    );
  }

  return null;
}

// ---------- Under the hero ----------

const OFFER_KINDS: IEarnDesktopOfferKind[] = [
  'trending',
  'fixedIncome',
  'borrow',
];

/**
 * What the wallet holds and can earn on comes first. An account with no
 * positions and nothing Earn takes gets the offers a new account sees
 * instead; one with positions gets neither.
 */
function BasicEarnDesktopTiles({
  isActive = true,
  markets,
  isMarketsLoaded,
  refreshGeneration,
  catalogRows,
  holdRows,
  hasPositions,
  isLoading,
  trendingAssets,
  fixedRateAssets,
  isTrendingLoading,
  isFixedRateLoading,
  lendingOffers,
  onOpenLoans,
  onOpenTokens,
  onOpenFixedIncome,
  onOpenHoldRow,
  onOpenLoanPair,
  guide,
}: {
  isActive?: boolean;
  markets: IEarnDesktopMarketReserves[];
  isMarketsLoaded: boolean;
  refreshGeneration?: number;
  catalogRows?: IDesktopCatalogRow[];
  holdRows: IEarnDesktopHoldRow[];
  /** The offer cards are for an account without positions only */
  hasPositions: boolean;
  /** Until the wallet, the Earn lists and the markets have each answered */
  isLoading: boolean;
  trendingAssets: IEarnAvailableAsset[];
  fixedRateAssets: IEarnAvailableAsset[];
  isTrendingLoading: boolean;
  isFixedRateLoading: boolean;
  lendingOffers: Map<string, IEarnDesktopLendingOffer[]>;
  onOpenLoans: () => void;
  onOpenTokens: () => void;
  onOpenFixedIncome: () => void;
  onOpenHoldRow: (row: IEarnDesktopHoldRow) => void;
  onOpenLoanPair: (pair: IEarnDesktopLoanPair) => void;
  /** The guide: its entry card on the Trending USDC row (D120) */
  guide?: IEarnGuideHome;
}) {
  const media = useMedia();
  const navigation = useAppNavigation();
  const warmDeposit = useWarmOffersDeposit();
  // Every protocol's rate and TVL in one list, the one the Earn table reads.
  // Trending and Fixed Income wait for it: without it their rows would be
  // the lending rates alone, in no order
  const { providers, isSettled } = useEarnAllProtocols({
    enabled: catalogRows === undefined,
  });
  const isProtocolsSettled = catalogRows !== undefined || isSettled;
  const protocolsBySymbol = useMemo(() => {
    const bySymbol = new Map<string, IStakeProtocolListItem[]>();
    providers.forEach(({ tokens }) =>
      tokens.forEach(({ symbol, item }) => {
        const key = symbol.toLowerCase();
        bySymbol.set(key, [...(bySymbol.get(key) ?? []), item]);
      }),
    );
    return bySymbol;
  }, [providers]);
  const slot = pickHomeOfferSlot({
    isLoading,
    holdRowCount: holdRows.length,
    hasPositions,
  });
  const directory = useEarnLoanPreview(
    Boolean(catalogRows && isActive && slot === 'offers'),
    ROW_LIMIT,
    refreshGeneration,
  );
  const { pairs, isStableListIn, hasStableListError, retryStableList } =
    useEarnDesktopLoanPairs(markets, !catalogRows);
  const loans = useMemo(() => {
    if (catalogRows) return directory.loans;
    return isStableListIn ? pickLoanPreviewPairs(pairs, ROW_LIMIT) : [];
  }, [catalogRows, directory.loans, pairs, isStableListIn]);
  const isLoanPreviewLoading = catalogRows
    ? directory.isLoading
    : !isMarketsLoaded || !isStableListIn;
  const hasLoanPreviewError = catalogRows
    ? directory.hasError
    : hasStableListError;
  const retryLoanPreview = catalogRows ? directory.retry : retryStableList;
  const hasGuideEntry = Boolean(guide?.entry);
  const previews = useMemo(
    () =>
      catalogRows ? getCatalogPreviews(catalogRows, hasGuideEntry) : undefined,
    [catalogRows, hasGuideEntry],
  );
  const offerLists = useMemo<IOfferLists>(() => {
    if (previews) return { ...previews, loans };
    if (!protocolsBySymbol.size) {
      return { trending: [], fixed: [], loans };
    }
    return {
      // The most deposited first, the guide's USDC among them while its
      // entry card shows (D120); Fixed Income's best rate first
      trending: pickEarnHomeTrendingRows({
        rows: buildOfferRows({
          assets: trendingAssets,
          protocolsBySymbol,
          lendingOffers,
          isFixedRate: false,
        }),
        count: ROW_LIMIT,
        findPinnedKey: hasGuideEntry ? findGuideEntryRowKey : undefined,
      }),
      fixed: buildOfferRows({
        assets: fixedRateAssets,
        protocolsBySymbol,
        lendingOffers,
        isFixedRate: true,
      })
        .toSorted((a, b) => b.offers[0].apr - a.offers[0].apr)
        .slice(0, ROW_LIMIT),
      loans,
    };
  }, [
    fixedRateAssets,
    hasGuideEntry,
    lendingOffers,
    loans,
    previews,
    protocolsBySymbol,
    trendingAssets,
  ]);

  // Every offer for a row's token on every network, of either kind: the
  // window opens on All networks at the offer the row shows (D210), as a
  // holding's row opens it
  const tokenOffersOf = useCallback(
    (row: IEarnDesktopOfferRow): IEarnDesktopHoldOffer[] => {
      const symbolKey = row.asset.symbol.toLowerCase();
      return collectTokenOffers({
        protocols: (protocolsBySymbol.get(symbolKey) ?? []).filter(
          (item) =>
            item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly,
        ),
        lendingOffers: lendingOffers.get(symbolKey) ?? [],
      });
    },
    [lendingOffers, protocolsBySymbol],
  );
  const actions = useMemo<IOfferTileActions>(
    () => ({
      onOpenTokens,
      onOpenFixedIncome,
      onOpenLoans,
      onOpenLoanPair,
      onOpenOfferRow: (row) =>
        EarnNavigation.pushToEarnOffersDeposit(navigation, {
          symbol: row.asset.symbol,
          networkId: row.networkId,
          logoURI: row.asset.logoURI,
          assetId: row.offers[0]?.catalogAsset?.assetId,
          offerKey: row.offers[0]?.key,
          depositRoute: getCatalogDepositRoute(row.offers[0]),
          allNetworks: true,
        }),
      onWarmOfferRow: (row) => {
        if (catalogRows) return;
        warmDeposit({
          symbol: row.asset.symbol,
          networkId: row.networkId,
          offers: tokenOffersOf(row),
          offerKey: row.offers[0]?.key,
          allNetworks: true,
        });
      },
    }),
    [
      catalogRows,
      tokenOffersOf,
      navigation,
      onOpenFixedIncome,
      onOpenLoanPair,
      onOpenLoans,
      onOpenTokens,
      warmDeposit,
    ],
  );

  const guideRowKey = useMemo(
    () => findGuideEntryRowKey(offerLists.trending),
    [offerLists.trending],
  );
  const renderGuideEntry = (isPointed: boolean) =>
    guide?.entry ? (
      <EarnGuideEntryCard
        hasWallet={guide.entry === 'wallet'}
        arrow={isPointed ? 'up' : undefined}
        arrowOffset={GUIDE_ENTRY_ARROW_OFFSET}
        onEarn={guide.onEarn}
        onConnectWallet={guide.onConnectWallet}
        onClose={guide.onFold}
      />
    ) : null;

  if (slot === 'skeleton') {
    return (
      <SwapHeightEase contentKey="loading">
        <EarnDesktopHoldCardSkeleton />
      </SwapHeightEase>
    );
  }
  if (slot === 'holdings') {
    return (
      <SwapHeightEase contentKey="holdings">
        <YStack gap="$4">
          <EarnDesktopHoldCard rows={holdRows} onOpenRow={onOpenHoldRow} />
          {/* No Trending card here: the entry card stands on its own */}
          {renderGuideEntry(false)}
        </YStack>
      </SwapHeightEase>
    );
  }
  if (slot === 'none') {
    return null;
  }

  // An offer whose list loaded empty, or failed, drops its card rather than
  // shimmering forever
  const isOfferUnavailable = (kind: IEarnDesktopOfferKind) => {
    if (kind === 'trending') {
      return (
        !offerLists.trending.length && !isTrendingLoading && isProtocolsSettled
      );
    }
    if (kind === 'fixedIncome') {
      return (
        !offerLists.fixed.length && !isFixedRateLoading && isProtocolsSettled
      );
    }
    if (kind === 'borrow') {
      return (
        !hasLoanPreviewError &&
        !offerLists.loans.length &&
        !isLoanPreviewLoading
      );
    }
    return true;
  };
  // The entry card on the Trending USDC row; without one, under the cards
  // once Trending has its rows
  const isTrendingShown = !isOfferUnavailable('trending');
  const guideEntry: IOfferTileGuideEntry | undefined =
    guide?.entry && isTrendingShown && guideRowKey
      ? {
          rowKey: guideRowKey,
          card: renderGuideEntry(true),
          onPressRow: guide.entry === 'wallet' ? guide.onEarn : undefined,
        }
      : undefined;
  const isTrendingPending = isTrendingShown && !offerLists.trending.length;
  const looseGuideEntry =
    guideEntry || isTrendingPending ? null : renderGuideEntry(false);
  const tiles = OFFER_KINDS.filter((kind) => !isOfferUnavailable(kind)).map(
    (kind) => (
      <TileSlot key={kind}>
        {kind === 'borrow' && hasLoanPreviewError ? (
          <EarnAccountMarketsError
            testID="earn-tiles-loans-retry"
            onRetry={retryLoanPreview}
          />
        ) : null}
        {kind !== 'borrow' ||
        !hasLoanPreviewError ||
        offerLists.loans.length ? (
          <OfferTile
            kind={kind}
            lists={offerLists}
            actions={actions}
            guideEntry={kind === 'trending' ? guideEntry : undefined}
          />
        ) : null}
      </TileSlot>
    ),
  );
  // Three across from 1024; two on a tablet; one a row on a phone
  let perRow = 1;
  if (media.gtLg) {
    perRow = Math.max(tiles.length, 1);
  } else if (media.gtMd) {
    perRow = 2;
  }
  const rows: ReactNode[][] = [];
  for (let index = 0; index < tiles.length; index += perRow) {
    rows.push(tiles.slice(index, index + perRow));
  }
  return (
    <SwapHeightEase contentKey="offers">
      <YStack gap="$4">
        {rows.map((rowTiles, rowIndex) => (
          <XStack key={rowIndex} gap="$4">
            {rowTiles}
            {Array.from({ length: perRow - rowTiles.length }).map(
              (_, index) => (
                <TileSlot key={`spacer-${index}`}>{null}</TileSlot>
              ),
            )}
          </XStack>
        ))}
        {looseGuideEntry}
      </YStack>
    </SwapHeightEase>
  );
}

export const EarnDesktopTiles = memo(BasicEarnDesktopTiles);
