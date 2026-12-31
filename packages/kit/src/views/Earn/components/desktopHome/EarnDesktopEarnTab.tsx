import type { ReactNode } from 'react';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Badge,
  Button,
  Icon,
  SizableText,
  Skeleton,
  Stack,
  View,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import {
  ANIMATE_ONLY_HEIGHT,
  ANIMATE_ONLY_OPACITY,
} from '@onekeyhq/components/src/utils/animationConstants';
import { Currency } from '@onekeyhq/kit/src/components/Currency';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { NetworkAvatarGroup } from '@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import {
  getEarnProviderDisplayName,
  normalizeToEarnProvider,
} from '@onekeyhq/shared/types/earn/earnProvider.constants';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { EarnText } from '../../../Staking/components/ProtocolDetails/EarnText';
import { EarnNavigation } from '../../earnUtils';
import { useEarnAllProtocols } from '../../hooks/useEarnAllProtocols';
import { getEarnAssetClassLabel } from '../../pages/EarnAssetSelect/earnAssetClassLabel';
import { EARN_ASSET_CLASS_ORDER } from '../../pages/EarnAssetSelect/earnAssetSelect.utils';
import { useWarmOffersDeposit } from '../../pages/EarnRouter/useWarmOffersDeposit';
import { EarnTestIDs } from '../../testIDs';
import {
  LIST_FOLD_MS,
  LIST_HIDDEN_STYLE,
  getListHeightTransition,
  getListRowMotion,
} from '../../utils/earnListMotion';
import { formatEarnMaturity } from '../../utils/earnMaturity';
import { earnPortfolioAccountScope } from '../../utils/portfolioAccountScope';
import {
  USD_AI_OTHER_STRATEGY_LABEL,
  USD_AI_OTHER_STRATEGY_SUBTITLE,
  USD_AI_USDC_PAY_KEY,
  fetchUSDaiOtherStrategyProtocols,
  filterUSDaiOtherStrategyProtocols,
} from '../../utils/usdAiOtherStrategy';
import { AprText } from '../AprText';
import { EarnListEmptyState } from '../EarnListEmptyState';
import { NetworkFilterControl } from '../NetworkFilterControl';
import { NetworkFilterPill } from '../NetworkFilterPill';
import {
  answerEarnHomeRequest,
  isEarnHomeRequestAnswered,
} from '../phoneHome/earnHomeRequestStore';

import {
  compareCatalogValues,
  getCatalogDepositRoute,
  getCatalogDeposits,
  getCatalogMaturity,
  getCatalogProviderName,
  getOfferRateLabel,
  isCatalogEntryAvailable,
  sortTokenOffers,
} from './desktopCatalog';
import { EarnAccountMarketsError } from './EarnAccountMarketsError';
import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import {
  buildNetworkView,
  buildTokenOffers,
  collectTokenOffers,
  findPositionDeposit,
  getAssetSortApr,
  getLoanAssetType,
  sortEarnRowsByDefault,
  widenAssetAprWithLending,
} from './earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import { EarnDesktopPillScroller } from './EarnDesktopPillScroller';
import {
  EarnDesktopSurfaceProvider,
  SurfaceToken,
  buildKeyboardPressProps,
  usePressableSurface,
} from './earnDesktopPressable';
import { EarnDesktopSearchEmpty } from './EarnDesktopSearchEmpty';
import { EarnDesktopSearchField } from './EarnDesktopSearchField';
import { EarnDesktopSortLabel } from './EarnDesktopSortLabel';
import { warmEarnProtocolDetails, warmLendingReserve } from './earnDesktopWarm';
import { EarnMoreToggle } from './EarnMoreToggle';
import { renderEarnBonusMark } from './renderEarnBonusMark';
import { useStableItems } from './useContentStable';
import { useDesktopCatalog } from './useDesktopCatalog';
import { useEarnDesktopFadeIn } from './useEarnDesktopFadeIn';
import { useEarnDesktopScrollPin } from './useEarnDesktopScrollPin';
import { useEarnDesktopSurfaces } from './useEarnDesktopSurfaces';
import {
  type IEarnTableCatalogStates,
  useEarnStableAssetList,
} from './useEarnPageAvailableAssets';
import { useTokenOfferProtocols } from './useTokenOfferProtocols';

import type { IDesktopCatalogRow } from './desktopCatalog';
import type {
  IEarnDesktopLendingOffer,
  IEarnDesktopLoanAssetType,
  IEarnDesktopNetworkView,
  IEarnDesktopOpenRequest,
  IEarnDesktopPortfolioDeposits,
  IEarnDesktopTokenOffer,
  IEarnDesktopWalletHolding,
} from './earnDesktopHome.utils';
import type { IEarnDesktopSortState } from './EarnDesktopSortLabel';
import type { IEarnDesktopAccountMarket } from './useEarnDesktopHomeData';

// The kinds of token Loans and every picker group by, in their order; Fixed
// Income is a kind of product, last and set apart (demo 10-29)
export type IEarnDesktopTokenCategory =
  | 'all'
  | IEarnDesktopLoanAssetType
  | 'fixedIncome';
type ITokenCategory = IEarnDesktopTokenCategory;
/** A category the home's cards ask the tab to show */
export type IEarnDesktopCategoryRequest = {
  category: IEarnDesktopTokenCategory;
  at: number;
  /**
   * The Earn window's Compare all, back on the list its window opened over:
   * a row open in the category, on screen, stays open where it is
   */
  keepsPlace?: boolean;
};

// The header, the token rows and the offers under an open row share one
// column layout, so an offer's TVL and APR sit under the token's numbers
const ROW_GAP = '$3';
// Every row is as tall as one with a "Deposited" line, so the list keeps one
// rhythm whichever tokens hold deposits
const ROW_HEIGHT = 56;
// The rows listed over "Show N more", as many as Loans lists at first
const TOKEN_ROW_LIMIT = 20;
// Mount the first visible page synchronously and slice off-screen rows across
// short timer batches so a 100+ token catalog never blocks cold start in one
// >50ms long task while still reaching full DOM presence for instant filters.
const INITIAL_MOUNTED_TOKEN_ROWS = 12;
const TOKEN_ROW_MOUNT_BATCH_SIZE = 10;
const TOKEN_ROW_MOUNT_BATCH_DELAY_MS = 16;
const column = (
  flex: number,
  align: 'flex-start' | 'flex-end' = 'flex-start',
  minWidth = 0,
) => ({
  flexGrow: flex,
  flexShrink: 1,
  flexBasis: 0,
  minWidth,
  ai: align,
});
const COLUMNS = {
  asset: column(3),
  network: column(1.4),
  balance: column(1.4, 'flex-end'),
  // Wide enough for a range like "14.78% - 15.87%" on one line. In one column
  // the rate takes only its own width, so the token's name and badge keep the
  // rest of the row
  apr: {
    ...column(1.4, 'flex-end', 136),
    $md: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', minWidth: 0 },
  } as const,
};
// The rows' last column: an option's button, and the token's chevron at its
// end, so every rate lines up over the options' rates. Wide enough for the
// longest word on a button, "Withdraw" or "Sell Early"
const END_COLUMN_WIDTH = 96;
// One column keeps the token and its rate; the network and the balance need
// a wide row
const WIDE_ONLY = { $md: { display: 'none' } } as const;

// The network filter's trigger is a pill that takes a picked category's fill
// while networks are picked, as tall as the category pills. Its padding stays
// either way so the label holds still, and its start pulls back so the label
// keeps the row's edge
const NETWORK_TRIGGER_PROPS = {
  h: '$8',
  px: '$3',
  ml: '$-3',
  borderRadius: '$full',
} as const;
// Pinned to the top of the page once scrolled past, a band of the page's
// color the rows pass under (D100). Native has no sticky position
const PINNED_HEADER_PROPS = platformEnv.isNative
  ? undefined
  : ({ position: 'sticky', top: 0, zIndex: 1, bg: '$bgApp' } as const);
const EARN_HEADER_TEST_ID = 'earn-desktop-earn-header';

function TableRate({
  asset,
  missing,
}: {
  asset: IEarnTableRow['rateAsset'];
  missing: boolean;
}) {
  return missing ? (
    <SizableText>—</SizableText>
  ) : (
    <AprText asset={asset} hideSuffix />
  );
}

function CatalogTvl({
  value,
  currency,
}: {
  value?: string | null;
  currency: string;
}) {
  return typeof value !== 'string' ? (
    <SizableText color="$textSubdued">—</SizableText>
  ) : (
    <Currency
      sourceCurrency={currency}
      autoFormatter="value-marketCap"
      autoFormatterThreshold={0.01}
      size="$bodyLg"
      color="$textSubdued"
      numberOfLines={1}
    >
      {value}
    </Currency>
  );
}
type IEarnTableRow = {
  catalog?: IDesktopCatalogRow;
  catalogDeposits?: ReturnType<typeof getCatalogDeposits>;
  strategies?: IStakeProtocolListItem[];
  key: string;
  asset: IEarnAvailableAsset;
  isFixedRate: boolean;
  /** Every network the token is offered on, which the network filter matches */
  networkIds: string[];
  depositedFiatValue: number;
  /** What the wallet holds of the token over every network; undefined if none */
  balance?: string;
  /** That balance's value in USD, shown in the display currency */
  balanceFiatValueUsd?: string;
  tvl: number;
  /** The rate the row states: the token's own, widened to cover the lending
   * markets it lists */
  rateAsset: Pick<
    IEarnAvailableAsset,
    'aprWithoutFee' | 'aprInfo' | 'minAprInfo' | 'maxAprInfo' | 'rewardUnit'
  >;
  /** The offers opening the row lists, as every protocol's list counts them */
  offerCount: number;
  /** With networks picked in the filter: the row's offers there alone */
  networkFilter?: IEarnDesktopNetworkView & {
    pickedNetworkIds: string[];
    offerCount: number;
  };
};

// A pointer resting this long on a row reads its offers ahead; one passing
// over the list doesn't
const FOLD_HOVER_INTENT_MS = 120;
// An open row's offers read again on a later open, past this age
const OFFERS_FRESH_MS = 10_000;
// Offers landing after the skeleton fade in where it stood as it fades out
const SKELETON_FADE_MS = 150;
const CROSS_FADE_ROW_MOTION = {
  transition: 'quick',
  animateOnly: ANIMATE_ONLY_OPACITY,
  enterStyle: LIST_HIDDEN_STYLE,
} as const;
// Hovers ease their color over the app's quick fade; under reduced motion
// the color changes at once
const HOVER_MOTION = {
  transition: 'quick',
  animateOnly: ANIMATE_ONLY_BG_COLOR,
} as const;

const shouldSendVault = (providerName: string) =>
  earnUtils.shouldSendEarnProtocolVault({ providerName });

export function CategoryPills({
  categories,
  value,
  onChange,
}: {
  /** The kinds the list has tokens of, in order */
  categories: ITokenCategory[];
  value: ITokenCategory;
  onChange: (value: ITokenCategory) => void;
}) {
  const intl = useIntl();
  const media = useMedia();
  const reduceMotion = useReducedMotion();
  const labelOf = (category: ITokenCategory) => {
    if (category === 'all') {
      return intl.formatMessage({ id: ETranslations.global_all });
    }
    if (category === 'fixedIncome') {
      return intl.formatMessage({ id: ETranslations.earn_fixed_income });
    }
    return getEarnAssetClassLabel(intl, category);
  };
  const pills = (
    <XStack gap="$2" ai="center">
      {categories.map((category) => {
        const isFocused = category === value;
        return (
          <XStack
            key={category}
            testID={`earn-desktop-category-${category}`}
            role="button"
            aria-pressed={isFocused}
            h="$8"
            ai="center"
            px="$3"
            bg={isFocused ? '$bgActive' : '$bgSubdued'}
            borderRadius="$full"
            cursor="pointer"
            userSelect="none"
            hoverStyle={isFocused ? undefined : { bg: '$bgHover' }}
            pressStyle={{ bg: '$bgActive' }}
            {...(reduceMotion ? undefined : HOVER_MOTION)}
            onPress={() => onChange(category)}
            {...buildKeyboardPressProps(() => onChange(category), 2)}
          >
            <SizableText
              size="$bodyMdMedium"
              color={isFocused ? '$text' : '$textSubdued'}
            >
              {labelOf(category)}
            </SizableText>
          </XStack>
        );
      })}
    </XStack>
  );
  if (media.gtMd) {
    return pills;
  }
  // A phone's width scrolls the pills sideways, edge to edge, as the phone
  // does, instead of cutting the last one
  return <EarnDesktopPillScroller>{pills}</EarnDesktopPillScroller>;
}

function HeaderLabel({
  children,
  align,
}: {
  children: string;
  align?: 'right';
}) {
  return (
    <SizableText
      size="$bodySmMedium"
      color="$textSubdued"
      textAlign={align}
      numberOfLines={1}
    >
      {children}
    </SizableText>
  );
}

// Without a wallet the legacy balance column disappears. Catalog rows
// still have a network column, so keep the deposit column's space empty.
const WalletColumnContext = createContext<'visible' | 'reserved' | 'hidden'>(
  'visible',
);
// Whether the wallet's balances are read: a token not among them is then
// none of it, not a balance still to come
const WalletBalancesKnownContext = createContext(false);

/**
 * A token's balance in the wallet: its amount over its value, as the Borrow
 * page's Assets to Supply shows one. None of it reads as a quiet 0 once the
 * balances are read; until then the cell stays empty, an unread balance being
 * no zero (QA 069: rows with a figure beside rows without one read as a list
 * half loaded, and an empty wallet as a column that never came)
 */
function WalletBalanceCell({
  balance,
  fiatValueUsd,
}: {
  balance?: string;
  fiatValueUsd?: string;
}) {
  const isKnown = useContext(WalletBalancesKnownContext);
  if (new BigNumber(balance ?? 0).gt(0)) {
    return (
      <YStack ai="flex-end">
        <NumberSizeableTextWrapper
          hideValue
          size="$bodyLgMedium"
          formatter="balance"
        >
          {balance}
        </NumberSizeableTextWrapper>
        <Currency
          hideValue
          size="$bodySm"
          color="$textSubdued"
          formatter="value"
          sourceCurrency={USD_CURRENCY_ID}
        >
          {fiatValueUsd}
        </Currency>
      </YStack>
    );
  }
  return isKnown ? (
    <NumberSizeableTextWrapper
      testID="earn-desktop-wallet-none"
      hideValue
      size="$bodyLgMedium"
      color="$textDisabled"
      formatter="balance"
    >
      0
    </NumberSizeableTextWrapper>
  ) : null;
}

function WalletColumn({
  column: columnProps,
  children,
}: {
  column: ReturnType<typeof column>;
  children?: ReactNode;
}) {
  const mode = useContext(WalletColumnContext);
  if (mode === 'hidden') {
    return null;
  }
  return (
    <Stack {...columnProps} {...WIDE_ONLY}>
      {mode === 'visible' ? children : null}
    </Stack>
  );
}

type IOfferSort = 'apr' | 'tvl';
type ITokenSort = 'apr';

function OfferRowFrame({
  children,
  onPress,
  onWarm,
  testID,
  index,
  entersFromSkeleton,
}: {
  children: ReactNode;
  onPress: () => void;
  /** Loads what the press opens, while the row is pointed at or focused */
  onWarm: () => void;
  testID?: string;
  /** Its place under the offers' header, for the rows coming in one after
   * another as they unfold */
  index: number;
  /** It takes a skeleton row's place: it fades in there, all rows at once */
  entersFromSkeleton: boolean;
}) {
  const reduceMotion = useReducedMotion();
  // Opaque card steps rather than a translucent wash, so the network badges'
  // rings take the row's color as it changes
  const { surface, isActive, handlers } = usePressableSurface(true);
  let motion = getListRowMotion(index, reduceMotion);
  if (entersFromSkeleton && !reduceMotion) {
    motion = CROSS_FADE_ROW_MOTION;
  }
  return (
    <YStack {...motion}>
      <EarnDesktopSurfaceProvider value={surface}>
        <XStack
          testID={testID}
          role="button"
          ai="center"
          gap={ROW_GAP}
          minHeight={ROW_HEIGHT}
          px="$3"
          mx="$-3"
          borderRadius="$3"
          borderCurve="continuous"
          bg={isActive ? surface : undefined}
          cursor="pointer"
          userSelect="none"
          {...(reduceMotion ? undefined : HOVER_MOTION)}
          onPress={onPress}
          {...handlers}
          onHoverIn={() => {
            handlers?.onHoverIn();
            onWarm();
          }}
          onFocus={onWarm}
          {...buildKeyboardPressProps(onPress)}
        >
          {children}
        </XStack>
      </EarnDesktopSurfaceProvider>
    </YStack>
  );
}

const getTokenOfferNetworkId = (offer: IEarnDesktopTokenOffer) =>
  offer.kind === 'lending'
    ? offer.offer.market.networkId
    : offer.item.network.networkId;

// The list is where money goes in (12-11): every option's button says the
// one word, the name of the window it opens (an entry names what it opens,
// demo 10-29), whatever the protocol calls the step inside. Taking money
// out is found with the position it comes from: its page, and My portfolio
const OFFER_VERB_ID = ETranslations.earn_deposit;

// An option's button: the Earn window on that option, where the row opens
// its details page. Its own Tab stop, as the two lead to different places
function OfferActionButton({
  label,
  testID,
  disabled,
  onPress,
  onWarm,
}: {
  label: string;
  testID: string;
  // Off, not gone, while the server keeps the way out shut, as My
  // portfolio's Redeem does
  disabled?: boolean;
  onPress: () => void;
  /** Loads the window, while the button is pointed at or pressed */
  onWarm?: () => void;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <XStack w={END_COLUMN_WIDTH} flexShrink={0} jc="flex-end">
      <Button
        testID={testID}
        size="small"
        variant="secondary"
        transition={reduceMotion ? undefined : 'quick'}
        animateOnly={ANIMATE_ONLY_BG_COLOR}
        disabled={disabled}
        onHoverIn={onWarm}
        // Button stops the press at itself, so the row's page doesn't open
        // too. Stopping the press-in keeps the row at its hover color while
        // the button is held, so only the button looks pressed
        onPressIn={(event: { stopPropagation: () => void }) => {
          event.stopPropagation();
          onWarm?.();
        }}
        onPress={onPress}
      >
        {label}
      </Button>
    </XStack>
  );
}

// The token row's deposit line, for an offer holding part of it
function DepositedLine({ value }: { value: number }) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  return (
    <XStack ai="center" gap="$1">
      <SizableText size="$bodySm" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.earn_deposited })}
      </SizableText>
      <NumberSizeableTextWrapper
        hideValue
        size="$bodySmMedium"
        formatter="value"
        formatterOptions={{ currency: settings.currencyInfo.symbol }}
      >
        {value}
      </NumberSizeableTextWrapper>
    </XStack>
  );
}

// An offer's deposit in the open list's Deposited column
function DepositedValue({ value }: { value: number }) {
  const [settings] = useSettingsPersistAtom();
  return (
    <NumberSizeableTextWrapper
      hideValue
      size="$bodyLgMedium"
      formatter="value"
      formatterOptions={{ currency: settings.currencyInfo.symbol }}
    >
      {value}
    </NumberSizeableTextWrapper>
  );
}

// Stands in for the offers until the token's list answers, one row for each
// offer the list is expected to hold. The real rows take its place in flow
// and it stays over them, fading out, so no frame between is empty
function OfferSkeleton({
  count,
  isLeaving,
}: {
  count: number;
  isLeaving: boolean;
}) {
  return (
    <YStack
      pointerEvents="none"
      opacity={isLeaving ? 0 : 1}
      transition="quick"
      animateOnly={ANIMATE_ONLY_OPACITY}
      {...(isLeaving
        ? { position: 'absolute', top: 0, left: 0, right: 0 }
        : undefined)}
    >
      {Array.from({ length: count }).map((_, index) => (
        <XStack key={index} ai="center" gap={ROW_GAP} h={ROW_HEIGHT}>
          <XStack {...COLUMNS.asset} ai="center" gap="$3">
            <Skeleton w="$8" h="$8" radius="round" />
            <Skeleton w={160} h={16} borderRadius="$2" />
          </XStack>
          <Stack {...COLUMNS.apr}>
            <Skeleton w={56} h={16} borderRadius="$2" />
          </Stack>
          <Stack w={END_COLUMN_WIDTH} flexShrink={0} />
        </XStack>
      ))}
    </YStack>
  );
}

// The account holds something in a protocol's option for the token
const isProtocolHeld = ({
  deposits,
  item,
  symbol,
}: {
  deposits: IEarnDesktopPortfolioDeposits;
  item: IStakeProtocolListItem;
  symbol: string;
}) =>
  (findPositionDeposit(deposits, {
    provider: item.provider.name,
    networkId: item.network.networkId,
    symbol,
    vault: item.provider.vault,
  }) ?? 0) > 0;

function TokenOffers({
  row,
  protocols,
  isLoading,
  hasError,
  lendingOffers,
  deposits,
}: {
  row: IEarnTableRow;
  /** The token's protocol list for the account; undefined until it answers */
  protocols?: IStakeProtocolListItem[];
  isLoading: boolean;
  hasError: boolean;
  lendingOffers?: IEarnDesktopLendingOffer[];
  deposits: IEarnDesktopPortfolioDeposits;
}) {
  const intl = useIntl();
  const media = useMedia();
  const reduceMotion = useReducedMotion();
  // The Network and balance columns show from md up; below, a deposit sits
  // under its rate
  const isWide = media.gtMd;
  const navigation = useAppNavigation();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountId = activeAccount.account?.id;
  const indexedAccountId = activeAccount.indexedAccount?.id;
  const { asset, isFixedRate, networkFilter } = row;
  const earnCopy = useEarnDesktopHomeCopy();
  const pickedNetworkIds = networkFilter?.pickedNetworkIds;
  const isUsdcSimpleEarn =
    !isFixedRate && asset.symbol.toUpperCase() === 'USDC';
  const [otherStrategyItems, setOtherStrategyItems] = useState<
    IStakeProtocolListItem[]
  >([]);
  useEffect(() => {
    if (row.catalog) return undefined;
    if (!isUsdcSimpleEarn) {
      setOtherStrategyItems([]);
      return undefined;
    }
    let cancelled = false;
    void fetchUSDaiOtherStrategyProtocols({
      accountId,
      networkId: activeAccount.network?.id,
    }).then((items) => {
      if (!cancelled) {
        setOtherStrategyItems(items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, activeAccount.network?.id, isUsdcSimpleEarn, row.catalog]);
  const visibleOtherStrategies = useMemo(() => {
    if (row.catalog) return row.strategies ?? [];
    if (!otherStrategyItems.length) return [];
    if (!pickedNetworkIds?.length) return otherStrategyItems;
    const picked = new Set(pickedNetworkIds);
    return otherStrategyItems.filter((item) =>
      picked.has(item.network.networkId),
    );
  }, [row.catalog, row.strategies, otherStrategyItems, pickedNetworkIds]);
  const handleOtherStrategyPress = useCallback(
    (item: IStakeProtocolListItem) => {
      void (async () => {
        await EarnNavigation.pushToEarnProtocolDetails(navigation, {
          networkId: item.network.networkId,
          symbol: 'USDai',
          provider: item.provider.name,
          vault: shouldSendVault(item.provider.name)
            ? item.provider.vault
            : undefined,
          vaultName: item.provider.vaultName,
          payKey: USD_AI_USDC_PAY_KEY,
        });
      })();
    },
    [navigation],
  );

  const offers = useMemo<IEarnDesktopTokenOffer[]>(
    () =>
      row.catalog?.offers.map((offer) => ({
        ...offer,
        tvl: Number(offer.catalogOffer?.tvlFiatValue ?? 0),
      })) ??
      buildTokenOffers({
        protocols: protocols ?? [],
        protocolsUnavailable: hasError,
        lendingOffers: lendingOffers ?? [],
        isFixedRate,
        networkIds: pickedNetworkIds,
        isHeld: (item) =>
          isProtocolHeld({ deposits, item, symbol: asset.symbol }),
      }),
    [
      row.catalog,
      asset.symbol,
      deposits,
      hasError,
      isFixedRate,
      lendingOffers,
      pickedNetworkIds,
      protocols,
    ],
  );

  const isWaiting = isLoading && !protocols && !hasError && !offers.length;
  // Rows that come after the skeleton take its place, which fades out over
  // them; rows that are there at once unfold one after another
  const [entersFromSkeleton] = useState(isWaiting);
  const [hasSkeleton, setHasSkeleton] = useState(isWaiting);
  useEffect(() => {
    if (isWaiting || !hasSkeleton) {
      return undefined;
    }
    const timer = setTimeout(
      () => setHasSkeleton(false),
      SKELETON_FADE_MS + 50,
    );
    return () => clearTimeout(timer);
  }, [hasSkeleton, isWaiting]);
  // As many rows as the token's offers, counted from every protocol's list;
  // two before that list is in
  const skeletonCount = (networkFilter?.offerCount ?? row.offerCount) || 2;

  // The best rate first until a header is picked
  const [offerSort, setOfferSort] = useState<IEarnDesktopSortState<IOfferSort>>(
    { key: 'apr', direction: 'desc' },
  );
  const sortedOffers = useMemo(
    () => sortTokenOffers(offers, offerSort, Boolean(row.catalog)),
    [row.catalog, offerSort, offers],
  );
  const handleOfferSort = useCallback((key: IOfferSort) => {
    setOfferSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'desc' ? 'asc' : 'desc' }
        : { key, direction: 'desc' },
    );
  }, []);
  // A new order comes in with a fade instead of rows jumping in one frame
  const offerRowsRef = useEarnDesktopFadeIn(
    `${offerSort.key}-${offerSort.direction}`,
    { isEnabled: sortedOffers.length > 1 },
  );

  // What each offer holds of the token
  const depositByKey = useMemo(
    () =>
      row.catalogDeposits?.byOffer ??
      new Map(
        offers.map((offer) => [
          offer.key,
          offer.kind === 'lending'
            ? (offer.offer.depositedFiatValue ?? 0)
            : (findPositionDeposit(deposits, {
                provider: offer.item.provider.name,
                networkId: offer.item.network.networkId,
                symbol: asset.symbol,
                vault: offer.item.provider.vault,
              }) ?? 0),
        ]),
      ),
    [row.catalogDeposits, asset.symbol, deposits, offers],
  );
  // Catalog rows show a value or a dash even when no offer has a deposit.
  const showDepositLabel =
    row.catalog || [...depositByKey.values()].some((value) => value > 0);

  // What the Earn window lists for the token, in its order: its options on
  // every network, as an option's button opens the window on All networks
  // at that option (D210). An option it lists gets that button; a
  // redeem-only or withdraw-only option isn't among them
  const windowOffers = useMemo(
    () =>
      row.catalog?.offers.filter(
        (o) => o.catalogOffer && isCatalogEntryAvailable(o.catalogOffer),
      ) ??
      collectTokenOffers({
        protocols: (hasError ? [] : (protocols ?? [])).filter(
          (item) =>
            item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly,
        ),
        lendingOffers: lendingOffers ?? [],
      }),
    [row.catalog, hasError, lendingOffers, protocols],
  );
  const windowOfferKeys = useMemo(
    () => new Set(windowOffers.map((item) => item.key)),
    [windowOffers],
  );
  const warmDeposit = useWarmOffersDeposit();
  const handleOfferWarm = useCallback(
    (offer: IEarnDesktopTokenOffer) =>
      warmDeposit({
        symbol: asset.symbol,
        networkId: getTokenOfferNetworkId(offer),
        offers: windowOffers,
        offerKey: offer.key,
        allNetworks: true,
      }),
    [asset.symbol, warmDeposit, windowOffers],
  );
  const handleOfferDeposit = useCallback(
    (offer: IEarnDesktopTokenOffer) => {
      if (offer.catalogOffer) handleOfferWarm(offer);
      EarnNavigation.pushToEarnOffersDeposit(navigation, {
        symbol: asset.symbol,
        networkId: getTokenOfferNetworkId(offer),
        logoURI: asset.logoURI,
        assetId: row.catalog?.item.assetId,
        depositRoute: getCatalogDepositRoute(offer),
        offerKey: offer.key,
        allNetworks: true,
      });
    },
    [row.catalog, asset.logoURI, asset.symbol, navigation, handleOfferWarm],
  );
  const renderOfferAction = (offer: IEarnDesktopTokenOffer) => {
    if (windowOfferKeys.has(offer.key)) {
      return (
        <OfferActionButton
          label={intl.formatMessage({
            id:
              offer.catalogOffer?.actionType === 'buy'
                ? ETranslations.global_buy
                : OFFER_VERB_ID,
          })}
          testID={`earn-desktop-offer-action-${offer.key}`}
          onPress={() => handleOfferDeposit(offer)}
          onWarm={() => handleOfferWarm(offer)}
        />
      );
    }
    // An option that takes nothing in (closed to deposits, or redeemable)
    // has no button here: its row still opens its page, where its position
    // is taken out
    return <Stack w={END_COLUMN_WIDTH} flexShrink={0} />;
  };

  // A row opens its option's details page, a redeemable one's too: taking
  // out is on that page, with the position
  const handleProtocolPress = useCallback(
    (item: IStakeProtocolListItem, fromPortfolio?: boolean) => {
      void EarnNavigation.pushToEarnProtocolDetails(navigation, {
        networkId: item.network.networkId,
        symbol: row.catalog ? item.symbol || asset.symbol : asset.symbol,
        provider: item.provider.name,
        vault: shouldSendVault(item.provider.name)
          ? item.provider.vault
          : undefined,
        vaultName: item.provider.vaultName,
        logoURI: asset.logoURI,
        ...(fromPortfolio ? { fromPortfolio: true } : {}),
      });
    },
    [row.catalog, asset.logoURI, asset.symbol, navigation],
  );

  // A market's supply side opens its reserve page, as a vault's row opens
  // its own
  const handleLendingPress = useCallback(
    (offer: IEarnDesktopLendingOffer) => {
      EarnNavigation.pushToLendingReserve(navigation, {
        networkId: offer.market.networkId,
        provider: offer.market.provider,
        marketAddress: offer.market.marketAddress,
        reserveAddress: offer.reserveAddress,
        symbol: offer.symbol,
        logoURI: offer.logoURI,
        accountId,
        indexedAccountId,
      });
    },
    [accountId, indexedAccountId, navigation],
  );

  const skeleton =
    isWaiting || hasSkeleton ? (
      <OfferSkeleton count={skeletonCount} isLeaving={!isWaiting} />
    ) : null;

  const otherStrategySection =
    visibleOtherStrategies.length > 0 ? (
      <YStack pt="$2" gap="$1">
        <SizableText size="$bodyMd" color="$text" py="$2">
          {USD_AI_OTHER_STRATEGY_LABEL}
        </SizableText>
        {visibleOtherStrategies.map((item, idx) => {
          const providerDisplayName =
            getEarnProviderDisplayName(item.provider.name) ||
            normalizeToEarnProvider(item.provider.name) ||
            item.provider.name;
          return (
            <Stack
              key={`other-strategy-${item.network.networkId}-${item.provider.name}-${item.provider.vault ?? idx}`}
              testID={`earn-desktop-other-strategy-${item.provider.name.toLowerCase()}`}
              role="button"
              cursor="pointer"
              bg="$bgSubdued"
              hoverStyle={{ bg: '$bgHover' }}
              pressStyle={{ bg: '$bgActive' }}
              borderRadius="$3"
              px="$3"
              mx="$-3"
              py="$1"
              onPress={() => handleOtherStrategyPress(item)}
            >
              <XStack minHeight={56} ai="center" gap={ROW_GAP}>
                <XStack {...COLUMNS.asset} ai="center" gap="$3">
                  <SurfaceToken
                    size="md"
                    borderRadius="$2"
                    tokenImageUri={item.provider.logoURI}
                    networkId={item.network.networkId}
                  />
                  <YStack flex={1} minWidth={0} gap="$0.5">
                    <XStack ai="center" gap="$2" minWidth={0}>
                      <SizableText
                        size="$bodyLgMedium"
                        numberOfLines={1}
                        flexShrink={1}
                      >
                        {providerDisplayName}
                      </SizableText>
                      {row.catalog
                        ? renderEarnBonusMark(item.provider.badges)
                        : item.provider.badges?.map((badge) => (
                            <Badge
                              my="auto"
                              key={badge.tag}
                              badgeType={badge.badgeType}
                              badgeSize="sm"
                              flexShrink={1}
                              minWidth={0}
                            >
                              <Badge.Text>{badge.tag}</Badge.Text>
                            </Badge>
                          ))}
                    </XStack>
                    <SizableText
                      size="$bodySm"
                      color="$textSubdued"
                      numberOfLines={1}
                    >
                      {USD_AI_OTHER_STRATEGY_SUBTITLE}
                    </SizableText>
                  </YStack>
                </XStack>
                <WalletColumn column={COLUMNS.network} />
                <Stack {...COLUMNS.balance} {...WIDE_ONLY}>
                  {row.catalog ? (
                    <CatalogTvl
                      currency={row.catalog.currency}
                      value={item.provider.totalFiatValue || undefined}
                    />
                  ) : (
                    <EarnText
                      size="$bodyLg"
                      color="$textSubdued"
                      numberOfLines={1}
                      text={item.tvl}
                    />
                  )}
                </Stack>
                <Stack {...COLUMNS.apr}>
                  <AprText
                    hideSuffix
                    asset={{
                      aprWithoutFee: item.provider.aprWithoutFee ?? '',
                      aprInfo: item.aprInfo,
                      rewardUnit: item.provider.rewardUnit,
                    }}
                  />
                </Stack>
                <XStack
                  w={END_COLUMN_WIDTH}
                  flexShrink={0}
                  jc="flex-end"
                  ai="center"
                >
                  <Icon
                    name="ChevronRightSmallOutline"
                    size="$5"
                    color="$iconSubdued"
                  />
                </XStack>
              </XStack>
            </Stack>
          );
        })}
      </YStack>
    ) : null;

  if (hasError && !offers.length && !visibleOtherStrategies.length) return null;
  if (!isWaiting && !offers.length) {
    return (
      <YStack key="none">
        {visibleOtherStrategies.length === 0 ? (
          <XStack h={ROW_HEIGHT} ai="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_no_data })}
            </SizableText>
          </XStack>
        ) : null}
        {otherStrategySection}
        {skeleton}
      </YStack>
    );
  }

  return (
    <YStack key="offers">
      <XStack
        h="$8"
        ai="center"
        gap={ROW_GAP}
        {...getListRowMotion(0, reduceMotion)}
      >
        <Stack {...COLUMNS.asset}>
          <HeaderLabel>
            {intl.formatMessage({ id: ETranslations.global_protocol })}
          </HeaderLabel>
        </Stack>
        {/* The offers show their network on the logo, so the column holds
            what each one has of the user's */}
        <WalletColumn column={COLUMNS.network}>
          {showDepositLabel ? (
            <HeaderLabel>
              {intl.formatMessage({ id: ETranslations.earn_deposited })}
            </HeaderLabel>
          ) : null}
        </WalletColumn>
        <Stack {...COLUMNS.balance} {...WIDE_ONLY}>
          <EarnDesktopSortLabel
            sort="tvl"
            current={offerSort}
            onPress={handleOfferSort}
            testID={`earn-desktop-offers-sort-tvl-${row.key}`}
          >
            {intl.formatMessage({ id: ETranslations.earn_tvl })}
          </EarnDesktopSortLabel>
        </Stack>
        <Stack {...COLUMNS.apr}>
          <EarnDesktopSortLabel
            sort="apr"
            current={offerSort}
            onPress={handleOfferSort}
            testID={`earn-desktop-offers-sort-apr-${row.key}`}
          >
            {intl.formatMessage({ id: ETranslations.defi_apr_apy })}
          </EarnDesktopSortLabel>
        </Stack>
        <Stack w={END_COLUMN_WIDTH} flexShrink={0} />
      </XStack>
      <YStack ref={offerRowsRef}>
        {(isWaiting ? [] : sortedOffers).map((offer, index) => {
          const deposited = depositByKey.get(offer.key) ?? 0;
          const missingDeposit =
            row.catalog && !depositByKey.has(offer.key) ? (
              <SizableText color="$textSubdued">—</SizableText>
            ) : null;
          const depositCell =
            deposited > 0 || (row.catalog && depositByKey.has(offer.key)) ? (
              <DepositedValue value={deposited} />
            ) : (
              missingDeposit
            );
          const catalogTvl = row.catalog ? (
            <CatalogTvl
              currency={row.catalog.currency}
              value={offer.catalogOffer?.tvlFiatValue}
            />
          ) : null;
          if (offer.kind === 'lending') {
            const { offer: lending } = offer;
            return (
              <OfferRowFrame
                key={offer.key}
                index={index + 1}
                entersFromSkeleton={entersFromSkeleton}
                testID={`earn-desktop-offer-${lending.key}`}
                onPress={() => handleLendingPress(lending)}
                onWarm={warmLendingReserve}
              >
                <XStack {...COLUMNS.asset} ai="center" gap="$3">
                  <SurfaceToken
                    size="md"
                    borderRadius="$2"
                    tokenImageUri={lending.market.logoURI}
                    networkId={lending.market.networkId}
                  />
                  <YStack flex={1} minWidth={0}>
                    <SizableText size="$bodyLgMedium" numberOfLines={1}>
                      {lending.displayLabel ?? lending.marketLabel}
                    </SizableText>
                    {lending.marketPair ? (
                      <SizableText
                        size="$bodySm"
                        color="$textSubdued"
                        numberOfLines={1}
                      >
                        {lending.marketPair}
                      </SizableText>
                    ) : null}
                  </YStack>
                </XStack>
                <WalletColumn column={COLUMNS.network}>
                  {depositCell}
                </WalletColumn>
                <Stack {...COLUMNS.balance} {...WIDE_ONLY}>
                  {/* The market's size, not the user's money or what it
                      earns: a step quieter than the figures on its sides */}
                  {catalogTvl ?? (
                    <SizableText
                      size="$bodyLg"
                      color="$textSubdued"
                      numberOfLines={1}
                    >
                      {lending.tvlText ?? '-'}
                    </SizableText>
                  )}
                </Stack>
                <Stack {...COLUMNS.apr}>
                  {offer.catalogOffer?.aprInfo ? (
                    <AprText
                      hideSuffix
                      asset={{
                        aprInfo: offer.catalogOffer.aprInfo,
                        aprWithoutFee: lending.apy,
                        rewardUnit: 'APY',
                      }}
                    />
                  ) : (
                    <SizableText size="$bodyLgMedium">
                      {new BigNumber(lending.apy).isFinite()
                        ? `${new BigNumber(lending.apy).toFixed(2)}%`
                        : '–'}
                    </SizableText>
                  )}
                  {!isWide && deposited > 0 ? (
                    <DepositedLine value={deposited} />
                  ) : null}
                </Stack>
                {renderOfferAction(offer)}
              </OfferRowFrame>
            );
          }
          const { item } = offer;
          const providerName = row.catalog
            ? getCatalogProviderName(item.provider.name)
            : (normalizeToEarnProvider(item.provider.name) ??
              item.provider.name);
          const rateLabel = getOfferRateLabel(offer);
          // A rate for an option that takes deposits; one closed to them,
          // its positions still taken out, says so in its place, as a
          // redeemable one does (OK-69151)
          let rateCell = (
            <TableRate
              missing={Boolean(
                offer.catalogOffer &&
                !offer.catalogOffer.rate &&
                !offer.catalogOffer.aprInfo,
              )}
              asset={{
                aprWithoutFee: item.provider.aprWithoutFee ?? '',
                aprInfo: item.aprInfo,
                rewardUnit: item.provider.rewardUnit,
              }}
            />
          );
          if (rateLabel === 'redeem') {
            rateCell = (
              <SizableText size="$bodyLgMedium" color="$textInfo">
                {item.aprInfo?.button?.text?.text ||
                  intl.formatMessage({ id: ETranslations.defi_redeemable })}
              </SizableText>
            );
          } else if (rateLabel === 'withdrawOnly') {
            rateCell = (
              <SizableText
                size="$bodyLgMedium"
                color="$textSubdued"
                testID={`earn-desktop-offer-withdraw-only-${offer.key}`}
              >
                {intl.formatMessage({ id: ETranslations.earn_withdrawal_only })}
              </SizableText>
            );
          }
          // The vault under the protocol, as the Protocols page names it; a
          // fixed-rate offer, titled by its maturity, says how long is left
          // (its protocol is the logo)
          const daysRemaining = Number(item.provider.daysRemaining ?? '');
          let title = providerName;
          let subtitle = item.provider.vaultName;
          // A flexible asset can also contain dated Pendle offers.
          const catalogMaturity = getCatalogMaturity(offer.catalogOffer);
          if (
            isFixedRate ||
            (catalogMaturity &&
              earnUtils.isPendleProvider({ providerName: item.provider.name }))
          ) {
            const maturity =
              catalogMaturity ||
              (item.provider.maturity
                ? formatEarnMaturity(item.provider.maturity)
                : undefined);
            title = maturity
              ? `${earnCopy.maturity} ${maturity}`
              : item.provider.vaultName || providerName;
            subtitle =
              item.provider.daysRemaining && Number.isFinite(daysRemaining)
                ? intl.formatMessage(
                    { id: ETranslations.earn_number_days_left },
                    { number: daysRemaining },
                  )
                : providerName;
          }
          return (
            <OfferRowFrame
              key={offer.key}
              index={index + 1}
              entersFromSkeleton={entersFromSkeleton}
              testID={`earn-desktop-offer-${offer.key}`}
              onPress={() =>
                handleProtocolPress(
                  item,
                  rateLabel === 'redeem' || deposited > 0,
                )
              }
              onWarm={warmEarnProtocolDetails}
            >
              <XStack {...COLUMNS.asset} ai="center" gap="$3">
                <SurfaceToken
                  size="md"
                  borderRadius="$2"
                  tokenImageUri={item.provider.logoURI}
                  networkId={item.network.networkId}
                />
                <YStack flex={1} minWidth={0}>
                  <XStack ai="center" gap="$2" minWidth={0}>
                    <SizableText
                      size="$bodyLgMedium"
                      numberOfLines={1}
                      flexShrink={1}
                    >
                      {title}
                    </SizableText>
                    {renderEarnBonusMark(item.provider.badges)}
                  </XStack>
                  {subtitle ? (
                    <SizableText
                      size="$bodySm"
                      color="$textSubdued"
                      numberOfLines={1}
                    >
                      {subtitle}
                    </SizableText>
                  ) : null}
                </YStack>
              </XStack>
              <WalletColumn column={COLUMNS.network}>
                {depositCell}
              </WalletColumn>
              <Stack {...COLUMNS.balance} {...WIDE_ONLY}>
                {catalogTvl ?? (
                  <EarnText
                    size="$bodyLg"
                    color="$textSubdued"
                    numberOfLines={1}
                    text={item.tvl}
                  />
                )}
              </Stack>
              <Stack {...COLUMNS.apr}>
                {rateCell}
                {!isWide && deposited > 0 ? (
                  <DepositedLine value={deposited} />
                ) : null}
              </Stack>
              {renderOfferAction(offer)}
            </OfferRowFrame>
          );
        })}
        {otherStrategySection}
        {skeleton}
      </YStack>
    </YStack>
  );
}

// The token's offers fold and unfold on the list curve, and a change in
// their height while open (the list landing after the skeleton) eases the
// same way: one height animates for all of it, so the card never jumps
function OffersFold({
  isOpen,
  children,
}: {
  isOpen: boolean;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const outerRef = useRef<IElement>(null);
  const innerRef = useRef<IElement>(null);
  const [contentHeight, setContentHeight] = useState(0);
  // The offers mount as the row opens and leave once it has folded
  const [isPresent, setIsPresent] = useState(isOpen);
  if (isOpen && !isPresent) {
    setIsPresent(true);
  }
  useEffect(() => {
    if (isOpen || !isPresent) {
      return undefined;
    }
    const timer = setTimeout(() => setIsPresent(false), LIST_FOLD_MS + 50);
    return () => clearTimeout(timer);
  }, [isOpen, isPresent]);
  // Measured in the commit that mounts or changes the offers, so the height
  // sets off toward them in that frame. The folded height is laid out first,
  // so an unfold that mounts with its row still animates from it
  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (typeof HTMLElement === 'undefined' || !(inner instanceof HTMLElement)) {
      return;
    }
    const height = inner.getBoundingClientRect().height;
    if (Math.abs(height - contentHeight) >= 0.5) {
      // Reading it lays the folded height out; the value itself is unused
      void (outerRef.current as HTMLElement | null)?.offsetHeight;
      setContentHeight(height);
    }
  }, [children, contentHeight, isPresent]);
  return (
    <YStack
      ref={outerRef}
      height={isOpen ? contentHeight : 0}
      overflow="hidden"
      transition={getListHeightTransition(isOpen, reduceMotion)}
      animateOnly={ANIMATE_ONLY_HEIGHT}
    >
      {/* Out of flow, so it keeps its own height however far the fold has
          gone, and fades as it folds */}
      <YStack
        ref={innerRef}
        position="absolute"
        top={0}
        left={0}
        right={0}
        opacity={isOpen ? 1 : 0}
        transition="quick"
        animateOnly={ANIMATE_ONLY_OPACITY}
        onLayout={(event) => setContentHeight(event.nativeEvent.layout.height)}
      >
        {isPresent ? children : null}
      </YStack>
    </YStack>
  );
}

// A token's offers, read once the row is pointed at, pressed or focused, so
// an open after a moment's hover finds them in
function TokenFold({
  row,
  isOpen,
  lendingOffers,
  deposits,
}: {
  row: IEarnTableRow;
  isOpen: boolean;
  lendingOffers?: IEarnDesktopLendingOffer[];
  deposits: IEarnDesktopPortfolioDeposits;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountId = activeAccount.account?.id;
  const accountNetworkId = activeAccount.network?.id;
  const { symbol } = row.asset;
  const scopeKey = JSON.stringify([
    earnPortfolioAccountScope({
      account: activeAccount.account,
      indexedAccountId:
        activeAccount.account?.indexedAccountId ||
        activeAccount.indexedAccount?.id,
    }),
    accountNetworkId,
    symbol,
  ]);
  const { protocols, isLoading, hasError, fetchedAt, run } =
    useTokenOfferProtocols({
      enabled: !row.catalog,
      scopeKey,
      accountId,
      networkId: accountNetworkId,
      symbol,
    });
  // A later open reads the list again, showing the one it has meanwhile
  useEffect(() => {
    if (isOpen && fetchedAt && Date.now() - fetchedAt > OFFERS_FRESH_MS) {
      void run();
    }
  }, [fetchedAt, isOpen, run]);
  return (
    <OffersFold isOpen={isOpen}>
      <YStack px="$3" pb="$2">
        <TokenOffers
          row={row}
          protocols={protocols}
          isLoading={isLoading}
          hasError={hasError}
          lendingOffers={lendingOffers}
          deposits={deposits}
        />
        {hasError ? (
          <EarnAccountMarketsError
            testID={`earn-desktop-offer-retry-${row.key}`}
            title={earnCopy.loadFailed}
            onRetry={run}
            isRetrying={isLoading}
          />
        ) : null}
      </YStack>
    </OffersFold>
  );
}

// The Fixed Income filter is on, so every row is fixed rate. A context, so
// switching the filter re-renders the "Fixed Rate" lines and not their rows
const FixedIncomeOnlyContext = createContext(false);

function FixedRateLine() {
  const intl = useIntl();
  const isFixedIncomeOnly = useContext(FixedIncomeOnlyContext);
  if (isFixedIncomeOnly) {
    return null;
  }
  return (
    <SizableText size="$bodySm" color="$textSubdued">
      {intl.formatMessage({ id: ETranslations.defi_fixed_rate })}
    </SizableText>
  );
}

const formatApr = (value: number) => `${value.toFixed(2)}%`;

// The rate on the picked networks alone, in the color its offers there give
// their own rates; a dash where nothing there pays
function NetworkAprText({
  asset,
  range,
  color,
}: {
  asset: IEarnAvailableAsset;
  range?: { min: number; max: number };
  color?: IEarnDesktopNetworkView['aprColor'];
}) {
  if (!range) {
    return (
      <SizableText size="$bodyLgMedium" color="$textSubdued">
        -
      </SizableText>
    );
  }
  const min = formatApr(range.min);
  const max = formatApr(range.max);
  return (
    <AprText
      hideSuffix
      asset={{
        aprWithoutFee: max,
        rewardUnit: asset.rewardUnit,
        aprInfo: {
          normal: {
            text: min === max ? max : `${min} - ${max}`,
            color,
          },
        },
      }}
    />
  );
}

type ITokenRowCardProps = {
  row: IEarnTableRow;
  isOpen: boolean;
  /** The row's card, so the list can hold it in place on screen */
  onToggle: (key: string, card: IElement | null) => void;
  lendingOffers?: IEarnDesktopLendingOffer[];
  deposits: IEarnDesktopPortfolioDeposits;
};

function BasicTokenRowCard({
  row,
  isOpen,
  onToggle,
  lendingOffers,
  deposits,
}: ITokenRowCardProps) {
  const surfaces = useEarnDesktopSurfaces();
  const reduceMotion = useReducedMotion();
  const [isHovered, setIsHovered] = useState(false);
  // The offers' fold mounts once the row is pointed at for a moment, pressed
  // or focused, still closed: it reads the token's offers then, so the first
  // open unfolds as every later one does, and the rows never opened stay
  // light
  const [hasFold, setHasFold] = useState(isOpen);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(hoverTimerRef.current), []);
  const mountFold = () => {
    clearTimeout(hoverTimerRef.current);
    if (!hasFold) {
      setHasFold(true);
    }
  };
  const handleHoverIn = () => {
    setIsHovered(true);
    if (!hasFold) {
      hoverTimerRef.current = setTimeout(mountFold, FOLD_HOVER_INTENT_MS);
    }
  };
  const handleHoverOut = () => {
    setIsHovered(false);
    clearTimeout(hoverTimerRef.current);
  };
  const { asset, networkFilter } = row;
  const cardRef = useRef<IElement>(null);
  const handleToggle = () => onToggle(row.key, cardRef.current);
  return (
    // An open token and its offers read as one card, whose color comes and
    // goes with the offers unfolding
    <YStack
      ref={cardRef}
      mx="$2"
      borderRadius="$4"
      borderCurve="continuous"
      bg={isOpen ? surfaces.rest : '$transparent'}
      transition={getListHeightTransition(isOpen, reduceMotion)}
      animateOnly={ANIMATE_ONLY_BG_COLOR}
    >
      <ListItem
        testID={`earn-desktop-row-${row.key}`}
        role="button"
        aria-expanded={isOpen}
        mx="$0"
        minHeight={ROW_HEIGHT}
        gap={ROW_GAP}
        userSelect="none"
        onPress={handleToggle}
        onPressIn={mountFold}
        onFocus={mountFold}
        onHoverIn={handleHoverIn}
        onHoverOut={handleHoverOut}
        {...(reduceMotion ? undefined : HOVER_MOTION)}
        // Opening a token pins the row's hover color as the card's header
        // strip; closing it lets the color go
        {...(isOpen
          ? {
              bg: '$bgHover',
              borderTopLeftRadius: '$4',
              borderTopRightRadius: '$4',
              borderBottomLeftRadius: 0,
              borderBottomRightRadius: 0,
            }
          : undefined)}
        {...buildKeyboardPressProps(handleToggle)}
      >
        <XStack {...COLUMNS.asset} ai="center" gap="$3">
          <Token size="md" tokenImageUri={asset.logoURI} borderRadius="$full" />
          <YStack flex={1} minWidth={0}>
            <XStack ai="center" gap="$2" minWidth={0}>
              <SizableText
                size="$bodyLgMedium"
                numberOfLines={1}
                flexShrink={1}
              >
                {earnUtils.getDisplaySymbol(asset)}
              </SizableText>
              {/* With networks picked, a badge an offer carries shows only
                  with that offer among the picked networks */}
              {renderEarnBonusMark(
                networkFilter ? networkFilter.badges : asset.badges,
              )}
            </XStack>
            {/* Fixed rate reads as the token's second line rather than a
                pill after its name, so the names keep one straight edge.
                Fixed-rate rows never show a deposit, so the line is free.
                Under the Fixed Income filter it would say the same on every
                row, so it goes */}
            {row.isFixedRate ? <FixedRateLine /> : null}
            {row.depositedFiatValue > 0 && (!row.isFixedRate || row.catalog) ? (
              <DepositedLine value={row.depositedFiatValue} />
            ) : null}
          </YStack>
        </XStack>
        <Stack {...COLUMNS.network} {...WIDE_ONLY}>
          <NetworkAvatarGroup
            networkIds={networkFilter?.networkIds ?? row.networkIds}
            size="$5"
            variant="spread"
            maxVisible={3}
          />
        </Stack>
        {row.catalog ? (
          <Stack {...COLUMNS.balance} {...WIDE_ONLY}>
            <CatalogTvl
              currency={row.catalog.currency}
              value={row.catalog.item.tvlFiatValue}
            />
          </Stack>
        ) : (
          <WalletColumn column={COLUMNS.balance}>
            <WalletBalanceCell
              balance={row.balance}
              fiatValueUsd={row.balanceFiatValueUsd}
            />
          </WalletColumn>
        )}
        <Stack {...COLUMNS.apr}>
          {networkFilter ? (
            <NetworkAprText
              asset={asset}
              range={networkFilter.aprRange}
              color={networkFilter.aprColor}
            />
          ) : (
            <TableRate
              asset={row.rateAsset}
              missing={Boolean(
                row.catalog &&
                !row.catalog.item.aprInfo &&
                !row.catalog.item.rateRange,
              )}
            />
          )}
        </Stack>
        <XStack w={END_COLUMN_WIDTH} flexShrink={0} jc="flex-end">
          <View
            transition="quick"
            rotate={isOpen ? '180deg' : '0deg'}
            transformOrigin="center"
          >
            <Icon
              name="ChevronDownSmallOutline"
              size="$5"
              color={isHovered ? '$icon' : '$iconSubdued'}
            />
          </View>
        </XStack>
      </ListItem>
      {/* The offers unfold under the token, and fade as they fold */}
      {hasFold || isOpen ? (
        <TokenFold
          row={row}
          isOpen={isOpen}
          lendingOffers={lendingOffers}
          deposits={deposits}
        />
      ) : null}
    </YStack>
  );
}

const getRowKey = (row: IEarnTableRow) => row.key;

// A row re-renders only when its own token changes, opens or closes: opening
// one, sorting or filtering no longer re-renders the other fifty
const TokenRowCard = memo(BasicTokenRowCard);

function BasicTokenRow({
  isHidden,
  ...cardProps
}: ITokenRowCardProps & {
  /** Left out by the filters or the search */
  isHidden: boolean;
}) {
  // Showing and hiding re-renders this wrapper, not the row inside it
  return (
    <YStack display={isHidden ? 'none' : 'flex'}>
      <TokenRowCard {...cardProps} />
    </YStack>
  );
}

const TokenRow = memo(BasicTokenRow);

// An element on the page by its testID. Web and desktop only: the page is
// the document
function findElementByTestId(testId: string): HTMLElement | undefined {
  return (
    globalThis.document?.querySelector<HTMLElement>(
      `[data-testid="${globalThis.CSS?.escape?.(testId) ?? testId}"]`,
    ) ?? undefined
  );
}

// A token's row on the page, by its key
function findTokenRowElement(key: string) {
  return findElementByTestId(`earn-desktop-row-${key}`);
}

// Whether any of an element shows in the list: inside the window and every
// box that clips it (on web, the page's own scroller), below the header the
// rows pass under once it is pinned
function isElementOnScreen(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const header = findElementByTestId(EARN_HEADER_TEST_ID);
  let top = Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
  let bottom = globalThis.innerHeight;
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (getComputedStyle(node).overflowY !== 'visible') {
      const box = node.getBoundingClientRect();
      top = Math.max(top, box.top);
      bottom = Math.min(bottom, box.bottom);
    }
  }
  return rect.height > 0 && rect.bottom > top && rect.top < bottom;
}

function BasicEarnDesktopEarnTab({
  refreshGeneration,
  catalogRows,
  accountEntries,
  positionReadState,
  catalogStates,
  onRetryCatalog,
  isRetryingCatalog,
  trendingAssets,
  fixedRateAssets,
  deposits,
  lendingOffers,
  walletHoldings,
  accountScope,
  accountRankReady,
  accountMarketsSettled,
  showWalletColumn,
  isWalletKnown,
  openRequest,
  categoryRequest,
  onShowList,
}: {
  refreshGeneration?: number;
  catalogRows?: IDesktopCatalogRow[];
  accountEntries?: IEarnDesktopAccountMarket[];
  positionReadState?: Parameters<typeof getCatalogDeposits>[2];
  trendingAssets: IEarnAvailableAsset[];
  fixedRateAssets: IEarnAvailableAsset[];
  catalogStates: IEarnTableCatalogStates;
  /** Reads the token lists again after a failure */
  onRetryCatalog: () => Promise<void>;
  isRetryingCatalog: boolean;
  deposits: IEarnDesktopPortfolioDeposits;
  lendingOffers: Map<string, IEarnDesktopLendingOffer[]>;
  walletHoldings: Map<string, IEarnDesktopWalletHolding>;
  accountScope: string;
  accountRankReady: boolean;
  accountMarketsSettled: boolean;
  /** False once it's known no wallet is connected */
  showWalletColumn: boolean;
  /** The wallet's balances are read, none of them failing */
  isWalletKnown: boolean;
  openRequest?: IEarnDesktopOpenRequest;
  categoryRequest?: IEarnDesktopCategoryRequest;
  /** Brings the list into view, for a request that keeps no row in place */
  onShowList?: () => void;
}) {
  const intl = useIntl();
  const media = useMedia();
  const [category, setCategory] = useState<ITokenCategory>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedNetworkIds, setSelectedNetworkIds] = useState<string[]>([]);
  const [openKey, setOpenKey] = useState<string>();
  // The filters the whole list shows under: another kind, network or search
  // folds it again, a sort or a refresh leaves it as it is
  const filterKey = JSON.stringify([
    category,
    selectedNetworkIds,
    searchText.trim(),
  ]);
  const [expandedKey, setExpandedKey] = useState<string>();
  const isExpanded = expandedKey === filterKey;
  if (expandedKey && !isExpanded) {
    setExpandedKey(undefined);
  }
  const [requestedRow, setRequestedRow] = useState<{
    key: string;
    rankScope?: string;
  }>();
  // No sort: tokens you hold or have deposited first, then by TVL
  const [tokenSort, setTokenSort] = useState<
    IEarnDesktopSortState<ITokenSort> | undefined
  >();

  const { stableSymbols, isStableListIn, hasStableListError, retryStableList } =
    useEarnStableAssetList({ enabled: !catalogRows });
  const { providers: aggregatedProviders, isSettled: protocolsSettled } =
    useEarnAllProtocols({ enabled: !catalogRows });
  const filtering = Boolean(catalogRows && selectedNetworkIds.length);
  const filteredCatalog = useDesktopCatalog({
    enabled: filtering,
    refreshGeneration,
    networkIds: selectedNetworkIds,
  });
  const buildCatalogRows = useCallback(
    (entries: IDesktopCatalogRow[]): IEarnTableRow[] => {
      const strategies = filterUSDaiOtherStrategyProtocols(
        entries.flatMap((entry) =>
          entry.offers.flatMap((offer) =>
            offer.kind === 'protocol' &&
            offer.catalogOffer &&
            isCatalogEntryAvailable(offer.catalogOffer)
              ? [offer.item]
              : [],
          ),
        ),
      );
      const result = entries.map((catalog) => {
        const { item, asset } = catalog;
        const isFixedRate = item.productType === 'fixed';
        const amounts = getCatalogDeposits(
          item,
          accountEntries ?? [],
          positionReadState,
        );
        return {
          catalog,
          asset,
          isFixedRate,
          catalogDeposits: amounts,
          strategies:
            !isFixedRate && item.symbol.toUpperCase() === 'USDC'
              ? strategies
              : undefined,
          key: (isFixedRate ? 'fixed:' : 'earn:') + item.assetId,
          networkIds: [...new Set(item.offers.map((offer) => offer.networkId))],
          depositedFiatValue: amounts.total,
          tvl: Number(item.tvlFiatValue ?? 0),
          rateAsset: asset,
          offerCount: item.offers.length,
        };
      });
      return accountRankReady ? sortEarnRowsByDefault(result) : result;
    },
    [accountEntries, accountRankReady, positionReadState],
  );
  // Every protocol's offers for each token, before a row is opened: the
  // token's TVL, its rates on picked networks and its open list's length
  const { symbolTvl, protocolsBySymbol } = useMemo(() => {
    const tvl = new Map<string, number>();
    const protocols = new Map<string, IStakeProtocolListItem[]>();
    aggregatedProviders.forEach((aggregated) => {
      aggregated.tokens.forEach((token) => {
        const key = token.symbol.toLowerCase();
        tvl.set(key, (tvl.get(key) ?? 0) + token.tvlValue);
        protocols.set(key, [...(protocols.get(key) ?? []), token.item]);
      });
    });
    return { symbolTvl: tvl, protocolsBySymbol: protocols };
  }, [aggregatedProviders]);

  // Each token's portfolio principal, read per asset (a provider's positions
  // arrive merged under its first token), plus its lending supply
  const depositedBySymbol = useMemo(() => {
    const map = new Map(deposits.byToken);
    lendingOffers.forEach((offers) =>
      offers.forEach((offer) => {
        if (offer.depositedFiatValue) {
          const key = offer.symbol.toLowerCase();
          map.set(key, (map.get(key) ?? 0) + offer.depositedFiatValue);
        }
      }),
    );
    return map;
  }, [deposits, lendingOffers]);

  const builtRows = useMemo<IEarnTableRow[]>(() => {
    if (catalogRows) return buildCatalogRows(catalogRows);
    const build = (asset: IEarnAvailableAsset, isFixedRate: boolean) => {
      const symbolKey = asset.symbol.toLowerCase();
      const lending = isFixedRate ? [] : (lendingOffers.get(symbolKey) ?? []);
      const lendingNetworks = lending.map((offer) => offer.market.networkId);
      return {
        key: `${isFixedRate ? 'fixed' : 'earn'}:${asset.symbol}`,
        asset,
        isFixedRate,
        networkIds: Array.from(
          new Set([
            ...asset.protocols.map((protocol) => protocol.networkId),
            ...lendingNetworks,
          ]),
        ),
        depositedFiatValue: depositedBySymbol.get(symbolKey) ?? 0,
        balance: walletHoldings.get(symbolKey)?.amount,
        balanceFiatValueUsd: walletHoldings.get(symbolKey)?.fiatValueUsd,
        tvl: symbolTvl.get(symbolKey) ?? 0,
        rateAsset: widenAssetAprWithLending(asset, lending),
        offerCount: buildTokenOffers({
          protocols: protocolsBySymbol.get(symbolKey) ?? [],
          lendingOffers: lendingOffers.get(symbolKey) ?? [],
          isFixedRate,
          isHeld: (item) =>
            isProtocolHeld({ deposits, item, symbol: asset.symbol }),
        }).length,
      };
    };
    const rows = [
      ...trendingAssets.map((asset) => build(asset, false)),
      ...fixedRateAssets.map((asset) => build(asset, true)),
    ].filter(
      // A token with nothing to offer is no row: once every protocol's list
      // is in, one with no option under it and no rate of its own to state
      // (the server lists USDai for a product it has no open option for,
      // which read "-" over "No data")
      (row) =>
        !protocolsSettled ||
        row.offerCount > 0 ||
        getAssetSortApr(row.rateAsset) > 0,
    );
    // Account positions arrive one provider at a time. Keep the catalog order
    // during the initial read, while each row can already show its own data.
    if (!accountRankReady || !protocolsSettled) return rows;
    return sortEarnRowsByDefault(rows);
  }, [
    buildCatalogRows,
    catalogRows,
    accountRankReady,
    protocolsSettled,
    depositedBySymbol,
    deposits,
    fixedRateAssets,
    lendingOffers,
    protocolsBySymbol,
    symbolTvl,
    trendingAssets,
    walletHoldings,
  ]);
  // A row rebuilt with the same content keeps its object, so the memoized
  // row skips the render when a refetch or poll changed other tokens only
  const allRows = useStableItems(builtRows, getRowKey);

  // A token's kind, as Loans and the pickers read it
  const classOfRow = useCallback(
    (row: IEarnTableRow) =>
      row.catalog?.item.category ??
      getLoanAssetType(row.asset.symbol, stableSymbols),
    [stableSymbols],
  );
  // The kinds the list has tokens of, then Fixed Income where it has some
  const categories = useMemo<ITokenCategory[]>(() => {
    const present = new Set(
      allRows.filter((row) => !row.isFixedRate).map(classOfRow),
    );
    return [
      'all',
      ...EARN_ASSET_CLASS_ORDER.filter((type) => present.has(type)),
      ...(allRows.some((row) => row.isFixedRate)
        ? (['fixedIncome'] as const)
        : []),
    ];
  }, [allRows, classOfRow]);
  // Fixed-rate tokens have a category of their own, so the kinds keep to
  // the flexible ones, as on the Tokens page
  const isRowOfCategory = useCallback(
    (row: IEarnTableRow, of: ITokenCategory) => {
      if (of === 'all') return true;
      if (of === 'fixedIncome') return row.isFixedRate;
      return !row.isFixedRate && classOfRow(row) === of;
    },
    [classOfRow],
  );
  const categoryRows = useMemo(
    () =>
      category === 'all'
        ? allRows
        : allRows.filter((row) => isRowOfCategory(row, category)),
    [allRows, category, isRowOfCategory],
  );

  const { availableNetworkIds, networkAssetCounts } = useMemo(() => {
    const counts: Record<string, number> = {};
    categoryRows.forEach((row) => {
      row.networkIds.forEach((networkId) => {
        counts[networkId] = (counts[networkId] ?? 0) + 1;
      });
    });
    return {
      availableNetworkIds: Object.keys(counts),
      networkAssetCounts: counts,
    };
  }, [categoryRows]);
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
    const keyword = searchText.trim().toLowerCase();
    return categoryRows.filter((row) => {
      if (
        selected.size > 0 &&
        !row.networkIds.some((networkId) => selected.has(networkId))
      ) {
        return false;
      }
      if (
        keyword &&
        !earnUtils.matchesSymbolKeyword(row.asset, keyword) &&
        !row.asset.name?.toLowerCase().includes(keyword)
      ) {
        return false;
      }
      return true;
    });
  }, [categoryRows, searchText, selectedNetworkIds]);

  // Every row stays mounted and the filters hide the others, so a category,
  // a network or the search shows and hides rows instead of building them
  // again
  const visibleKeys = useMemo(
    () => new Set(rows.map((row) => row.key)),
    [rows],
  );
  // With networks picked, a row in view speaks for its offers there alone:
  // their rates, their networks and, opened, the offers themselves
  const filteredRows = useMemo(() => {
    if (filtering) return buildCatalogRows(filteredCatalog.rows);
    if (!selectedNetworkIds.length) {
      return allRows;
    }
    return allRows.map((row): IEarnTableRow => {
      if (!visibleKeys.has(row.key)) {
        return row;
      }
      const symbolKey = row.asset.symbol.toLowerCase();
      const protocols = protocolsBySymbol.get(symbolKey) ?? [];
      const lending = lendingOffers.get(symbolKey) ?? [];
      return {
        ...row,
        networkFilter: {
          ...buildNetworkView({
            protocols,
            lendingOffers: lending,
            isFixedRate: row.isFixedRate,
            rowNetworkIds: row.networkIds,
            pickedNetworkIds: selectedNetworkIds,
            badges: row.asset.badges,
          }),
          pickedNetworkIds: selectedNetworkIds,
          offerCount: buildTokenOffers({
            protocols,
            lendingOffers: lending,
            isFixedRate: row.isFixedRate,
            networkIds: selectedNetworkIds,
            isHeld: (item) =>
              isProtocolHeld({ deposits, item, symbol: row.asset.symbol }),
          }).length,
        },
      };
    });
  }, [
    filtering,
    filteredCatalog.rows,
    buildCatalogRows,
    allRows,
    deposits,
    lendingOffers,
    protocolsBySymbol,
    selectedNetworkIds,
    visibleKeys,
  ]);
  const shownRows = useStableItems(filteredRows, getRowKey);
  // Highest first, then lowest first, then the list's own order again; by
  // the rate a row shows
  const sortedRows = useMemo(() => {
    if (!tokenSort) {
      return shownRows;
    }
    if (catalogRows)
      return shownRows.toSorted((a, b) =>
        compareCatalogValues(
          a.catalog?.item.rateRange?.max,
          b.catalog?.item.rateRange?.max,
          tokenSort.direction === 'desc',
        ),
      );
    const getSortApr = (row: IEarnTableRow) =>
      row.networkFilter
        ? (row.networkFilter.aprRange?.max ?? 0)
        : getAssetSortApr(row.rateAsset);
    const sign = tokenSort.direction === 'desc' ? -1 : 1;
    return shownRows.toSorted(
      (a, b) => sign * (getSortApr(a) - getSortApr(b)) || b.tvl - a.tvl,
    );
  }, [catalogRows, shownRows, tokenSort]);
  // The rows the filters leave, in order: the first ones show, and the rest
  // once the list is expanded
  const listedKeys = useMemo(
    () => sortedRows.map(getRowKey).filter((key) => visibleKeys.has(key)),
    [sortedRows, visibleKeys],
  );
  const shownKeys = useMemo(
    () =>
      new Set(listedKeys.slice(0, isExpanded ? undefined : TOKEN_ROW_LIMIT)),
    [isExpanded, listedKeys],
  );
  const moreCount = listedKeys.length - TOKEN_ROW_LIMIT;
  // Lending deposits may arrive after the portfolio has already ranked rows.
  // Keep a visible target until both reads settle, without delaying the sort.
  let expandAfterRanking = false;
  if (requestedRow) {
    const { key, rankScope } = requestedRow;
    const scope = JSON.stringify([
      accountScope,
      filterKey,
      tokenSort,
      openRequest?.at,
      categoryRequest?.at,
    ]);
    const index = listedKeys.indexOf(key);
    if (
      isExpanded ||
      key !== openKey ||
      index < 0 ||
      (rankScope && rankScope !== scope)
    ) {
      setRequestedRow(undefined);
    } else if (index < TOKEN_ROW_LIMIT) {
      if (accountRankReady && accountMarketsSettled) {
        setRequestedRow(undefined);
      } else if (!rankScope) {
        setRequestedRow({ key, rankScope: scope });
      }
    } else if (!rankScope) {
      setExpandedKey(filterKey);
      setRequestedRow(undefined);
    } else if (accountRankReady) {
      expandAfterRanking = true;
    }
  }
  // Fade when entering or leaving search, not on every edit to the query.
  const isSearching = Boolean(searchText.trim());
  const listOrderKey = useMemo(
    () => JSON.stringify([isSearching, selectedNetworkIds, tokenSort]),
    [isSearching, selectedNetworkIds, tokenSort],
  );
  const handleTokenSort = useCallback((key: ITokenSort) => {
    setTokenSort((current) => {
      if (current?.key !== key) {
        return { key, direction: 'desc' };
      }
      return current.direction === 'desc'
        ? { key, direction: 'asc' }
        : undefined;
    });
  }, []);

  // The open token above folds as the pressed one opens: the pressed row
  // stays where it was on screen instead of sliding up with the fold
  const pinScroll = useEarnDesktopScrollPin();
  const handleToggle = useCallback(
    (key: string, card: IElement | null) => {
      pinScroll(card);
      setOpenKey((current) => (current === key ? undefined : key));
    },
    [pinScroll],
  );

  // A token's breadcrumb on its pages comes back to its row, open, with
  // every offer for it in view: the filters let go of it if they hid it
  const openScrollTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => {
    if (!openRequest || isEarnHomeRequestAnswered('open', openRequest.at)) {
      return;
    }
    const symbol = openRequest.symbol.toLowerCase();
    const row =
      allRows.find(
        (item) =>
          item.catalog &&
          !item.isFixedRate &&
          item.asset.symbol.toLowerCase() === symbol,
      ) ??
      allRows.find(
        (item) => item.catalog && item.asset.symbol.toLowerCase() === symbol,
      ) ??
      allRows.find((item) => item.key.toLowerCase() === `earn:${symbol}`) ??
      allRows.find((item) => item.key.toLowerCase() === `fixed:${symbol}`);
    if (!row) {
      return;
    }
    answerEarnHomeRequest('open', openRequest.at);
    setCategory('all');
    setSearchText('');
    setSelectedNetworkIds([]);
    setOpenKey(row.key);
    setRequestedRow({ key: row.key });
    // Web and desktop only: the page scrolls as the document
    clearTimeout(openScrollTimerRef.current);
    openScrollTimerRef.current = setTimeout(() => {
      findTokenRowElement(row.key)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 50);
  }, [allRows, openRequest]);
  useEffect(() => () => clearTimeout(openScrollTimerRef.current), []);

  // A card's title asks for its category: every token of it, the other
  // filters let go. Compare all comes back to the list its window opened
  // over: the row open in the category stays open, where it is on screen,
  // as the rows around it change. Without one the list shows (OK-69081)
  const handledCategoryAtRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (
      !categoryRequest ||
      handledCategoryAtRef.current === categoryRequest.at
    ) {
      return;
    }
    handledCategoryAtRef.current = categoryRequest.at;
    const openRow =
      categoryRequest.keepsPlace && openKey
        ? allRows.find((row) => row.key === openKey)
        : undefined;
    const openRowElement =
      openRow && isRowOfCategory(openRow, categoryRequest.category)
        ? findTokenRowElement(openRow.key)
        : undefined;
    const keepsOpenRow = Boolean(
      openRowElement && isElementOnScreen(openRowElement),
    );
    if (keepsOpenRow && openKey) {
      pinScroll(openRowElement);
      setRequestedRow({ key: openKey });
    }
    setCategory(categoryRequest.category);
    setSearchText('');
    setSelectedNetworkIds([]);
    if (!keepsOpenRow) {
      setOpenKey(undefined);
      if (categoryRequest.keepsPlace) onShowList?.();
    }
  }, [
    allRows,
    categoryRequest,
    isRowOfCategory,
    onShowList,
    openKey,
    pinScroll,
  ]);

  const isFiltered = Boolean(
    searchText.trim() || selectedNetworkIds.length || category !== 'all',
  );
  const [mountedRowCount, setMountedRowCount] = useState(
    INITIAL_MOUNTED_TOKEN_ROWS,
  );
  // The new rows precede the toggle in tab order. Mount the first one even
  // if the keyboard reaches the toggle before the next batch.
  const focusOnExpand = useRef(false);
  const expandWithKeyboard = () => {
    focusOnExpand.current = true;
    setMountedRowCount((count) => Math.max(count, TOKEN_ROW_LIMIT + 1));
    setExpandedKey(filterKey);
  };
  useLayoutEffect(() => {
    if (!focusOnExpand.current) return;
    focusOnExpand.current = false;
    const firstNewKey = listedKeys[TOKEN_ROW_LIMIT];
    if (isExpanded && firstNewKey) findTokenRowElement(firstNewKey)?.focus();
  }, [isExpanded, listedKeys]);
  const requiresAllRowsMounted =
    isFiltered ||
    Boolean(tokenSort || openKey || openRequest || categoryRequest);
  const effectiveMountedRowCount = requiresAllRowsMounted
    ? sortedRows.length
    : Math.min(sortedRows.length, mountedRowCount);
  useEffect(() => {
    if (mountedRowCount >= sortedRows.length) {
      return undefined;
    }
    if (requiresAllRowsMounted) {
      setMountedRowCount(sortedRows.length);
      return undefined;
    }
    const timer = setTimeout(() => {
      setMountedRowCount((current) =>
        Math.min(sortedRows.length, current + TOKEN_ROW_MOUNT_BATCH_SIZE),
      );
    }, TOKEN_ROW_MOUNT_BATCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [mountedRowCount, requiresAllRowsMounted, sortedRows.length]);
  const mountedRows =
    effectiveMountedRowCount >= sortedRows.length
      ? sortedRows
      : sortedRows.slice(0, effectiveMountedRowCount);
  const unmountedRowsSpacerHeight =
    Math.max(0, shownKeys.size - mountedRows.length) * ROW_HEIGHT;
  let catalogState =
    catalogStates[
      category === 'all' || category === 'fixedIncome' ? category : 'trending'
    ];
  if (filtering) {
    catalogState = filteredCatalog.isLoading ? 'loading' : 'ready';
    if (filteredCatalog.failed) catalogState = 'unavailable';
  }
  const emptyWalletMode = catalogRows ? 'reserved' : 'hidden';
  const needsClassification =
    !catalogRows && (category === 'stable' || category === 'other');
  const missingClassification = Boolean(needsClassification && !isStableListIn);
  // The whole catalog read again under networks picked: the list is on its
  // way, not empty, until it is in
  const isWholeCatalogLoading = filtering && catalogStates.all === 'loading';
  const isAssetsLoading =
    catalogState === 'loading' ||
    isWholeCatalogLoading ||
    (missingClassification && !hasStableListError);
  const isEmpty =
    catalogState === 'ready' &&
    !isWholeCatalogLoading &&
    !missingClassification &&
    (!rows.length || (filtering && !filteredCatalog.rows.length));
  const isSearchEmpty = Boolean(
    isEmpty &&
    searchText.trim() &&
    categoryRows.some(
      (row) =>
        !selectedNetworkIds.length ||
        row.networkIds.some((networkId) =>
          selectedNetworkIds.includes(networkId),
        ),
    ),
  );
  const listRef = useEarnDesktopFadeIn(listOrderKey, {
    isEnabled: !isEmpty,
  });
  useLayoutEffect(() => {
    if (expandAfterRanking) {
      // Keep the pin through the first paint. Restoring anchoring before
      // that paint lets the browser follow the FAQ past the requested row.
      pinScroll(listRef.current, 0);
      setExpandedKey(filterKey);
    }
  }, [expandAfterRanking, filterKey, listRef, pinScroll]);
  // A miss gets a way back to every token, as the Loans tab's does
  const handleResetFilters = useCallback(() => {
    setCategory('all');
    setSearchText('');
    setSelectedNetworkIds([]);
  }, []);
  // A list that could not be read says so under the header, where its rows
  // are: in one line, alone when none came and over those that did
  const hasCatalogError = catalogState === 'unavailable';
  // With networks picked the list reads its own catalog. The whole one, which
  // the cards over the tabs come from too, failing is said here as well: the
  // line over the tabs leaves it to this list (OK-69806)
  const hasWholeCatalogError = filtering && catalogStates.all === 'unavailable';
  const hasClassificationError = needsClassification && hasStableListError;
  const hasListError =
    hasCatalogError || hasWholeCatalogError || hasClassificationError;
  const retryFiltered = filteredCatalog.retry;
  // One Retry reads every list that failed again
  const retryListReads = useCallback(async () => {
    await Promise.all([
      ...(hasCatalogError && filtering ? [retryFiltered()] : []),
      ...((hasCatalogError && !filtering) || hasWholeCatalogError
        ? [onRetryCatalog()]
        : []),
      ...(hasClassificationError ? [retryStableList()] : []),
    ]);
  }, [
    filtering,
    retryFiltered,
    hasCatalogError,
    hasWholeCatalogError,
    hasClassificationError,
    onRetryCatalog,
    retryStableList,
  ]);
  const listError = hasListError ? (
    <XStack px="$5">
      <EarnAccountMarketsError
        testID="earn-tokens-retry"
        onRetry={retryListReads}
        isRetrying={
          (hasCatalogError || hasWholeCatalogError) && isRetryingCatalog
        }
      />
    </XStack>
  ) : null;

  return (
    <YStack gap="$4">
      <XStack ai="center" jc="space-between" gap="$4" flexWrap="wrap">
        <CategoryPills
          categories={categories}
          value={category}
          onChange={setCategory}
        />
        <XStack ai="center" gap="$3">
          <NetworkFilterControl
            testID="earn-desktop-earn-network-filter"
            PillComponent={media.gtMd ? NetworkFilterPill : undefined}
            availableNetworkIds={availableNetworkIds}
            selectedNetworkIds={selectedNetworkIds}
            networkAssetCounts={networkAssetCounts}
            onSelectionChange={setSelectedNetworkIds}
            triggerProps={{
              ...NETWORK_TRIGGER_PROPS,
              bg: selectedNetworkIds.length ? '$bgActive' : '$transparent',
            }}
          />
          <EarnDesktopSearchField
            testID={EarnTestIDs.assetSearchInput}
            value={searchText}
            onChangeText={setSearchText}
          />
        </XStack>
      </XStack>
      <FixedIncomeOnlyContext.Provider value={category === 'fixedIncome'}>
        <WalletColumnContext.Provider
          value={showWalletColumn ? 'visible' : emptyWalletMode}
        >
          <WalletBalancesKnownContext.Provider value={isWalletKnown}>
            <YStack mx="$-5">
              <YStack testID={EARN_HEADER_TEST_ID} {...PINNED_HEADER_PROPS}>
                <ListItem gap={ROW_GAP} minHeight="$8">
                  <Stack {...COLUMNS.asset}>
                    <HeaderLabel>
                      {intl.formatMessage({ id: ETranslations.global_asset })}
                    </HeaderLabel>
                  </Stack>
                  <Stack {...COLUMNS.network} {...WIDE_ONLY}>
                    <HeaderLabel>
                      {intl.formatMessage({ id: ETranslations.global_network })}
                    </HeaderLabel>
                  </Stack>
                  {catalogRows ? (
                    <Stack {...COLUMNS.balance} {...WIDE_ONLY}>
                      <HeaderLabel align="right">
                        {intl.formatMessage({ id: ETranslations.earn_tvl })}
                      </HeaderLabel>
                    </Stack>
                  ) : (
                    <WalletColumn column={COLUMNS.balance}>
                      <HeaderLabel align="right">
                        {intl.formatMessage({
                          id: ETranslations.global_wallet_balance,
                        })}
                      </HeaderLabel>
                    </WalletColumn>
                  )}
                  <Stack {...COLUMNS.apr}>
                    <EarnDesktopSortLabel
                      sort="apr"
                      current={tokenSort}
                      onPress={handleTokenSort}
                      testID="earn-desktop-earn-sort-apr"
                    >
                      {intl.formatMessage({ id: ETranslations.defi_apr_apy })}
                    </EarnDesktopSortLabel>
                  </Stack>
                  <Stack w={END_COLUMN_WIDTH} flexShrink={0} />
                </ListItem>
              </YStack>
              <YStack ref={listRef}>
                {listError}
                {!isSearchEmpty &&
                !hasListError &&
                isAssetsLoading &&
                !rows.length
                  ? Array.from({ length: 6 }).map((_, index) => (
                      <ListItem
                        key={index}
                        minHeight={ROW_HEIGHT}
                        gap={ROW_GAP}
                      >
                        <XStack {...COLUMNS.asset} ai="center" gap="$3">
                          <Skeleton w="$8" h="$8" radius="round" />
                          <Skeleton w={96} h={18} borderRadius="$2" />
                        </XStack>
                        <Stack {...COLUMNS.network} {...WIDE_ONLY}>
                          <Skeleton w={64} h={18} borderRadius="$2" />
                        </Stack>
                        <Stack {...column(2.8, 'flex-end')}>
                          <Skeleton w={96} h={18} borderRadius="$2" />
                        </Stack>
                        <Stack w={END_COLUMN_WIDTH} flexShrink={0} />
                      </ListItem>
                    ))
                  : null}
                {!isSearchEmpty && (!isAssetsLoading || rows.length > 0) ? (
                  <>
                    {mountedRows.map((row) => (
                      <TokenRow
                        key={row.key}
                        row={row}
                        // Keep the open offers in the layout until the list expands.
                        isHidden={
                          !shownKeys.has(row.key) &&
                          !(expandAfterRanking && row.key === openKey)
                        }
                        isOpen={row.key === openKey}
                        onToggle={handleToggle}
                        lendingOffers={lendingOffers.get(
                          row.asset.symbol.toLowerCase(),
                        )}
                        deposits={deposits}
                      />
                    ))}
                    {unmountedRowsSpacerHeight > 0 ? (
                      <Stack
                        testID="earn-desktop-unmounted-rows-spacer"
                        h={unmountedRowsSpacerHeight}
                      />
                    ) : null}
                    {moreCount > 0 ? (
                      <XStack px="$5">
                        <EarnMoreToggle
                          testID="earn-desktop-earn-more"
                          pinScroll={pinScroll}
                          onKeyboardExpand={expandWithKeyboard}
                          count={moreCount}
                          isExpanded={isExpanded}
                          onPress={() =>
                            setExpandedKey(isExpanded ? undefined : filterKey)
                          }
                        />
                      </XStack>
                    ) : null}
                  </>
                ) : null}
              </YStack>
              {/* A miss must not inherit the last matching rows' fade. */}
              {isEmpty && !isSearchEmpty && !hasListError ? (
                <EarnListEmptyState
                  isFiltered={isFiltered}
                  onReset={isFiltered ? handleResetFilters : undefined}
                  resetTestID="earn-desktop-earn-reset"
                />
              ) : null}
              {isSearchEmpty ? (
                <EarnDesktopSearchEmpty
                  query={searchText}
                  kind="tokens"
                  testID="earn-desktop-earn-clear-search"
                  onClear={() => setSearchText('')}
                />
              ) : null}
            </YStack>
          </WalletBalancesKnownContext.Provider>
        </WalletColumnContext.Provider>
      </FixedIncomeOnlyContext.Provider>
    </YStack>
  );
}

export const EarnDesktopEarnTab = memo(BasicEarnDesktopEarnTab);
