import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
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
import { ETranslations } from '@onekeyhq/shared/src/locale';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type {
  IEarnDetailFact,
  IStakeEarnDetail,
} from '@onekeyhq/shared/types/staking';

import { DOTTED_UNDERLINE_PROPS } from '../../../Staking/components/ProtocolDetails/DottedUnderline';
import { EarnText } from '../../../Staking/components/ProtocolDetails/EarnText';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';
import { formatEarnMaturity } from '../../utils/earnMaturity';
import {
  buildHeadlineApyParts,
  isYieldSheetAvailable,
} from '../EarnProtocolDetails/mobile/yieldSegments.utils';

import { getEarnOfferTipText } from './earnRouter.utils';
import { getOfferSymbol } from './EarnRouterOffer';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

type IProtocolTip = NonNullable<
  IStakeEarnDetail['protocolTips']
>['tips'][number];

const DAY_MS = 24 * 60 * 60 * 1000;
// Every line in the facts' panel, a figure's and the tip's
const FACT_ROW_HEIGHT = 24;

// What a vault's details page says, read once an offer is picked and kept
// while the app runs, so picking it again shows its facts at once
const detailCache = new Map<string, IStakeEarnDetail>();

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
    backgroundApiProxy.serviceStaking
      .getProtocolDetailsV2(params)
      .then((result) => {
        detailCache.set(key, result);
        if (isCurrent) {
          setReadKey(key);
        }
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
    // The key stands for the params
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);
  return key ? detailCache.get(key) : undefined;
}

// The tip a card shows: the one on how the money comes back out, so every
// card answers the same question, else the one the details page shows
// first. Tips carry no type, so it goes by the English title the dashboard
// gives it, "About redemption" (demo 10-30); in another language the
// details page's pick stands
const pickCardTip = (detail?: IStakeEarnDetail): IProtocolTip | undefined => {
  const tips = (detail?.protocolTips?.tips ?? []).filter((tip) =>
    getEarnOfferTipText(tip.description?.text),
  );
  return (
    tips.find((tip) => /redemption/i.test(tip.title?.text ?? '')) ??
    tips.find((tip) => tip.showDefault) ??
    tips[0]
  );
};

// How the money comes back out, as the server words it for the vault (B10,
// VAULT-07): a figure of the strip under its own title, as on the vault
// page, ahead of any tip
const pickWithdrawFact = (
  detail?: IStakeEarnDetail,
): IEarnDetailFact | undefined =>
  detail?.facts?.find(
    (item) => item.key === 'withdraw' && Boolean(item.value?.text?.trim()),
  );

// A tip's point, for one line: its first sentence up to the dash, colon or
// semicolon after which these tips go into the detail
const getTipClause = (tip: IProtocolTip) => {
  const text = getEarnOfferTipText(tip.description?.text);
  // A full-width stop ends a sentence with no space after it (zh, ja)
  const end = text.search(/[.!?](\s|$)|[。！？]/);
  const sentence = end >= 0 ? text.slice(0, end + 1) : text;
  const cut = sentence.search(/\s[—–]\s|[:;]\s|[：；]/);
  return cut > 0 ? sentence.slice(0, cut) : sentence;
};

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

function NoteTip({ text, tip }: { text: string; tip?: IProtocolTip }) {
  return tip ? (
    <YStack gap="$1">
      <EarnText text={tip.title} size="$bodySmMedium" />
      <EarnText text={tip.description} size="$bodySm" color="$textSubdued" />
    </YStack>
  ) : (
    text
  );
}

// Under the strip, the point in a line of its own: read in place, its whole
// tip behind a dotted rule on hover, and no press of its own (12-10)
function NoteUnderStrip({ text, tip }: { text: string; tip?: IProtocolTip }) {
  // One line as wide as the strip over it, cut with an ellipsis
  const line = (
    <SizableText
      testID="earn-offer-note"
      size="$bodyMd"
      color="$textSubdued"
      numberOfLines={1}
      flexShrink={1}
      minWidth={0}
      {...(tip ? DOTTED_UNDERLINE_PROPS : undefined)}
    >
      {text}
    </SizableText>
  );
  return (
    <XStack px="$3" minWidth={0}>
      {tip ? (
        <Tooltip
          placement="top"
          triggerAsChild
          contentProps={{ maxWidth: 320 }}
          renderTrigger={line}
          renderContent={<NoteTip text={text} tip={tip} />}
        />
      ) : (
        line
      )}
    </XStack>
  );
}

// With no figure in the phone's strip, the point itself in one line
function NoteLine({ text, tip }: { text: string; tip?: IProtocolTip }) {
  const line = (
    <XStack
      testID="earn-offer-note"
      ai="center"
      gap="$2"
      flex={1}
      minWidth={0}
      minHeight={FACT_ROW_HEIGHT}
    >
      <Icon
        name="InfoCircleOutline"
        size="$4"
        color="$iconSubdued"
        flexShrink={0}
      />
      <SizableText
        size="$bodyMd"
        color="$textSubdued"
        numberOfLines={1}
        flex={1}
        minWidth={0}
      >
        {text}
      </SizableText>
    </XStack>
  );
  if (!tip) {
    return line;
  }
  return (
    <Tooltip
      placement="top"
      triggerAsChild
      renderTrigger={line}
      contentProps={{ maxWidth: 320 }}
      renderContent={<NoteTip text={text} tip={tip} />}
    />
  );
}

/**
 * Under the card the form is on, what tells it apart before depositing,
 * so the details page is a choice and not a step. One strip: what is
 * already in it, a vault's bonus and how long it has left, a fixed rate's
 * maturity; then a mark for getting the money back out (the tip, or that
 * leaving a fixed rate early is at the market's price). A press on the
 * strip goes to the offer's page with the amount and the Pay with token
 */
export function EarnOfferFacts({
  offer,
  symbol,
  isShown,
  depositedFiatValue,
  onDetails,
  logoURI,
  name,
  disabled = false,
  isPhoneStrip = false,
}: {
  offer: IEarnDesktopHoldOffer;
  symbol: string;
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
  // The server's own way out leads; a tip stands in where it names none
  const withdrawFact = offer.isFixedRate ? undefined : pickWithdrawFact(detail);
  // A tip about the bonus says what its rows already do (Spark's: the
  // campaign's dates and pool); another tip says something they don't
  let tip = offer.isFixedRate || withdrawFact ? undefined : pickCardTip(detail);
  const tipClause = tip ? getTipClause(tip) : undefined;
  if (apyParts?.bonus && tipClause && /campaign|bonus/i.test(tipClause)) {
    tip = undefined;
  }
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
  // Getting the money back out: the tip, or that leaving a fixed rate early
  // is at the market's price. The tip goes by its own title ("About
  // redemption"), whole, with its words behind it: its first sentence cut
  // to one line hid the point it was cut for (12-10)
  let noteText: string | undefined;
  let noteTip: IProtocolTip | undefined;
  if (maturity) {
    noteText = copy.fixedRateEarlySale;
  } else if (tip && tipClause) {
    noteText = tip.title?.text?.trim() || tipClause;
    noteTip = tip;
  }
  let lead: ReactNode = cells;
  if (!cells.length) {
    const fallback = name ? (
      // The way to the offer's page, by its name (not "Details" again)
      <SizableText size="$bodyMdMedium" numberOfLines={1}>
        {name}
      </SizableText>
    ) : (
      <SizableText size="$bodyMdMedium">{detailsLabel}</SizableText>
    );
    // The phone's strip keeps the point in its one line
    lead =
      isPhoneStrip && noteText ? (
        <NoteLine text={noteText} tip={noteTip} />
      ) : (
        fallback
      );
  }
  // Beside the strip, not in it: the strip goes to the offer's page, the
  // point under it is read where it is (12-10)
  const noteUnder =
    !isPhoneStrip && noteText ? (
      <NoteUnderStrip text={noteText} tip={noteTip} />
    ) : null;

  // One strip under the card's row, and the way to the offer's page: its
  // figures a cell each, and a chevron at its end. A layer of its own in
  // the card: a gray on the white picked card in the light theme, darker
  // than it in the dark one
  const strip = (
    <XStack
      testID="earn-offer-details"
      role="link"
      aria-label={detailsLabel}
      aria-disabled={disabled ? true : undefined}
      mt={noteUnder ? undefined : '$3'}
      ai="center"
      gap="$2"
      bg="$bgSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      pl="$3"
      pr="$2"
      py="$2"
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
  return noteUnder ? (
    <YStack mt="$3" gap="$2">
      {strip}
      {noteUnder}
    </YStack>
  ) : (
    strip
  );
}
