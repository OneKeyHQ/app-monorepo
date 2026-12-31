import { useEffect, useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  Icon,
  Image,
  SizableText,
  Stack,
  Tooltip,
  XStack,
} from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { getEarnProviderDisplayName } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { formatTvl } from '../../../Staking/components/ProtocolDisplayShared';
import { getProtocolAprDisplay } from '../../../Staking/components/UniversalStake';
import { AprText } from '../../components/AprText';
import {
  getCatalogMaturity,
  getCatalogProviderName,
} from '../../components/desktopHome/desktopCatalog';
import {
  collectLendingOffers,
  collectNetworkOffers,
} from '../../components/desktopHome/earnDesktopHome.utils';
import { useDesktopCatalog } from '../../components/desktopHome/useDesktopCatalog';
import { useEarnDesktopMarkets } from '../../components/desktopHome/useEarnDesktopHomeData';
import { EarnAprSuffixText } from '../../components/EarnAprSuffixText';
import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
} from '../../hooks/useEarnLayout';
import {
  buildUSDaiStrategyOfferKey,
  fetchUSDaiOtherStrategyProtocols,
  getUSDaiStrategyCopy,
} from '../../utils/usdAiOtherStrategy';

import {
  compareCatalogOfferRates,
  groupCatalogDeposits,
} from './earnCatalogAssets';
import {
  buildOffersFirstFrameKey,
  keepFirstFrame,
  readFirstFrame,
} from './earnFirstFrameCache';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IntlShape } from 'react-intl';

const EMPTY_OFFERS: IEarnDesktopHoldOffer[] = [];

// The same deposit offers as the home row, scoped to one network.
export function useEarnRouterOffers({
  symbol,
  networkId,
  enabled = true,
}: {
  symbol: string;
  networkId: string;
  enabled?: boolean;
}) {
  const desktop = useIsEarnDesktopDesign();
  const legacyEnabled = enabled && !desktop;
  const { rows, isLoading, failed, retry } = useDesktopCatalog({
    enabled: desktop && enabled,
  });
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountId = activeAccount.account?.id;
  const accountNetworkId = activeAccount.network?.id;
  const { result: protocols } = usePromiseResult(async () => {
    if (!legacyEnabled) return [];
    const [own, strategies] = await Promise.all([
      backgroundApiProxy.serviceStaking
        .getProtocolList({ symbol, accountId, networkId: accountNetworkId })
        .catch(() => [] as IStakeProtocolListItem[]),
      symbol.toUpperCase() === 'USDC' && networkId === 'evm--42161'
        ? fetchUSDaiOtherStrategyProtocols({
            accountId,
            networkId: accountNetworkId,
          })
        : Promise.resolve([] as IStakeProtocolListItem[]),
    ]);
    const dedupedStrategies = strategies
      .filter(
        (strategyItem) =>
          !own.some(
            (item) =>
              item.provider.name.toLowerCase() ===
                strategyItem.provider.name.toLowerCase() &&
              item.network.networkId === strategyItem.network.networkId,
          ),
      )
      .map((strategyItem) => ({
        ...strategyItem,
        symbol: 'USDai',
      }));
    return [...own, ...dedupedStrategies];
  }, [accountId, accountNetworkId, legacyEnabled, networkId, symbol]);
  const { offerMarkets, isLoaded: isMarketsLoaded } = useEarnDesktopMarkets({
    enabled: legacyEnabled,
    isActive: legacyEnabled,
  });
  // The offers the home row counted (or the last read), until these are in
  const firstFrameKey = buildOffersFirstFrameKey({
    accountId,
    networkId,
    symbol,
  });
  const isFetched = Boolean(protocols) && isMarketsLoaded;
  const keptOffers =
    isFetched || !legacyEnabled
      ? undefined
      : readFirstFrame<IEarnDesktopHoldOffer[]>(firstFrameKey);
  const fetchedOffers = useMemo(() => {
    if (desktop) {
      const byAsset = groupCatalogDeposits(
        rows.filter(
          ({ item }) => item.symbol.toLowerCase() === symbol.toLowerCase(),
        ),
        (id) => id === networkId,
      );
      return [...byAsset.values()]
        .flatMap((group) => group.offers)
        .toSorted(compareCatalogOfferRates);
    }
    if (!protocols) {
      return EMPTY_OFFERS;
    }
    return collectNetworkOffers({
      networkId,
      // Older symbol-scoped responses omit the symbol on each protocol.
      protocols: protocols.map((item) =>
        item.symbol ? item : { ...item, symbol },
      ),
      lendingOffers:
        collectLendingOffers({ markets: offerMarkets }).get(
          symbol.toLowerCase(),
        ) ?? [],
    }).map((offer) =>
      symbol.toUpperCase() === 'USDC' &&
      offer.kind === 'protocol' &&
      offer.item.symbol?.toUpperCase() === 'USDAI'
        ? {
            ...offer,
            key: buildUSDaiStrategyOfferKey(offer.key),
            strategyKind: 'usdai-usdc' as const,
          }
        : offer,
    );
  }, [desktop, rows, offerMarkets, networkId, protocols, symbol]);
  useEffect(() => {
    if (legacyEnabled && isFetched && fetchedOffers.length) {
      keepFirstFrame(firstFrameKey, fetchedOffers);
    }
  }, [legacyEnabled, fetchedOffers, firstFrameKey, isFetched]);
  const hasKeptOffers = enabled && Boolean(keptOffers?.length);
  return {
    offers: hasKeptOffers && keptOffers ? keptOffers : fetchedOffers,
    isLoaded: desktop
      ? enabled && !isLoading && !failed
      : isFetched || hasKeptOffers,
    hasCatalogError: desktop && enabled && failed,
    retryCatalog: desktop && enabled ? retry : undefined,
  };
}

// The token an offer takes in: a market's reserve, or the protocol row's own
// (the full list tags each row with it)
export const getOfferSymbol = (
  offer: IEarnDesktopHoldOffer,
  fallback: string,
) =>
  offer.kind === 'lending' ? offer.offer.symbol : offer.item.symbol || fallback;

export const getOfferName = (offer: IEarnDesktopHoldOffer) => {
  if (offer.kind === 'lending') {
    return (
      offer.catalogOffer?.providerName ||
      offer.offer.displayLabel ||
      offer.offer.marketLabel
    );
  }
  return offer.catalogOffer
    ? getCatalogProviderName(
        offer.item.provider.name,
        offer.catalogOffer.providerName,
      )
    : getEarnProviderDisplayName(offer.item.provider.name);
};

export const getOfferLogo = (offer: IEarnDesktopHoldOffer) =>
  offer.kind === 'lending'
    ? offer.offer.market.logoURI
    : offer.item.provider.logoURI;

// A vault names itself; a fixed rate says how long is left, as the Earn
// table's row does
export const getOfferSubtitle = (
  offer: IEarnDesktopHoldOffer,
  intl: IntlShape,
) => {
  if (offer.strategyKind === 'usdai-usdc') {
    return getUSDaiStrategyCopy(intl.locale).subtitle;
  }
  if (offer.kind === 'lending') {
    if (offer.offer.marketPair) return offer.offer.marketPair;
    return offer.catalogOffer?.kind === 'lending' &&
      offer.catalogOffer.providerName &&
      offer.catalogOffer.marketName !== offer.catalogOffer.providerName
      ? offer.catalogOffer.marketName
      : undefined;
  }
  if (!offer.isFixedRate) {
    return offer.item.provider.vaultName;
  }
  if (offer.catalogOffer) return getCatalogMaturity(offer.catalogOffer);
  const { daysRemaining } = offer.item.provider;
  const days = Number(daysRemaining ?? '');
  return daysRemaining && Number.isFinite(days)
    ? intl.formatMessage(
        { id: ETranslations.earn_number_days_left },
        { number: days },
      )
    : undefined;
};

// Where a deposit goes, in a line: the protocol, then its vault or its pair
// where it has one ("Morpho Pangolins USDC", "Morpho WETH / USDC 86%"). A
// vault already named after its protocol ("Bitway Absolute Return") stands
// alone
export const getOfferTarget = (offer: IEarnDesktopHoldOffer) => {
  const name = getOfferName(offer);
  if (offer.kind === 'lending') {
    return [name, offer.offer.marketPair].filter(Boolean).join(' ');
  }
  const vaultName = offer.isFixedRate
    ? undefined
    : offer.item.provider.vaultName?.trim();
  if (!vaultName) {
    return name;
  }
  return vaultName.toLowerCase().startsWith(name.toLowerCase())
    ? vaultName
    : `${name} ${vaultName}`;
};

export function getOfferTvl(offer: IEarnDesktopHoldOffer, intl: IntlShape) {
  if (offer.catalogOffer) {
    const { tvlFiatValue } = offer.catalogOffer;
    const currency = offer.catalogCurrency?.toUpperCase();
    if (tvlFiatValue === null || !currency) return '—';
    const compact = intl.formatNumber(Number(tvlFiatValue), {
      notation: 'compact',
      maximumFractionDigits: 2,
    });
    return currency === 'USD' ? `$${compact}` : `${compact} ${currency}`;
  }
  return offer.kind === 'lending'
    ? offer.offer.tvlText
    : formatTvl(offer.item.provider.tvl);
}

// A mark's color, by what it is: a bonus is a success, a bridge or a swap
// informs (a bridge that can't run warns), the rest stay neutral
const MARK_TONES = {
  default: { bg: '$bgStrong', color: '$iconSubdued' },
  success: { bg: '$bgSuccess', color: '$iconSuccess' },
  info: { bg: '$bgInfo', color: '$iconInfo' },
  warning: { bg: '$bgCaution', color: '$iconCaution' },
} as const;

export type IOfferMarkTone = keyof typeof MARK_TONES;

// A tag as a mark after the name, where words crowded the card: the
// network by its logo, a bonus a star, a bridge a bridge. Its words come
// on hover, and to a screen reader
export function OfferMark({
  label,
  icon,
  imageUri,
  tone = 'default',
  testID,
}: {
  label: string;
  icon?: IKeyOfIcons;
  imageUri?: string;
  tone?: IOfferMarkTone;
  testID?: string;
}) {
  const colors = MARK_TONES[tone];
  return (
    <Tooltip
      placement="top"
      renderContent={label}
      renderTrigger={
        <Stack
          testID={testID}
          aria-label={label}
          w="$5"
          h="$5"
          ai="center"
          jc="center"
          flexShrink={0}
          borderRadius="$full"
          bg={imageUri ? undefined : colors.bg}
        >
          {imageUri ? (
            <Image
              w="$5"
              h="$5"
              borderRadius="$full"
              source={{ uri: imageUri }}
            />
          ) : null}
          {!imageUri && icon ? (
            <Icon name={icon} size="$3.5" color={colors.color} />
          ) : null}
        </Stack>
      }
    />
  );
}

// The server's bonus tag: the one tag a star stands for (12-06 B9), never
// matched by its words
const EARN_BONUS_TAG_KEY = 'earn_bonus';

function getOfferBonusBadge(offer: IEarnDesktopHoldOffer) {
  if (offer.catalogOffer?.bonusLabel)
    return { tag: offer.catalogOffer.bonusLabel };
  return offer.kind === 'protocol'
    ? offer.item.provider.badges?.find(
        (badge) => badge.tagKey === EARN_BONUS_TAG_KEY,
      )
    : undefined;
}

// How an offer's money comes back out, as the protocol list is to tell it
// (backend ask: provider.withdrawal). Nothing is assumed where it is absent
export type IEarnOfferWithdrawal = NonNullable<
  IStakeProtocolListItem['provider']['withdrawal']
>;

const WITHDRAWAL_KINDS: ReadonlyArray<IEarnOfferWithdrawal['kind']> = [
  'instant',
  'queue',
  'unbonding',
];

const isWithdrawalKind = (
  value: unknown,
): value is IEarnOfferWithdrawal['kind'] =>
  WITHDRAWAL_KINDS.some((kind) => kind === value);

// Server payloads are untyped at runtime: an unknown kind or a wait that
// isn't a positive number of seconds reads as no field
export function readOfferWithdrawal(
  offer: IEarnDesktopHoldOffer,
): IEarnOfferWithdrawal | undefined {
  if (offer.catalogOffer) {
    const { withdrawal } = offer.catalogOffer;
    const path =
      withdrawal.find((entry) => entry.kind === 'queue' && entry.waitSeconds) ??
      withdrawal.find(
        (entry) => entry.kind === 'unbonding' && entry.waitSeconds,
      ) ??
      withdrawal.find((entry) => entry.kind !== 'instant') ??
      withdrawal[0];
    return (
      path && { kind: path.kind, waitSeconds: path.waitSeconds || undefined }
    );
  }
  if (offer.kind !== 'protocol') {
    return undefined;
  }
  const { provider } = offer.item;
  const raw: unknown = provider.withdrawal;
  if (!raw || typeof raw !== 'object' || !('kind' in raw)) {
    return undefined;
  }
  if (!isWithdrawalKind(raw.kind)) {
    return undefined;
  }
  const waitSeconds =
    'waitSeconds' in raw &&
    typeof raw.waitSeconds === 'number' &&
    Number.isFinite(raw.waitSeconds) &&
    raw.waitSeconds > 0
      ? raw.waitSeconds
      : undefined;
  return { kind: raw.kind, waitSeconds };
}

const DAY_SECONDS = 24 * 60 * 60;

// The wait as its mark's label: a queue's at most so many days, an
// unbonding period its days. Instant money, or a wait with no length,
// gets no mark
export function getOfferWaitLabel(
  withdrawal: IEarnOfferWithdrawal | undefined,
  intl: IntlShape,
) {
  if (
    !withdrawal ||
    withdrawal.kind === 'instant' ||
    withdrawal.waitSeconds === undefined
  ) {
    return undefined;
  }
  return intl.formatMessage(
    {
      id:
        withdrawal.kind === 'queue'
          ? ETranslations.earn_up_to_number_days
          : ETranslations.earn_number_days,
    },
    { number: Math.ceil(withdrawal.waitSeconds / DAY_SECONDS) },
  );
}

const hasOfferWait = (offer: IEarnDesktopHoldOffer) => {
  const withdrawal = readOfferWithdrawal(offer);
  return Boolean(
    withdrawal &&
    withdrawal.kind !== 'instant' &&
    withdrawal.waitSeconds !== undefined,
  );
};

// The offer's own marks after its name: a fixed rate's lock, the server's
// bonus as a star and the hourglass of a wait to withdraw, where the
// protocol list tells it. The desktop design and the phone design's Earn
// panel draw the hourglass (P493); the old phone flow keeps to the first two
export const hasOfferMarks = (
  offer: IEarnDesktopHoldOffer,
  withWait = isEarnDesktopDesignPlatform(),
) =>
  Boolean(
    offer.isFixedRate ||
    getOfferBonusBadge(offer) ||
    (withWait && hasOfferWait(offer)),
  );

export type IOfferMarkItem = {
  key: 'fixed' | 'bonus' | 'wait';
  label: string;
  icon: IKeyOfIcons;
  tone: IOfferMarkTone;
};

// The offer's marks in order, each with the words it stands for: drawn after
// the name, and listed by a tap on them in the phone design (P417, P494)
export function getOfferMarkItems(
  offer: IEarnDesktopHoldOffer,
  intl: IntlShape,
  withWait = isEarnDesktopDesignPlatform(),
): IOfferMarkItem[] {
  const items: IOfferMarkItem[] = [];
  if (offer.isFixedRate) {
    items.push({
      key: 'fixed',
      label: intl.formatMessage({ id: ETranslations.defi_fixed_rate }),
      icon: 'LockOutline',
      tone: 'default',
    });
  }
  const bonus = getOfferBonusBadge(offer);
  if (bonus) {
    items.push({
      key: 'bonus',
      label: bonus.tag,
      icon: 'Ai2StarSolid',
      tone: 'success',
    });
  }
  const waitLabel = withWait
    ? getOfferWaitLabel(readOfferWithdrawal(offer), intl)
    : undefined;
  if (waitLabel) {
    items.push({
      key: 'wait',
      label: waitLabel,
      icon: 'HourglassOutline',
      tone: 'default',
    });
  }
  return items;
}

export function OfferMarks({
  offer,
  withWait,
}: {
  offer: IEarnDesktopHoldOffer;
  withWait?: boolean;
}) {
  const intl = useIntl();
  return (
    <>
      {getOfferMarkItems(offer, intl, withWait).map((item) => (
        <OfferMark
          key={item.key}
          testID={`earn-offer-mark-${item.key}`}
          label={item.label}
          icon={item.icon}
          tone={item.tone}
        />
      ))}
    </>
  );
}

// What sets the offer apart, after its name in a protocol row. The desktop
// design draws the cards' marks; native keeps the words (a fixed rate, the
// server's tags) until the phone's offer card replaces them (P phase 1)
export const hasOfferBadges = (offer: IEarnDesktopHoldOffer) =>
  isEarnDesktopDesignPlatform()
    ? hasOfferMarks(offer)
    : Boolean(
        offer.isFixedRate ||
        (offer.kind === 'protocol' && offer.item.provider.badges?.length),
      );

export function OfferBadges({ offer }: { offer: IEarnDesktopHoldOffer }) {
  const intl = useIntl();
  if (!hasOfferBadges(offer)) {
    return null;
  }
  if (isEarnDesktopDesignPlatform()) {
    return (
      <XStack testID="earn-offer-marks" ai="center" gap="$1" flexShrink={0}>
        <OfferMarks offer={offer} />
      </XStack>
    );
  }
  const badges = offer.kind === 'protocol' ? offer.item.provider.badges : [];
  return (
    <>
      {offer.isFixedRate ? (
        <Badge badgeType="default" badgeSize="sm">
          <Badge.Text>
            {intl.formatMessage({ id: ETranslations.defi_fixed_rate })}
          </Badge.Text>
        </Badge>
      ) : null}
      {badges?.map((badge) => (
        <Badge key={badge.tag} badgeType={badge.badgeType} badgeSize="sm">
          <Badge.Text>{badge.tag}</Badge.Text>
        </Badge>
      ))}
    </>
  );
}

// On light, the green a picked card's rate takes: dark enough for 4.5:1 on
// the card's grey (4.57 there), where the theme's comes to 4.0
const PICKED_SUCCESS_TEXT_LIGHT = '#1C764E';

// The rate as a protocol row writes it: with its unit, and struck through
// when the protocol no longer pays it
function OfferSwitchRate({
  offer,
  isOnPicked = false,
}: {
  offer: IEarnDesktopHoldOffer;
  // On a picked card's lighter grey
  isOnPicked?: boolean;
}) {
  const isLight = useThemeVariant() === 'light';
  if (offer.catalogOffer) {
    const { aprInfo, rate } = offer.catalogOffer;
    if (rate?.kind === 'points') {
      const label = aprInfo?.highlight ?? aprInfo?.normal;
      return (
        <SizableText size="$headingLg" color={label?.color}>
          {label?.text ?? rate.value}
        </SizableText>
      );
    }
    if (!aprInfo && !rate)
      return <SizableText size="$headingLg">—</SizableText>;
    return (
      <AprText
        size="$headingLg"
        asset={{
          aprInfo,
          aprWithoutFee: rate?.value ?? '',
          rewardUnit: rate?.kind === 'apr' ? 'APR' : 'APY',
        }}
      />
    );
  }
  if (offer.kind === 'lending') {
    return (
      <EarnAprSuffixText
        text={`${new BigNumber(offer.offer.apy).toFixed(2)}% APY`}
        size="$headingLg"
      />
    );
  }
  const display = getProtocolAprDisplay({ protocol: offer.item });
  if (!display) {
    return null;
  }
  return display.textDecorationLine === 'line-through' ? (
    <SizableText
      size="$headingLg"
      color={display.color}
      textDecorationLine="line-through"
    >
      {display.text}
    </SizableText>
  ) : (
    <EarnAprSuffixText
      text={display.text}
      size="$headingLg"
      color={
        isOnPicked && isLight && display.color === '$textSuccess'
          ? PICKED_SUCCESS_TEXT_LIGHT
          : display.color
      }
    />
  );
}

// An offer as Earn's protocol rows show it: the row over a form, the offer
// cards, the guide's offer and the better rate after a withdrawal
export function buildOfferRowProps(
  offer: IEarnDesktopHoldOffer,
  { intl, isOnPicked }: { intl: IntlShape; isOnPicked?: boolean },
) {
  const tvl = getOfferTvl(offer, intl);
  return {
    logoURI: getOfferLogo(offer),
    name: getOfferName(offer),
    nameAccessory: <OfferBadges offer={offer} />,
    subtitle: getOfferSubtitle(offer, intl),
    aprElement: <OfferSwitchRate offer={offer} isOnPicked={isOnPicked} />,
    tvlText: tvl || undefined,
  };
}
