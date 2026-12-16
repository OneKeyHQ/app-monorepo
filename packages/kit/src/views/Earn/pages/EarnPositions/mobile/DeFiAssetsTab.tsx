import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Empty, Spinner, Stack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnEmptyState } from '../../../components/EarnEmptyState';
import { useCardFocus, useFocusRequestOnce } from '../useCardFocus';

import { EarnPositionProtocolList } from './EarnPositionProtocolList';
import { useGroupExpansion } from './GroupRow';
import { usePortfolioPhoneDesign } from './portfolioPhoneDesign';
import { PortfolioPhoneShares } from './PortfolioPhoneTop';
import { withSentDepositCards } from './sentDeposits.utils';

import type { IEarnPositionCardHandlers } from './EarnPositionCard';
import type { IEarnProtocolView } from './earnPositionModel';
import type { IEarnCardLanding } from './useSentDepositCards';

const NO_CARDS: IEarnProtocolView[] = [];

export function DeFiAssetsTab({
  focusCardRequest,
  landingCardRequest,
  protocols,
  sentDepositCards = NO_CARDS,
  isLoading,
  isUnavailable = false,
  isNetworkFiltered = false,
  onClearNetworkFilter,
  pendingCountByProvider,
  networkFilter,
  onManage,
  onRedeem,
  onWarmRedeem,
}: {
  /** A Your loans card or the home's split: their cards, opened and scrolled to */
  focusCardRequest?: { cardKeys: string[]; at: number };
  /** A first deposit's holding just read: its card flashes once (D173) */
  landingCardRequest?: IEarnCardLanding;
  protocols: IEarnProtocolView[];
  /** Deposits sent and not read yet, on Pending cards (D174) */
  sentDepositCards?: IEarnProtocolView[];
  isLoading: boolean;
  isUnavailable?: boolean;
  isNetworkFiltered?: boolean;
  onClearNetworkFilter?: () => void;
  pendingCountByProvider: Record<string, number>;
  /** the page's network chip; sits right under the tabs on this tab */
  networkFilter: React.ReactNode;
} & IEarnPositionCardHandlers) {
  const intl = useIntl();
  const isPhoneDesign = usePortfolioPhoneDesign();
  const expansion = useGroupExpansion();
  // As in the wide layout: the group opens, the page scrolls to it and its
  // header lights up
  const { flashKeys, registerAnchor, scrollToCards, flashCards } = useCardFocus(
    {
      isOpen: expansion.isExpanded,
      open: expansion.open,
    },
  );
  useFocusRequestOnce(
    focusCardRequest,
    useCallback(
      (request: { cardKeys: string[] }) => scrollToCards(request.cardKeys),
      [scrollToCards],
    ),
  );
  useFocusRequestOnce(
    landingCardRequest,
    useCallback(
      (request: IEarnCardLanding) => flashCards(request.cardKeys),
      [flashCards],
    ),
  );
  const cards = useMemo(
    () => withSentDepositCards(protocols, sentDepositCards),
    [protocols, sentDepositCards],
  );

  let placeholder: React.ReactNode = null;
  if (cards.length === 0 && (isLoading || !isUnavailable)) {
    if (isLoading) {
      placeholder = (
        <Stack ai="center" py="$8">
          <Spinner size="large" />
        </Stack>
      );
    } else if (isPhoneDesign) {
      // The list's own rows fading out under the empty bar (P157)
      placeholder = (
        <Stack px="$5">
          <EarnEmptyState
            ghost="group"
            testID="earn-my-portfolio-empty"
            title={intl.formatMessage({
              id: isNetworkFiltered
                ? ETranslations.market_no_positions
                : ETranslations.earn_portfolio_no_positions_yet__title,
            })}
            action={
              isNetworkFiltered && onClearNetworkFilter
                ? {
                    label: intl.formatMessage({
                      id: ETranslations.global_clear,
                    }),
                    onPress: onClearNetworkFilter,
                    testID: 'earn-my-portfolio-clear-network',
                  }
                : undefined
            }
          />
        </Stack>
      );
    } else {
      placeholder = (
        // Product: illustration and title only; earn_no_orders_desc as the
        // subtitle would repeat the title.
        <Empty
          illustration="BlockPercentage"
          title={intl.formatMessage({
            id: ETranslations.earn_no_assets_deposited,
          })}
        />
      );
    }
  }

  return (
    <YStack gap="$4" pb="$2">
      <Stack px="$5" pt="$3" ai="flex-start">
        {networkFilter}
      </Stack>
      {/* The split by protocol over the cards; a first load shows none
          (P158), a failed read none of its parts */}
      {isPhoneDesign && !isLoading && !isUnavailable ? (
        <Stack px="$5">
          <PortfolioPhoneShares protocols={protocols} />
        </Stack>
      ) : null}
      {placeholder}
      <EarnPositionProtocolList
        protocols={cards}
        expansion={expansion}
        registerAnchor={registerAnchor}
        flashKeys={flashKeys}
        pendingCountByProvider={pendingCountByProvider}
        onManage={onManage}
        onRedeem={onRedeem}
        onWarmRedeem={onWarmRedeem}
      />
      {/* scopes still landing behind the rows already shown */}
      {isLoading && cards.length > 0 ? (
        <Stack ai="center" py="$4">
          <Spinner size="small" />
        </Stack>
      ) : null}
    </YStack>
  );
}
