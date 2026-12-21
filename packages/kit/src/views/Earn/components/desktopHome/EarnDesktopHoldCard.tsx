import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Accordion,
  Button,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  getFontSize,
  useMedia,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import { Currency } from '@onekeyhq/kit/src/components/Currency';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { convertFiat } from '@onekeyhq/kit/src/utils/fiatConvert';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useWarmOffersDeposit } from '../../pages/EarnRouter/useWarmOffersDeposit';
import { getEarnYearlyEstimate } from '../../utils/availableAssetsUtils';
import {
  LIST_HIDDEN_STYLE,
  getListHeightTransition,
  getListRowMotion,
} from '../../utils/earnListMotion';
import { AprText } from '../AprText';
import { EarnAprSuffixText } from '../EarnAprSuffixText';
import { EarnPhoneSectionTitle } from '../EarnPhoneSectionTitle';

import { ANIMATE_ONLY_BG_COLOR } from './earnDesktopColorEase';
import { getHoldRowImageUri, getHoldRowTarget } from './earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';
import {
  EarnDesktopSurfaceProvider,
  SurfaceNetworkLogos,
  SurfaceToken,
  buildKeyboardPressProps,
  usePressableSurface,
} from './earnDesktopPressable';
import { EarnMoreToggle } from './EarnMoreToggle';
import { renderEarnBonusMark } from './renderEarnBonusMark';
import { useEarnDesktopSurfaces } from './useEarnDesktopSurfaces';

import type {
  IEarnDesktopHoldOffer,
  IEarnDesktopHoldRow,
} from './earnDesktopHome.utils';

// Five rows, then the rest open in place
const ROW_LIMIT = 5;
// The phone home's sections show four rows each
const PHONE_ROW_LIMIT = 4;
const MORE_ROWS_VALUE = 'more';
// The pointer resting this long on a row gets its deposit form's data ready;
// passing over the list doesn't
const WARM_INTENT_MS = 100;
// The rows on screen are read ahead this long after the list settles, a row
// at a time
const READ_AHEAD_DELAY_MS = 800;
const READ_AHEAD_GAP_MS = 250;
const ROW_HEIGHT = 68;
const ROW_GAP = '$3';
// A tile's own padding on each side
const TILE_PX = '$4';
// The Earn table's last column, less the tile's padding: the rates end where
// the table's do
const ACTION_WIDTH = 80;
// The table's proportions below, so the two lists read alike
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
  // Measured from the tile's edge, as the table's is from the page's: the
  // network, the balance and the rate then stand over the table's columns
  asset: { ...column(3), ml: '$-4' } as const,
  network: column(1.4),
  balance: column(1.4, 'flex-end'),
  apr: column(1.4, 'flex-end', 136),
};
const stopPropagation = (event: { stopPropagation: () => void }) =>
  event.stopPropagation();

// The first column, its content inside the tile's padding. The padding is
// the content's, not the column's: a column's own padding would add to its
// share of the row
function AssetColumn({ children }: { children: ReactNode }) {
  return (
    <XStack {...COLUMNS.asset} ai="center">
      <XStack flex={1} minWidth={0} ai="center" gap="$3" pl={TILE_PX}>
        {children}
      </XStack>
    </XStack>
  );
}
// A hidden amount is asterisks, which sit at the cap height. Lowered by this
// share of their size, as the hero lowers its own, they center on the line the
// words beside them fill
const ASTERISK_DROP = 0.16;

// The best offer's rate, colored the way the table colors it
export function OfferRate({
  offer,
  size = '$bodyLgMedium',
  showsUnit = false,
}: {
  offer: IEarnDesktopHoldOffer;
  size?: '$bodyLgMedium' | '$bodyMdMedium';
  // Where no column label says what the rate is (the offer cards): its
  // unit after it, as the phone's lists write it
  showsUnit?: boolean;
}) {
  if (offer.catalogOffer) {
    const { aprInfo, rate } = offer.catalogOffer;
    if (!aprInfo && !rate) return <SizableText size={size}>—</SizableText>;
    return (
      <AprText
        hideSuffix={!showsUnit}
        size={size}
        asset={{
          aprInfo,
          aprWithoutFee: rate?.value ?? '',
          rewardUnit: rate?.kind === 'apr' ? 'APR' : 'APY',
        }}
      />
    );
  }
  if (offer.kind === 'lending') {
    const apy = new BigNumber(offer.offer.apy);
    // A rate the server sent malformed reads as none, never as NaN%
    const rate = apy.isFinite() ? `${apy.toFixed(2)}%` : '–';
    return showsUnit ? (
      <EarnAprSuffixText size={size} text={rate} fallbackUnit="APY" />
    ) : (
      <SizableText size={size}>{rate}</SizableText>
    );
  }
  const { item } = offer;
  return (
    <AprText
      hideSuffix={!showsUnit}
      size={size}
      asset={{
        aprWithoutFee: item.provider.aprWithoutFee ?? '',
        aprInfo: item.aprInfo,
        rewardUnit: item.provider.rewardUnit,
      }}
    />
  );
}

// A phone's width: the rate's column in every row, so the balances keep one
// edge. A badge takes a line of its own under the rate's, where the widest
// fits, leaving the symbol and the whole balance their room
const NARROW_RATE_WIDTH = 96;
// Two lines of a row (an amount at 24 over its 16 tall second line) and the
// token's icon (md)
const NARROW_SECOND_LINE_HEIGHT = 16;
const TWO_LINES_HEIGHT = 24 + NARROW_SECOND_LINE_HEIGHT;
const TOKEN_ICON_SIZE = 32;
// The rows' first lines on one line across the tiles: a row with a badge
// grows downwards. This much above and below two lines makes the tile's
// height, as centring did
const NARROW_ROW_PY = (ROW_HEIGHT - TWO_LINES_HEIGHT) / 2;
const NARROW_ICON_MT = (TWO_LINES_HEIGHT - TOKEN_ICON_SIZE) / 2;

// What the balance would earn in a year at that rate
function YearlyLine({ row }: { row: IEarnDesktopHoldRow }) {
  const earnCopy = useEarnDesktopHomeCopy();
  const [best] = row.offers;
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ hideValue: isHidden }] = useSettingsValuePersistAtom();
  const yearlyAmount =
    row.recommendation?.item.annualEarningsFiatValue ??
    getEarnYearlyEstimate({
      fiatValue: row.fiatValueUsd,
      apr: best.apr,
    });
  // No balance or no rate: nothing a year, so no line. A recommendation says
  // zero where its offer pays points or has no rate known
  if (yearlyAmount === undefined || !new BigNumber(yearlyAmount).gt(0)) {
    return null;
  }
  // Under a cent the value formatter writes "< 0.01", a bound already, so no
  // "≈" goes in front. Hidden, every line keeps it, or its absence would tell
  const yearly = new BigNumber(
    convertFiat({
      value: yearlyAmount,
      sourceCurrency: row.recommendation?.currency ?? USD_CURRENCY_ID,
      targetCurrency: currencyInfo.id,
      currencyMap,
    }),
  );
  const isUnderCent = yearly.gt(0) && yearly.lt(0.01);
  return (
    <XStack ai="baseline" gap="$1">
      {isHidden || !isUnderCent ? (
        <SizableText size="$bodySm" color="$textSubdued">
          ≈
        </SizableText>
      ) : null}
      <Currency
        hideValue
        size="$bodySm"
        color="$textSubdued"
        formatter="value"
        sourceCurrency={row.recommendation?.currency ?? USD_CURRENCY_ID}
        numberOfLines={1}
        y={
          isHidden
            ? Math.round(getFontSize('$bodySm') * ASTERISK_DROP)
            : undefined
        }
      >
        {yearlyAmount}
      </Currency>
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {earnCopy.aYear}
      </SizableText>
    </XStack>
  );
}

function RowBalance({ row }: { row: IEarnDesktopHoldRow }) {
  return (
    <>
      <NumberSizeableTextWrapper
        hideValue
        size="$bodyLgMedium"
        formatter="balance"
        numberOfLines={1}
      >
        {row.amount}
      </NumberSizeableTextWrapper>
      <Currency
        hideValue
        size="$bodySm"
        color="$textSubdued"
        formatter="value"
        sourceCurrency={row.recommendation?.currency ?? USD_CURRENCY_ID}
        numberOfLines={1}
      >
        {row.recommendation?.item.balanceFiatValue ?? row.fiatValueUsd}
      </Currency>
    </>
  );
}

function BasicHoldRow({
  row,
  isWide,
  spreadNetworks,
  onOpenRow,
  onWarmRow,
}: {
  row: IEarnDesktopHoldRow;
  isWide: boolean;
  spreadNetworks: boolean;
  onOpenRow: (row: IEarnDesktopHoldRow) => void;
  // Gets the deposit modal's form ready, so it opens complete
  onWarmRow: (row: IEarnDesktopHoldRow) => void;
}) {
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  // Hover and press colors ease in, as the open rows of the table do
  const colorTransition = reduceMotion ? undefined : 'quick';
  const onPress = () => onOpenRow(row);
  const onWarm = useCallback(() => onWarmRow(row), [onWarmRow, row]);
  // The cards' steps: at rest a tile is the card color, never the hover or
  // open-row color the Earn table below uses
  const { surface, handlers: surfaceHandlers } = usePressableSurface(
    !row.offersUnavailable,
  );
  const warmTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(warmTimerRef.current), [onWarm]);
  const handlers = useMemo(
    () =>
      surfaceHandlers
        ? {
            ...surfaceHandlers,
            onHoverIn: () => {
              surfaceHandlers.onHoverIn();
              clearTimeout(warmTimerRef.current);
              warmTimerRef.current = setTimeout(onWarm, WARM_INTENT_MS);
            },
            onHoverOut: () => {
              surfaceHandlers.onHoverOut();
              clearTimeout(warmTimerRef.current);
            },
            // A touch has no hover: the press itself starts it
            onPressIn: () => {
              surfaceHandlers.onPressIn();
              onWarm();
            },
          }
        : undefined,
    [onWarm, surfaceHandlers],
  );
  // A press that came without a rest on the row starts the read too
  const handleButtonPressIn = useCallback(
    (event: { stopPropagation: () => void }) => {
      stopPropagation(event);
      onWarm();
    },
    [onWarm],
  );
  const [best] = row.offers;
  const symbol = row.token.symbol;
  // The rate shown is the best offer's, so its badge (a bonus, and why the
  // rate is green) is too, as the offer cards and the Earn table show it
  const badges =
    best?.kind === 'protocol' ? best.item.provider.badges : undefined;
  const badgeElement = renderEarnBonusMark(badges);
  const symbolText = (
    <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
      {symbol}
    </SizableText>
  );
  const rateDetails = best ? (
    <>
      {row.recommendation ? (
        <AprText hideSuffix size="$bodyLgMedium" asset={row.asset} />
      ) : (
        <OfferRate offer={best} />
      )}
      <YearlyLine row={row} />
    </>
  ) : (
    <SizableText size="$bodyLgMedium" color="$textSubdued">
      —
    </SizableText>
  );
  const tokenImageUri = getHoldRowImageUri(row);
  return (
    <EarnDesktopSurfaceProvider value={surface}>
      <XStack
        testID={`earn-desktop-hold-${symbol}`}
        role="button"
        aria-disabled={row.offersUnavailable}
        ai={isWide ? 'center' : 'flex-start'}
        gap={ROW_GAP}
        minHeight={ROW_HEIGHT}
        px={TILE_PX}
        py={isWide ? undefined : NARROW_ROW_PY}
        borderRadius="$3"
        borderCurve="continuous"
        bg={surface}
        transition={colorTransition}
        animateOnly={ANIMATE_ONLY_BG_COLOR}
        cursor={
          !platformEnv.isNativeAndroid && !row.offersUnavailable
            ? 'pointer'
            : undefined
        }
        userSelect="none"
        onPress={row.offersUnavailable ? undefined : onPress}
        // Reached by Tab, Enter comes next: as the pointer resting on it
        onFocus={row.offersUnavailable ? undefined : onWarm}
        {...handlers}
        {...(row.offersUnavailable
          ? undefined
          : buildKeyboardPressProps(onPress))}
      >
        {isWide ? (
          <>
            <AssetColumn>
              {/* No chain on the token: the row is the token on every
                  network, and the next column names them */}
              <SurfaceToken size="md" tokenImageUri={tokenImageUri} />
              {/* The symbol alone, no line under it (D100) */}
              <XStack flex={1} ai="center" gap="$2" minWidth={0}>
                {symbolText}
                {badgeElement}
              </XStack>
            </AssetColumn>
            <XStack {...COLUMNS.network} ai="center">
              <SurfaceNetworkLogos
                networkIds={row.networkIds}
                testID={`earn-desktop-hold-networks-${symbol}`}
                spread={spreadNetworks}
              />
            </XStack>
            <YStack {...COLUMNS.balance}>
              <RowBalance row={row} />
            </YStack>
            <YStack {...COLUMNS.apr}>{rateDetails}</YStack>
            <XStack w={ACTION_WIDTH} flexShrink={0} jc="flex-end">
              <Button
                testID={`earn-desktop-hold-earn-${symbol}`}
                size="small"
                variant="secondary"
                // The row is the Tab stop with the same action: one stop a
                // row, not two
                tabIndex={-1}
                disabled={row.offersUnavailable}
                transition={colorTransition}
                animateOnly={ANIMATE_ONLY_BG_COLOR}
                // Button stops the press at itself, so the row under it does
                // not open the same page a second time. Stopping the press-in
                // too keeps the row at its hover color while the button is
                // held, so only the button looks pressed
                onPressIn={handleButtonPressIn}
                onPress={onPress}
              >
                {/* The one word of every way in: the window it opens (12-11) */}
                {intl.formatMessage({ id: ETranslations.earn_deposit })}
              </Button>
            </XStack>
          </>
        ) : (
          <>
            <YStack mt={NARROW_ICON_MT}>
              <SurfaceToken size="md" tokenImageUri={tokenImageUri} />
            </YStack>
            {/* One column has no room for a network column: the networks
                take the second line, their rings over its edges so the row
                keeps its height */}
            <YStack flex={1} minWidth={0}>
              {symbolText}
              <XStack h={NARROW_SECOND_LINE_HEIGHT} ai="center">
                <SurfaceNetworkLogos
                  networkIds={row.networkIds}
                  size="$3.5"
                  testID={`earn-desktop-hold-networks-${symbol}`}
                />
              </XStack>
            </YStack>
            {/* A number is never cut short: the names give way first */}
            <YStack ai="flex-end" flexShrink={0}>
              <RowBalance row={row} />
            </YStack>
            {/* A phone's width has no room for the badge beside the symbol
                or the rate; under the rate's lines it still says why the
                rate is green */}
            <YStack ai="flex-end" flexShrink={0} minWidth={NARROW_RATE_WIDTH}>
              {rateDetails}
              {badgeElement ? <XStack mt="$1">{badgeElement}</XStack> : null}
            </YStack>
          </>
        )}
      </XStack>
    </EarnDesktopSurfaceProvider>
  );
}

// The card re-renders when the page loses or regains focus (the deposit
// modal opening or closing); the rows keep their render
const HoldRow = memo(BasicHoldRow);

function HeaderLabel({
  children,
  align = 'left',
}: {
  children: string;
  align?: 'left' | 'right';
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

// The column labels, on the page over the tiles' content. The token's
// column has none: the symbols name themselves (D100)
function HoldLabels() {
  const intl = useIntl();
  return (
    <XStack h="$8" ai="center" gap={ROW_GAP} px={TILE_PX} mt="$3">
      <Stack {...COLUMNS.asset} />
      <Stack {...COLUMNS.network}>
        <HeaderLabel>
          {intl.formatMessage({ id: ETranslations.global_network })}
        </HeaderLabel>
      </Stack>
      <Stack {...COLUMNS.balance}>
        <HeaderLabel align="right">
          {intl.formatMessage({ id: ETranslations.global_wallet_balance })}
        </HeaderLabel>
      </Stack>
      <Stack {...COLUMNS.apr}>
        <HeaderLabel align="right">
          {intl.formatMessage({ id: ETranslations.defi_apr_apy })}
        </HeaderLabel>
      </Stack>
      <Stack w={ACTION_WIDTH} flexShrink={0} />
    </XStack>
  );
}

// The modal opens on the token on every network, at the offer the row shows
const toWarmTarget = (row: IEarnDesktopHoldRow) => ({
  symbol: row.asset.symbol,
  networkId: getHoldRowTarget(row).networkId,
  offers: row.offers,
  allNetworks: true,
});

/**
 * Earns on your holding: what the wallet holds, a row per token over every
 * network it sits on, with the best rate Earn has for it on any network the
 * wallet uses. The title and labels stand on the page and every row is a
 * tile of its own, so the section reads in layers instead of as one flat
 * card. A row opens the deposit modal for that token on all networks.
 *
 * On the phone home the section shows its first rows under the phone's
 * section title, whose chevron opens the page with every row; that page
 * shows them all with no title of its own.
 */
function BasicEarnDesktopHoldCard({
  rows,
  onOpenRow,
  variant = 'section',
  onOpenAll,
}: {
  rows: IEarnDesktopHoldRow[];
  onOpenRow: (row: IEarnDesktopHoldRow) => void;
  variant?: 'section' | 'phone' | 'page';
  /** The phone home: the page with every row */
  onOpenAll?: () => void;
}) {
  const intl = useIntl();
  const media = useMedia();
  const reduceMotion = useReducedMotion();
  const isWide = media.gtMd && variant !== 'phone';
  const [isExpanded, setIsExpanded] = useState(false);
  let shown = isExpanded ? rows : rows.slice(0, ROW_LIMIT);
  if (variant === 'phone') {
    shown = rows.slice(0, PHONE_ROW_LIMIT);
  } else if (variant === 'page') {
    shown = rows;
  }
  const warm = useWarmOffersDeposit();
  const handleWarmRow = useCallback(
    (row: IEarnDesktopHoldRow) => {
      if (!row.offersUnavailable) warm(toWarmTarget(row));
    },
    [warm],
  );
  // The deposit modal's code and every row's offers as the holdings show,
  // with no request; a row's form data once the pointer rests on it
  useEffect(() => {
    rows.forEach((row) => {
      if (!row.offersUnavailable) warm(toWarmTarget(row), { withData: false });
    });
  }, [rows, warm]);
  // And the rows on screen read ahead once the page is quiet, one after
  // another, so a tap (no hover on a phone) or a quick click opens the modal
  // complete too
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const shownKey = shown
    .filter((row) => !row.offersUnavailable)
    .map((row) => row.key)
    .join('|');
  useEffect(() => {
    let index = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const readNext = () => {
      const row = shownRef.current[index];
      if (!row) {
        return;
      }
      index += 1;
      if (!row.offersUnavailable) warm(toWarmTarget(row));
      timer = setTimeout(readNext, READ_AHEAD_GAP_MS);
    };
    timer = setTimeout(readNext, READ_AHEAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [shownKey, warm]);
  const moreCount = rows.length - ROW_LIMIT;
  const renderRow = (row: IEarnDesktopHoldRow) => (
    <HoldRow
      key={row.key}
      row={row}
      isWide={isWide}
      spreadNetworks={variant === 'section' && media.gtLg}
      onOpenRow={onOpenRow}
      onWarmRow={handleWarmRow}
    />
  );
  if (variant === 'phone') {
    return (
      <YStack gap="$3">
        {/* The chevron only when the page holds more than the rows here */}
        <EarnPhoneSectionTitle
          title={intl.formatMessage({
            id: ETranslations.earns_on_your_holding__title,
          })}
          testID="earn-phone-holdings-title"
          onPress={rows.length > PHONE_ROW_LIMIT ? onOpenAll : undefined}
        />
        <YStack gap="$2" px="$pagePadding">
          {shown.map(renderRow)}
        </YStack>
      </YStack>
    );
  }
  if (variant === 'page') {
    return (
      <YStack>
        {isWide ? <HoldLabels /> : null}
        <YStack gap="$2" mt={isWide ? '$1' : 0}>
          {shown.map(renderRow)}
        </YStack>
      </YStack>
    );
  }
  return (
    // The wider gap above sets the title apart from the hero
    <YStack mt="$4">
      <SizableText size="$headingXl">
        {intl.formatMessage({ id: ETranslations.earns_on_your_holding__title })}
      </SizableText>
      {isWide ? <HoldLabels /> : null}
      <YStack gap="$2" mt={isWide ? '$1' : '$3'}>
        {rows.slice(0, ROW_LIMIT).map(renderRow)}
      </YStack>
      {/* The rest unfold under the first rows, and fade as they fold */}
      {moreCount > 0 ? (
        <Accordion
          type="single"
          collapsible
          value={isExpanded ? MORE_ROWS_VALUE : ''}
        >
          <Accordion.Item value={MORE_ROWS_VALUE}>
            <Accordion.HeightAnimator
              transition={getListHeightTransition(isExpanded, reduceMotion)}
            >
              <Accordion.Content
                unstyled
                transition="quick"
                animateOnly={ANIMATE_ONLY_OPACITY}
                exitStyle={LIST_HIDDEN_STYLE}
              >
                <YStack gap="$2" pt="$2">
                  {rows.slice(ROW_LIMIT).map((row, index) => (
                    <YStack
                      key={row.key}
                      {...getListRowMotion(index, reduceMotion)}
                    >
                      {renderRow(row)}
                    </YStack>
                  ))}
                </YStack>
              </Accordion.Content>
            </Accordion.HeightAnimator>
          </Accordion.Item>
        </Accordion>
      ) : null}
      {moreCount > 0 ? (
        // On the tiles' content edge, under the token icons
        <XStack pl="$4">
          <EarnMoreToggle
            testID="earn-desktop-hold-more"
            count={moreCount}
            isExpanded={isExpanded}
            onPress={() => setIsExpanded((prev) => !prev)}
          />
        </XStack>
      ) : (
        // The room the "N more" line leaves under its text, so the next
        // section starts as far below a short list
        <YStack h="$3" />
      )}
    </YStack>
  );
}

// A bar in a box of the loaded text's line height
function SkeletonLine({
  height,
  width,
  barHeight,
  radius,
}: {
  height: number;
  width: number;
  barHeight: number;
  radius?: number;
}) {
  return (
    <YStack h={height} jc="center">
      <Skeleton
        w={width}
        h={barHeight}
        {...(radius === undefined ? { borderRadius: '$2' } : { radius })}
      />
    </YStack>
  );
}

// An amount over its second line, as the balance and rate columns show them
function SkeletonPair({ top, bottom }: { top: number; bottom: number }) {
  return (
    <>
      <SkeletonLine height={24} width={top} barHeight={16} />
      <SkeletonLine height={16} width={bottom} barHeight={12} />
    </>
  );
}

// The loaded section's boxes, a full page of tiles and the "N more" line
// included, so the page keeps its height when the rows land
export function EarnDesktopHoldCardSkeleton({
  variant = 'section',
}: {
  variant?: 'section' | 'phone' | 'page';
}) {
  const media = useMedia();
  const isWide = media.gtMd && variant !== 'phone';
  const surfaces = useEarnDesktopSurfaces();
  const isPhone = variant === 'phone';
  const isSection = variant === 'section';
  let rowCount = ROW_LIMIT;
  if (isPhone) {
    rowCount = PHONE_ROW_LIMIT;
  }
  let skeletonRowsTop: '$1' | '$3' | 0 = isWide ? '$1' : 0;
  if (variant === 'section' && !isWide) {
    skeletonRowsTop = '$3';
  }
  let title: ReactNode = (
    <SkeletonLine height={28} width={200} barHeight={20} radius={10} />
  );
  if (isPhone) {
    // The phone section title's row
    title = (
      <XStack minHeight="$12" px="$pagePadding" py="$1" ai="center">
        <Skeleton w={200} h={20} borderRadius="$2" />
      </XStack>
    );
  } else if (variant === 'page') {
    title = null;
  }
  return (
    <YStack mt={variant === 'section' ? '$4' : 0} gap={isPhone ? '$3' : 0}>
      {title}
      {isWide ? (
        <XStack h="$8" ai="center" gap={ROW_GAP} px={TILE_PX} mt="$3">
          <AssetColumn>
            <Skeleton
              w={40}
              h={isSection ? 10 : 12}
              {...(isSection ? { radius: 5 } : { borderRadius: '$2' })}
            />
          </AssetColumn>
          <Stack {...COLUMNS.network}>
            <Skeleton
              w={52}
              h={isSection ? 10 : 12}
              {...(isSection ? { radius: 5 } : { borderRadius: '$2' })}
            />
          </Stack>
          <Stack {...COLUMNS.balance}>
            <Skeleton
              w={84}
              h={isSection ? 10 : 12}
              {...(isSection ? { radius: 5 } : { borderRadius: '$2' })}
            />
          </Stack>
          <Stack {...COLUMNS.apr}>
            <Skeleton
              w={52}
              h={isSection ? 10 : 12}
              {...(isSection ? { radius: 5 } : { borderRadius: '$2' })}
            />
          </Stack>
          <Stack w={ACTION_WIDTH} flexShrink={0} />
        </XStack>
      ) : null}
      <YStack
        gap="$2"
        // Where the loaded rows sit in each layout
        mt={skeletonRowsTop}
        px={isPhone ? '$pagePadding' : undefined}
      >
        {Array.from({ length: rowCount }).map((_, index) =>
          isSection ? (
            <Skeleton key={index} h={ROW_HEIGHT} radius={12} />
          ) : (
            <XStack
              key={index}
              ai="center"
              gap={ROW_GAP}
              h={ROW_HEIGHT}
              px={TILE_PX}
              borderRadius="$3"
              borderCurve="continuous"
              bg={surfaces.rest}
            >
              {isWide ? (
                <>
                  <AssetColumn>
                    <Skeleton w="$8" h="$8" radius="round" />
                    <Skeleton w={56} h={16} borderRadius="$2" />
                  </AssetColumn>
                  {/* Two network logos' outline, inside their rings: the
                      2 px ring SurfaceNetworkLogos draws, as Token's badge */}
                  <XStack {...COLUMNS.network} ai="center" pl="$0.5">
                    <Skeleton w={38} h={20} borderRadius="$full" />
                  </XStack>
                  <YStack {...COLUMNS.balance}>
                    <SkeletonPair top={72} bottom={48} />
                  </YStack>
                  <YStack {...COLUMNS.apr}>
                    <SkeletonPair top={48} bottom={88} />
                  </YStack>
                  <XStack w={ACTION_WIDTH} flexShrink={0} jc="flex-end">
                    <Skeleton w={52} h={30} radius="round" />
                  </XStack>
                </>
              ) : (
                <>
                  <Skeleton w="$8" h="$8" radius="round" />
                  <YStack flex={1} minWidth={0}>
                    <SkeletonLine height={24} width={48} barHeight={16} />
                    {/* Inside the logos' 2 px ring, as above */}
                    <YStack h={NARROW_SECOND_LINE_HEIGHT} jc="center" pl="$0.5">
                      <Skeleton w={28} h={14} borderRadius="$full" />
                    </YStack>
                  </YStack>
                  <YStack ai="flex-end">
                    <SkeletonPair top={72} bottom={48} />
                  </YStack>
                  <YStack ai="flex-end" minWidth={NARROW_RATE_WIDTH}>
                    <SkeletonPair top={48} bottom={88} />
                  </YStack>
                </>
              )}
            </XStack>
          ),
        )}
      </YStack>
      {variant === 'section' ? (
        <XStack h={44} ai="center" pl="$4">
          <Skeleton w={88} h={12} radius={6} />
        </XStack>
      ) : null}
    </YStack>
  );
}

export const EarnDesktopHoldCard = memo(BasicEarnDesktopHoldCard);
