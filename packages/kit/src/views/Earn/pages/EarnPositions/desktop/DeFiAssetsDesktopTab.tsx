import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { ProtocolValueCell } from '@onekeyhq/kit/src/components/DeFi/ProtocolValueCell';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnListEmptyState } from '../../../components/EarnListEmptyState';
import { isEarnDesktopDesignPlatform } from '../../../hooks/useEarnLayout';
import { EarnTestIDs } from '../../../testIDs';
import { GroupRow, useGroupExpansion } from '../mobile/GroupRow';
import { prioritizeAtRiskPositions } from '../mobile/myPortfolio.utils';
import { withSentDepositCards } from '../mobile/sentDeposits.utils';
import { useRepeatedProtocolNetworkNames } from '../mobile/useRepeatedProtocolNetworkNames';
import { useCardFocus, useFocusRequestOnce } from '../useCardFocus';

import { EarnPortfolioOverview } from './EarnPortfolioOverview';
import { EarnPositionDesktopBlock } from './EarnPositionDesktopBlock';

import type { IEarnPositionCardHandlers } from '../mobile/EarnPositionCard';
import type { IEarnProtocolView } from '../mobile/earnPositionModel';
import type { IEarnCardLanding } from '../mobile/useSentDepositCards';

const NO_CARDS: IEarnProtocolView[] = [];
const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

function EmptyDesktopPortfolio({
  isFiltered,
  onClear,
}: {
  isFiltered: boolean;
  onClear?: () => void;
}) {
  const intl = useIntl();
  return (
    // On the page's edges, as the split and the cards it stands for
    <YStack testID="earn-desktop-portfolio-empty" mt="$4" mx="$5">
      <Stack h={22} jc="center" aria-hidden pointerEvents="none">
        <Stack h={10} borderRadius="$full" bg="$bgStrong" />
      </Stack>
      <YStack
        testID="earn-desktop-portfolio-empty-cards"
        mt="$4"
        gap="$3"
        pointerEvents="none"
        aria-hidden
        style={{
          WebkitMaskImage:
            'linear-gradient(180deg, #000 10%, transparent 100%)',
          maskImage: 'linear-gradient(180deg, #000 10%, transparent 100%)',
        }}
      >
        {[0, 1].map((index) => (
          <YStack
            key={index}
            testID={`earn-desktop-portfolio-empty-card-${index}`}
            bg="$bgSubdued"
            borderRadius="$4"
            px="$5"
            py="$4"
          >
            <XStack ai="center" gap="$3">
              <Stack w={32} h={32} borderRadius="$full" bg="$bgStrong" />
              <YStack flex={1} gap="$2">
                <Stack
                  w={index === 0 ? 72 : 60}
                  h={14}
                  borderRadius={6}
                  bg="$bgStrong"
                />
                <Stack
                  w={index === 0 ? 96 : 84}
                  h={10}
                  borderRadius={6}
                  bg="$bgStrong"
                />
              </YStack>
              <Stack
                w={index === 0 ? 64 : 56}
                h={14}
                borderRadius={6}
                bg="$bgStrong"
              />
            </XStack>
            <XStack mt="$4" jc="space-between">
              <Stack w={120} h={12} borderRadius={6} bg="$bgStrong" />
              <Stack w={72} h={12} borderRadius={6} bg="$bgStrong" />
            </XStack>
            <XStack mt="$4" jc="space-between">
              <Stack w={96} h={12} borderRadius={6} bg="$bgStrong" />
              <Stack w={56} h={12} borderRadius={6} bg="$bgStrong" />
            </XStack>
          </YStack>
        ))}
      </YStack>
      <SizableText mt="$2" size="$headingMd" textAlign="center">
        {intl.formatMessage({
          id: isFiltered
            ? ETranslations.market_no_positions
            : ETranslations.earn_portfolio_no_positions_yet__title,
        })}
      </SizableText>
      {onClear ? (
        <Button
          testID="earn-desktop-portfolio-clear-network"
          alignSelf="center"
          mt="$3"
          size="small"
          variant="secondary"
          onPress={onClear}
        >
          {intl.formatMessage({ id: ETranslations.global_clear })}
        </Button>
      ) : null}
    </YStack>
  );
}

/**
 * DeFi Assets in the wide layout, the way the wallet DeFi Portfolio reads on
 * desktop: the allocation overview, then one open card per protocol per
 * network, its holdings as tables. A share of the overview's bar opens its
 * cards and scrolls the page to them. The phone tab's empty and loading
 * states.
 */
function BasicDeFiAssetsDesktopTab({
  focusRequest,
  focusCardRequest,
  landingCardRequest,
  protocols,
  sentDepositCards = NO_CARDS,
  isLoading,
  isUnavailable = false,
  isNetworkFiltered = false,
  onClearNetworkFilter,
  pendingCountByProvider,
  onManage,
  onRedeem,
  onWarmRedeem,
}: {
  /** A share of the home's split: its protocols' cards, once they are in */
  focusRequest?: { protocols: string[]; at: number };
  /** A Your loans card: its market's one card, once it is in */
  focusCardRequest?: { cardKeys: string[]; at: number };
  /** A first deposit's holding just read: its card flashes once (D173) */
  landingCardRequest?: IEarnCardLanding;
  protocols: IEarnProtocolView[];
  /**
   * Deposits sent and not read yet, on Pending cards (D174): drawn with the
   * cards, out of the overview's split
   */
  sentDepositCards?: IEarnProtocolView[];
  isLoading: boolean;
  isUnavailable?: boolean;
  isNetworkFiltered?: boolean;
  onClearNetworkFilter?: () => void;
  pendingCountByProvider: Record<string, number>;
} & IEarnPositionCardHandlers) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const expansion = useGroupExpansion();
  // The cards a share of the bar or a request scrolls to
  const { flashKeys, registerAnchor, scrollToCards, flashCards } = useCardFocus(
    {
      isOpen: expansion.isExpanded,
      open: expansion.open,
    },
  );
  const cards = useMemo(
    () =>
      prioritizeAtRiskPositions(
        withSentDepositCards(protocols, sentDepositCards),
      ),
    [protocols, sentDepositCards],
  );
  const networkNames = useRepeatedProtocolNetworkNames(cards);
  const priceUnavailableLabel = intl.formatMessage({
    id: ETranslations.wallet_price_unavailable,
  });
  // A share of the split is a protocol across networks, "N more" several:
  // all their cards, the page scrolled to the first of them
  const handleOpenSplitProtocols = useCallback(
    (protocolKeys: string[]) =>
      scrollToCards(
        prioritizeAtRiskPositions(protocols)
          .filter((protocol) =>
            protocolKeys.includes(protocol.protocol.toLowerCase()),
          )
          .map((protocol) => protocol.key),
      ),
    [protocols, scrollToCards],
  );
  // The home's split asked for a protocol: done once its cards are in, or
  // dropped if they don't come
  useFocusRequestOnce(
    focusRequest,
    useCallback(
      (request: { protocols: string[] }) =>
        handleOpenSplitProtocols(request.protocols),
      [handleOpenSplitProtocols],
    ),
  );
  // A Your loans card asked for its market's card, the same way
  useFocusRequestOnce(
    focusCardRequest,
    useCallback(
      (request: { cardKeys: string[] }) => scrollToCards(request.cardKeys),
      [scrollToCards],
    ),
  );
  // A first deposit landed: its card flashes where it is
  useFocusRequestOnce(
    landingCardRequest,
    useCallback(
      (request: IEarnCardLanding) => flashCards(request.cardKeys),
      [flashCards],
    ),
  );

  let placeholder: React.ReactNode = null;
  if (cards.length === 0 && (isLoading || !isUnavailable)) {
    if (isLoading) {
      placeholder = (
        <Stack
          ai="center"
          pt={isEarnDesktopDesignPlatform() ? 28 : '$8'}
          pb="$8"
        >
          <Spinner size="large" />
        </Stack>
      );
    } else if (isEarnDesktopDesignPlatform()) {
      placeholder = (
        <EmptyDesktopPortfolio
          isFiltered={isNetworkFiltered}
          onClear={isNetworkFiltered ? onClearNetworkFilter : undefined}
        />
      );
    } else {
      // As every Earn list's empty state (GLOBAL-09)
      placeholder = (
        <EarnListEmptyState
          isFiltered={isNetworkFiltered}
          onReset={onClearNetworkFilter}
          resetTestID="earn-desktop-portfolio-clear-network"
          title={intl.formatMessage({
            id: isNetworkFiltered
              ? ETranslations.market_no_positions
              : ETranslations.earn_no_assets_deposited,
          })}
        />
      );
    }
  }

  return (
    <YStack gap="$8" pb="$4">
      {!isLoading && !isUnavailable ? (
        <EarnPortfolioOverview
          protocols={protocols}
          onOpenSplitProtocols={handleOpenSplitProtocols}
        />
      ) : null}
      {placeholder}
      {cards.length > 0 ? (
        <YStack gap="$4">
          {cards.map((protocol) => (
            <GroupRow
              key={protocol.key}
              name={protocol.name}
              logoURI={protocol.logoURI}
              networkId={protocol.networkId}
              networkName={networkNames.get(protocol.key)}
              subtitle={intl.formatMessage(
                { id: ETranslations.perp_liquidation_map_positions__desc },
                { count: protocol.positions.length },
              )}
              pendingCount={pendingCountByProvider[protocol.key] ?? 0}
              expanded={expansion.isExpanded(protocol.key)}
              onToggle={() => expansion.toggle(protocol.key)}
              anchorRef={(node) => registerAnchor(protocol.key, node)}
              isHighlighted={flashKeys.has(protocol.key)}
              testID={EarnTestIDs.portfolioItem(protocol.name)}
              total={
                <ProtocolValueCell
                  value={protocol.value.value}
                  currencySymbol={currencyInfo.symbol}
                  priceUnavailableLabel={priceUnavailableLabel}
                  isUnavailable={!protocol.value.hasAvailableValue}
                  size="$headingLg"
                  textAlign="right"
                  numberOfLines={1}
                  fontVariant={TABULAR_NUMS}
                />
              }
            >
              {protocol.positions.map((position) => (
                <EarnPositionDesktopBlock
                  key={position.key}
                  position={position}
                  onManage={onManage}
                  onRedeem={onRedeem}
                  onWarmRedeem={onWarmRedeem}
                />
              ))}
            </GroupRow>
          ))}
        </YStack>
      ) : null}
      {/* scopes still landing behind the cards already shown */}
      {isLoading && cards.length > 0 ? (
        <Stack ai="center" py="$4">
          <Spinner size="small" />
        </Stack>
      ) : null}
    </YStack>
  );
}

// Kept mounted while hidden on web; re-renders only when its own data changes
export const DeFiAssetsDesktopTab = memo(BasicDeFiAssetsDesktopTab);
