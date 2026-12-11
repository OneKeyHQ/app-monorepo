import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  HeightTransition,
  Icon,
  Image,
  SizableText,
  Stack,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type {
  IEarnDetailFact,
  IStakeEarnDetail,
} from '@onekeyhq/shared/types/staking';

import { EarnText } from '../../../Staking/components/ProtocolDetails/EarnText';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';
import { formatEarnMaturity } from '../../utils/earnMaturity';
import {
  buildHeadlineApyParts,
  isYieldSheetAvailable,
} from '../EarnProtocolDetails/mobile/yieldSegments.utils';

import {
  readEarnUnstakingPeriod,
  useEarnExitRows,
  warmEarnExitRows,
} from './earnExitWays';
import { getOfferSymbol } from './EarnRouterOffer';

import type { IEarnExitRow } from './earnExitWays';
import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

const DAY_MS = 24 * 60 * 60 * 1000;
// Every line in the facts' panel, a figure's and a way out's
const FACT_ROW_HEIGHT = 24;
// The card's first row stands as high with the offer's name alone as with
// its figures (a 16 px name over a 24 px line, 4 between, 8 over and under):
// the row keeps its height while a pick's figures are read, and from one
// offer to the next, so the ways out under it never move
const FACT_STRIP_MIN_HEIGHT = 60;

// What a vault's details page says, read once an offer is picked and kept
// while the app runs, so picking it again shows its facts at once
const detailCache = new Map<string, IStakeEarnDetail>();
const detailRequests = new Map<string, Promise<void>>();

const getDetailParams = (offer: IEarnDesktopHoldOffer, symbol: string) => {
  if (offer.kind === 'lending') {
    return undefined;
  }
  const providerName = offer.item.provider.name;
  return {
    networkId: offer.item.network.networkId,
    symbol: getOfferSymbol(offer, symbol),
    provider: providerName,
    vault: earnUtils.shouldSendEarnProtocolVault({ providerName })
      ? offer.item.provider.vault
      : undefined,
  };
};

const getDetailKey = (
  params: NonNullable<ReturnType<typeof getDetailParams>>,
) =>
  [params.networkId, params.symbol, params.provider, params.vault ?? ''].join(
    '|',
  );

// One read a vault at a time, whoever asks: the card picked, or the one
// under the pointer
const readOfferDetail = (
  params: NonNullable<ReturnType<typeof getDetailParams>>,
  key: string,
) => {
  let request = detailRequests.get(key);
  if (!request) {
    request = backgroundApiProxy.serviceStaking
      .getProtocolDetailsV2(params)
      .then((result) => {
        detailCache.set(key, result);
      })
      .catch((error: unknown) => {
        // Read ahead of any press: the form reads the same page, and it is
        // the one to say what failed
        errorToastUtils.toastIfErrorDisable(error);
      })
      .finally(() => {
        detailRequests.delete(key);
      });
    detailRequests.set(key, request);
  }
  return request;
};

/**
 * Reads an offer's card ahead, for the one under the pointer: its figures
 * and its ways out, so a pick shows the card whole at once, with nothing
 * growing in a moment later
 */
export function warmEarnOfferFacts({
  offer,
  symbol,
  accountId,
  indexedAccountId,
  locale,
}: {
  offer: IEarnDesktopHoldOffer;
  symbol: string;
  accountId?: string;
  indexedAccountId?: string;
  locale: string;
}) {
  const params = offer.isFixedRate ? undefined : getDetailParams(offer, symbol);
  if (!params) return;
  const key = getDetailKey(params);
  if (!detailCache.has(key)) {
    void readOfferDetail(params, key);
  }
  warmEarnExitRows({ params, accountId, indexedAccountId, locale });
}

/** For tests: every offer's page is read again */
export function resetEarnOfferDetails() {
  detailCache.clear();
  detailRequests.clear();
}

// A vault's details, for the card the window's form is on. Pendle's facts
// are on its list row and a market's are in the form, so neither reads them.
// A card no longer picked keeps what it read while it folds
function useOfferDetail({
  offer,
  symbol,
  enabled,
}: {
  offer: IEarnDesktopHoldOffer;
  symbol: string;
  enabled: boolean;
}) {
  const params = offer.isFixedRate ? undefined : getDetailParams(offer, symbol);
  const key = params ? getDetailKey(params) : undefined;
  const [, setReadKey] = useState<string>();
  useEffect(() => {
    if (!enabled || !params || !key || detailCache.has(key)) {
      return undefined;
    }
    let isCurrent = true;
    void readOfferDetail(params, key).then(() => {
      if (isCurrent && detailCache.has(key)) {
        setReadKey(key);
      }
    });
    return () => {
      isCurrent = false;
    };
    // The key stands for the params
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);
  return key ? detailCache.get(key) : undefined;
}

// How the money comes back out, as the server words it for the vault (B10,
// VAULT-07): a figure of the strip under its own title, as on the vault
// page, ahead of any tip
const pickWithdrawFact = (
  detail?: IStakeEarnDetail,
): IEarnDetailFact | undefined =>
  detail?.facts?.find(
    (item) => item.key === 'withdraw' && Boolean(item.value?.text?.trim()),
  );

// A figure of the offer: its name over it, a cell in the card's strip
function FactCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <YStack gap="$1" minWidth={0} flexShrink={0}>
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {label}
      </SizableText>
      <XStack ai="center" gap="$1" minHeight={FACT_ROW_HEIGHT}>
        {children}
      </XStack>
    </YStack>
  );
}

// How the money comes back out (12-11): under its name, a line for each
// way, when it arrives and what it costs, in the server's own words and
// colors, as the withdraw window lists them. It is read where it is, and
// presses nothing
function ExitWays({ label, rows }: { label: string; rows: IEarnExitRow[] }) {
  return (
    <YStack testID="earn-offer-exit" px="$3.5" pt="$2" pb="$3" gap="$1">
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {label}
      </SizableText>
      {rows.map((row) => (
        <XStack
          key={row.key}
          testID={`earn-offer-exit-${row.key}`}
          minHeight={FACT_ROW_HEIGHT}
          ai="center"
          jc="space-between"
          gap="$4"
        >
          <EarnText
            text={{ text: row.lead.text.trim(), color: row.lead.color }}
            size="$bodyMdMedium"
            flexShrink={1}
            minWidth={0}
          />
          {row.trail ? (
            <EarnText
              text={{ text: row.trail.text.trim(), color: row.trail.color }}
              size="$bodyMd"
              color={row.trail.color ?? '$textSubdued'}
              textAlign="right"
              flexShrink={1}
              minWidth={0}
            />
          ) : null}
        </XStack>
      ))}
    </YStack>
  );
}

/**
 * Under the form, the offer's own card: what tells it apart before
 * depositing, so the details page is a choice and not a step. Its first row
 * is the way to the offer's page, with the amount and the Pay with token:
 * what is already in it, a vault's bonus and how long it has left, a fixed
 * rate's maturity. Under it, how the money comes back out, each way with
 * its time and its cost (12-11), read in place
 */
export function EarnOfferFacts({
  offer,
  symbol,
  isShown,
  depositedFiatValue,
  onDetails,
  logoURI,
  name,
  accountId,
  indexedAccountId,
  disabled = false,
  isPhoneStrip = false,
}: {
  offer: IEarnDesktopHoldOffer;
  symbol: string;
  // The account the window acts for: the ways out are asked for with its
  // address on the offer's network
  accountId?: string;
  indexedAccountId?: string;
  // Away from its card (under the form, beside the cards), the strip opens
  // with the offer's logo: whose facts they are, without a word. With no
  // fact to show, its name stands for them
  logoURI?: string;
  name?: string;
  // The card is the one picked: its facts are read and show
  isShown: boolean;
  // What the portfolio holds in this offer, in the display currency
  depositedFiatValue?: number;
  onDetails: (offer: IEarnDesktopHoldOffer) => void;
  // A deposit or a swap is running: the window stays until it ends
  disabled?: boolean;
  // Under the phone's form (P410): four cells do not fit, so the bonus and
  // its end share one, and the whole strip is the way to the vault page
  // with no mark of its own
  isPhoneStrip?: boolean;
}) {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const [settings] = useSettingsPersistAtom();
  const detail = useOfferDetail({ offer, symbol, enabled: isShown });
  const handleDetails = useCallback(() => onDetails(offer), [offer, onDetails]);
  const detailsLabel = intl.formatMessage({ id: ETranslations.global_details });

  const popup =
    detail?.apyDetail?.button?.type === 'popup'
      ? detail.apyDetail.button.data
      : undefined;
  const yieldData = isYieldSheetAvailable(popup) ? popup : undefined;
  const apyParts = buildHeadlineApyParts(
    yieldData?.items,
    yieldData?.yieldSummary?.totalApy?.description?.text,
  );
  const campaignEnd = yieldData?.yieldSummary?.campaignEnd?.endTime;
  const bonusDaysLeft = campaignEnd
    ? Math.ceil((Number(campaignEnd) - Date.now()) / DAY_MS)
    : 0;
  // The token a bonus is paid in, where every part of it is in one
  const bonusTokens = new Map<string, string | undefined>();
  (yieldData?.items ?? [])
    .filter((item) => item.kind === 'campaign' || item.kind === 'reward')
    .forEach((item) => {
      const info = (item.yieldToken ?? item.token)?.info;
      if (info?.symbol) {
        bonusTokens.set(info.symbol, info.logoURI);
      }
    });
  const [bonusToken] = bonusTokens.size === 1 ? [...bonusTokens] : [];
  // The server's own way out, where it words one for the strip, is a cell
  const withdrawFact = offer.isFixedRate ? undefined : pickWithdrawFact(detail);
  // Else the ways the withdraw window itself lists, each with its time and
  // its cost; a staking protocol with one way names its wait in its rules
  const exitParams =
    offer.isFixedRate || withdrawFact
      ? undefined
      : getDetailParams(offer, symbol);
  const exitRows = useEarnExitRows({
    params: exitParams,
    accountId,
    indexedAccountId,
    locale: intl.locale,
    enabled: isShown,
  });
  const unstakingPeriod =
    exitParams && exitRows && !exitRows.length
      ? readEarnUnstakingPeriod(
          detail,
          intl.formatMessage({ id: ETranslations.earn_unstaking_period }),
        )
      : undefined;
  const maturity =
    offer.kind === 'protocol' &&
    offer.isFixedRate &&
    offer.item.provider.maturity
      ? formatEarnMaturity(offer.item.provider.maturity)
      : undefined;

  const cells: ReactNode[] = [];
  // What is already in it leads: the one figure that is the user's own,
  // named as its kind of position is (a market's is supplied)
  if (depositedFiatValue && depositedFiatValue > 0) {
    cells.push(
      <FactCell
        key="deposited"
        label={intl.formatMessage({
          id:
            offer.kind === 'lending'
              ? ETranslations.wallet_defi_asset_type_supplied
              : ETranslations.earn_deposited,
        })}
      >
        <NumberSizeableTextWrapper
          hideValue
          size="$bodyMdMedium"
          formatter="value"
          formatterOptions={{ currency: settings.currencyInfo.symbol }}
        >
          {depositedFiatValue}
        </NumberSizeableTextWrapper>
      </FactCell>,
    );
  }
  if (withdrawFact) {
    cells.push(
      <FactCell
        key="withdraw"
        label={
          withdrawFact.title?.text?.trim() ||
          intl.formatMessage({ id: ETranslations.global_withdraw })
        }
      >
        {/* The strip keeps its own size; the server's color stays */}
        <EarnText
          text={{
            text: withdrawFact.value.text.trim(),
            color: withdrawFact.value.color,
          }}
          size="$bodyMdMedium"
          numberOfLines={1}
        />
      </FactCell>,
    );
  }
  const bonusEnds = Boolean(
    apyParts?.bonus && campaignEnd && bonusDaysLeft > 0,
  );
  // The bonus alone: the card's rate is the total, and the base is what is
  // left of it
  if (apyParts?.bonus) {
    cells.push(
      <FactCell
        key="bonus"
        label={
          isPhoneStrip && bonusEnds
            ? `${copy.bonus}, ${copy.days(bonusDaysLeft)}`
            : copy.bonus
        }
      >
        <SizableText size="$bodyMdMedium" color={apyParts.bonusColor}>
          {apyParts.bonus}
        </SizableText>
        {/* The token it is paid in, by its logo: the form's earnings name
            it once an amount is in */}
        {bonusToken ? (
          <Stack aria-label={bonusToken[0]}>
            <Token size="xxs" tokenImageUri={bonusToken[1]} />
          </Stack>
        ) : null}
      </FactCell>,
    );
  }
  // How long the bonus has left, which is what weighs in a choice; its date
  // on hover
  if (bonusEnds && campaignEnd && !isPhoneStrip) {
    cells.push(
      <FactCell key="ends" label={copy.endsIn}>
        <Tooltip
          placement="top"
          renderTrigger={
            <SizableText size="$bodyMdMedium">
              {copy.days(bonusDaysLeft)}
            </SizableText>
          }
          renderContent={intl.formatDate(new Date(Number(campaignEnd)), {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}
        />
      </FactCell>,
    );
  }
  if (maturity) {
    cells.push(
      <FactCell key="maturity" label={copy.maturity}>
        <SizableText size="$bodyMdMedium">{maturity}</SizableText>
      </FactCell>,
    );
  }
  // Getting the money back out, under the strip's row: each way a line, or
  // a staking protocol's wait; a fixed rate is held to maturity, and leaving
  // it early is at the market's price
  const withdrawLabel = intl.formatMessage({
    id: ETranslations.global_withdraw,
  });
  let exit: { label: string; rows: IEarnExitRow[] } | undefined;
  if (maturity) {
    exit = {
      label: withdrawLabel,
      rows: [{ key: 'early-sale', lead: { text: copy.fixedRateEarlySale } }],
    };
  } else if (exitRows?.length) {
    exit = { label: withdrawLabel, rows: exitRows };
  } else if (unstakingPeriod) {
    exit = { label: unstakingPeriod.label, rows: [unstakingPeriod.row] };
  }
  // There as the card mounts, they show at once (decided once: the height
  // transition lays its content out by it)
  const [hadExitAtFirst] = useState(Boolean(exit));
  // What it last showed stays while the zone folds, so the lines leave with
  // the card's edge and not ahead of it; shut, it is let go
  const heldExit = useRef(exit);
  if (exit) heldExit.current = exit;
  const isExitOpen = useRef(Boolean(exit));
  isExitOpen.current = Boolean(exit);
  const [, setFoldCount] = useState(0);
  const handleExitFolded = useCallback(() => {
    if (!isExitOpen.current && heldExit.current) {
      heldExit.current = undefined;
      setFoldCount((count) => count + 1);
    }
  }, []);
  const shownExit = exit ?? heldExit.current;
  let lead: ReactNode = cells;
  if (!cells.length) {
    lead = name ? (
      // The way to the offer's page, by its name (not "Details" again)
      <SizableText size="$bodyMdMedium" numberOfLines={1}>
        {name}
      </SizableText>
    ) : (
      <SizableText size="$bodyMdMedium">{detailsLabel}</SizableText>
    );
  }

  // The card's first row, and the way to the offer's page: its figures a
  // cell each, and a chevron at its end. It takes the press alone, so what
  // is under it is read without leaving
  const strip = (
    <XStack
      testID="earn-offer-details"
      role="link"
      aria-label={detailsLabel}
      aria-disabled={disabled ? true : undefined}
      ai="center"
      gap="$2"
      // In line with the rows over the card and the words in the amount box
      // (their 14 px inset)
      pl="$3.5"
      pr="$2"
      py="$2"
      minHeight={FACT_STRIP_MIN_HEIGHT}
      userSelect="none"
      cursor={disabled ? 'default' : 'pointer'}
      hoverStyle={disabled ? undefined : { bg: '$bgHover' }}
      pressStyle={disabled ? undefined : { bg: '$bgActive' }}
      // The card under it is already the one picked
      onPress={(event: { stopPropagation: () => void }) => {
        event.stopPropagation();
        if (!disabled) handleDetails();
      }}
      {...(disabled ? undefined : buildKeyboardPressProps(handleDetails, 2))}
    >
      {logoURI ? (
        <Image
          w="$6"
          h="$6"
          mr="$1"
          borderRadius="$1.5"
          flexShrink={0}
          source={{ uri: logoURI }}
        />
      ) : null}
      <XStack
        flex={1}
        minWidth={0}
        ai="center"
        columnGap="$5"
        rowGap="$2"
        flexWrap="wrap"
      >
        {lead}
      </XStack>
      <Icon
        name="ChevronRightSmallOutline"
        size="$5"
        color="$iconSubdued"
        flexShrink={0}
      />
    </XStack>
  );
  // One card: a layer of its own, a gray on the white picked card in the
  // light theme, darker than it in the dark one. The ways out grow in under
  // its row once they are read, and are there at once the next time
  return (
    <YStack
      testID="earn-offer-card"
      mt="$3"
      bg="$bgSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      overflow="hidden"
    >
      {strip}
      <HeightTransition
        hide={!exit}
        skipInitialAnimation={hadExitAtFirst}
        onHeightDidAnimate={handleExitFolded}
      >
        {shownExit ? (
          <ExitWays label={shownExit.label} rows={shownExit.rows} />
        ) : null}
      </HeightTransition>
    </YStack>
  );
}
