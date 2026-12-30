import { useCallback, useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  Image,
  SizableText,
  Skeleton,
  Stack,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_TRANSFORM } from '@onekeyhq/components/src/utils/animationConstants';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type {
  IEarnDetailFact,
  IStakeEarnDetail,
} from '@onekeyhq/shared/types/staking';

import { EarnText } from '../../../Staking/components/ProtocolDetails/EarnText';
import { getCatalogMaturity } from '../../components/desktopHome/desktopCatalog';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';
import {
  PROTOCOL_TIP_WEB_LINK_PROPS,
  ProtocolTipsFold,
  getProtocolTips,
  pickLeadProtocolTip,
  useProtocolTipsExpansion,
} from '../../components/ProtocolTipsFold';
import { formatEarnMaturity } from '../../utils/earnMaturity';
import {
  buildHeadlineApyParts,
  isYieldSheetAvailable,
} from '../EarnProtocolDetails/mobile/yieldSegments.utils';

import { useEarnOfferPreview } from './EarnOfferPreview';
import { getOfferSymbol, getOfferWaitLabel } from './EarnRouterOffer';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IProtocolTipItem } from '../../components/ProtocolTipsFold';
import type { LayoutChangeEvent } from 'react-native';

const DAY_MS = 24 * 60 * 60 * 1000;
// A figure's line in the card's first row
const FACT_ROW_HEIGHT = 24;
// The card's first row stands as high with the offer's name alone as with
// its figures (a 16 px name over a 24 px line, 4 between, 8 over and under):
// the row keeps its height while a pick's figures are read, and from one
// offer to the next, so the tip under it never moves
const FACT_STRIP_MIN_HEIGHT = 60;

// What a vault's details page says, read once an offer is picked and kept
// while the app runs, so picking it again shows its facts at once
const detailCache = new Map<string, IStakeEarnDetail>();
const detailRequests = new Map<string, Promise<void>>();

const getDetailParams = (offer: IEarnDesktopHoldOffer, symbol: string) => {
  if (offer.kind === 'lending' || offer.catalogOffer) {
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
 * and its tips, so a pick shows the card whole at once, with nothing growing
 * in a moment later
 */
export function warmEarnOfferFacts({
  offer,
  symbol,
}: {
  offer: IEarnDesktopHoldOffer;
  symbol: string;
}) {
  const params = getDetailParams(offer, symbol);
  if (!params) return;
  const key = getDetailKey(params);
  if (!detailCache.has(key)) {
    void readOfferDetail(params, key);
  }
}

/** For tests: every offer's page is read again */
export function resetEarnOfferDetails() {
  detailCache.clear();
  detailRequests.clear();
}

// An offer's details page, for the card the window's form is on: a vault's
// figures, and any offer's tips. A market has no such page, and its facts are
// in the form. A card no longer picked keeps what it read while it folds
function useOfferDetail({
  offer,
  symbol,
  enabled,
}: {
  offer: IEarnDesktopHoldOffer;
  symbol: string;
  enabled: boolean;
}) {
  const params = getDetailParams(offer, symbol);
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

// The offer's lead tip, as its details page shows it shut (12-11): its title
// on a line and its text on two, cut there. Where the text runs longer, a
// press opens it whole in place and a press on its title shuts it again: no
// window over the form, and no leaving it. The offer's other tips are on its
// page, the card's first row away
function OfferTips({
  tips,
  isWhole,
  isExpanded,
  onToggle,
}: {
  tips: IProtocolTipItem[];
  // Whole while opened, and still as the zone shuts over it
  isWhole: boolean;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const contentId = useId();
  const isWeb = !platformEnv.isNative;
  const lead = pickLeadProtocolTip(tips);
  const textKey = lead?.description.text ?? '';
  // How high the text stands cut and whole, as laid out: there is something
  // to open only where they differ
  const [heights, setHeights] = useState<{
    key: string;
    cut?: number;
    whole?: number;
  }>({ key: textKey });
  const measure = useCallback(
    (part: 'cut' | 'whole') => (event: LayoutChangeEvent) => {
      const { height } = event.nativeEvent.layout;
      setHeights((current) => {
        const own = current.key === textKey ? current : { key: textKey };
        return own === current && current[part] === height
          ? current
          : { ...own, [part]: height };
      });
    },
    [textKey],
  );
  if (!lead) return null;
  const sizes = heights.key === textKey ? heights : undefined;
  const hasMore =
    sizes?.cut === undefined ||
    sizes.whole === undefined ||
    sizes.whole - sizes.cut > 1;
  const linkProps = isWeb ? PROTOCOL_TIP_WEB_LINK_PROPS : undefined;
  // Shut with more to read, all of it is one thing to press
  const isOneTarget = hasMore && !isExpanded;
  // The card under it is already the one picked
  const press = {
    cursor: 'pointer',
    hoverStyle: { bg: '$bgHover' },
    pressStyle: { bg: '$bgActive' },
    onPress: (event: { stopPropagation: () => void }) => {
      event.stopPropagation();
      onToggle();
    },
  } as const;
  return (
    // Shut, all of it takes the press; opened, its title's row alone, so the
    // text under it is read, selected, and its links followed. What takes
    // the press changes as it opens, so each part stays a view of its own on
    // Android (collapsable, set after the spreads so none takes it back): a
    // view that comes and goes with such a change can crash the screen there
    // (REACT-NATIVE-3RP)
    <YStack
      testID="earn-offer-tips"
      pb="$3"
      {...(isOneTarget ? press : undefined)}
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
    >
      <XStack
        testID="earn-offer-tips-toggle"
        ai="center"
        gap="$2"
        // The title on the card's 14 px inset, the mark under the first
        // row's own
        pl="$3.5"
        pr="$2"
        pt="$2"
        pb="$1"
        userSelect="none"
        {...(hasMore
          ? {
              role: 'button' as const,
              'aria-expanded': isWeb ? isExpanded : undefined,
              'aria-controls': isWeb ? contentId : undefined,
              ...(isExpanded ? press : undefined),
              ...buildKeyboardPressProps(onToggle, 2),
            }
          : undefined)}
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
      >
        <EarnText
          text={lead.title}
          size="$bodyMdMedium"
          numberOfLines={1}
          flex={1}
          minWidth={0}
        />
        {/* The mark's room stays with nothing to open, so the title's line
            is as high either way */}
        <Stack
          w="$5"
          h="$5"
          flexShrink={0}
          transition="quick"
          animateOnly={ANIMATE_ONLY_TRANSFORM}
          rotate={isExpanded ? '180deg' : '0deg'}
        >
          {hasMore ? (
            <Icon
              name="ChevronDownSmallOutline"
              size="$5"
              color="$iconSubdued"
            />
          ) : null}
        </Stack>
      </XStack>
      <YStack
        id={isWeb ? contentId : undefined}
        px="$3.5"
        pointerEvents={isOneTarget ? 'none' : undefined}
        userSelect={isOneTarget ? 'none' : undefined}
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
      >
        <YStack
          testID={isWhole ? 'earn-expanded-tip-body' : undefined}
          onLayout={isWhole ? undefined : measure('cut')}
        >
          <EarnText
            text={lead.description}
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={isWhole ? undefined : 2}
            urlTextProps={linkProps}
          />
        </YStack>
        {/* The same text whole and out of sight, over the same width: how
            high it would stand opened */}
        <YStack
          position="absolute"
          top={0}
          left="$3.5"
          right="$3.5"
          opacity={0}
          pointerEvents="none"
          aria-hidden
          onLayout={measure('whole')}
        >
          <EarnText
            text={lead.description}
            size="$bodyMd"
            color="$textSubdued"
          />
        </YStack>
      </YStack>
    </YStack>
  );
}

/**
 * Under the form, the offer's own card: what tells it apart before
 * depositing, so the details page is a choice and not a step. Its first row
 * is the way to the offer's page, with the amount and the Pay with token:
 * what is already in it, a vault's bonus and how long it has left, a fixed
 * rate's maturity. Under it, the offer's lead tip as its page words it, cut
 * to two lines, and opened whole in place (12-11)
 */
export function EarnOfferFacts({
  offer,
  symbol,
  isShown,
  depositedFiatValue,
  showsPendingDeposit = false,
  onDetails,
  logoURI,
  name,
  disabled = false,
  isPhoneStrip = false,
  hideWithdrawalFact = false,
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
  depositedFiatValue?: number | 'pending';
  showsPendingDeposit?: boolean;
  onDetails: (offer: IEarnDesktopHoldOffer) => void;
  // A deposit or a swap is running: the window stays until it ends
  disabled?: boolean;
  // Under the phone's form (P410): four cells do not fit, so the bonus and
  // its end share one, and the whole strip is the way to the vault page
  // with no mark of its own
  isPhoneStrip?: boolean;
  // Keep the guide focused on the deposit while preserving the vault's tips.
  hideWithdrawalFact?: boolean;
}) {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const [settings] = useSettingsPersistAtom();
  const preview = useEarnOfferPreview();
  const page = useOfferDetail({ offer, symbol, enabled: isShown });
  const catalog = offer.catalogOffer;
  const activePreview = catalog && isShown ? preview : undefined;
  // A fixed rate's figures are on its list row: its page is read for its
  // tips alone
  const detail = offer.isFixedRate ? undefined : (activePreview ?? page);
  const tips = getProtocolTips(
    activePreview?.protocolTips ?? page?.protocolTips,
  );
  const { isExpanded: isTipsExpanded, toggle: toggleTips } =
    useProtocolTipsExpansion(tips);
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
  const withdrawFact = pickWithdrawFact(offer.isFixedRate ? undefined : page);
  const withdrawal = catalog?.withdrawal
    .map((path) => {
      if (path.waitSeconds && path.kind !== 'instant') {
        return getOfferWaitLabel(path, intl);
      }
      if (path.kind === 'instant')
        return intl.formatMessage({ id: ETranslations.content__fast });
      if (path.kind === 'queue')
        return intl.formatMessage({
          id: ETranslations.export_history_queued__title,
        });
      return intl.formatMessage({ id: ETranslations.defi_unstake });
    })
    .join(' / ');
  let maturity = getCatalogMaturity(catalog);
  if (
    !catalog &&
    offer.kind === 'protocol' &&
    offer.isFixedRate &&
    offer.item.provider.maturity
  ) {
    maturity = formatEarnMaturity(offer.item.provider.maturity);
  }

  const cells: ReactNode[] = [];
  // What is already in it leads: the one figure that is the user's own,
  // named as its kind of position is (a market's is supplied)
  if (showsPendingDeposit && depositedFiatValue === 'pending') {
    cells.push(
      <YStack key="deposited" aria-hidden gap="$1" flexShrink={0}>
        <Skeleton w={48} h={16} />
        <Skeleton w={72} h={FACT_ROW_HEIGHT} />
      </YStack>,
    );
  } else if (typeof depositedFiatValue === 'number' && depositedFiatValue > 0) {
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
  if (!hideWithdrawalFact && (withdrawal || withdrawFact)) {
    cells.push(
      <FactCell
        key="withdraw"
        label={
          withdrawFact?.title?.text?.trim() ||
          intl.formatMessage({ id: ETranslations.global_withdraw })
        }
      >
        {/* The strip keeps its own size; the server's color stays */}
        <EarnText
          text={{
            text: withdrawal || withdrawFact?.value.text.trim() || '',
            color: withdrawFact?.value.color,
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
    const date = <SizableText size="$bodyMdMedium">{maturity}</SizableText>;
    cells.push(
      <FactCell key="maturity" label={copy.maturity}>
        {catalog ? (
          <Tooltip
            placement="top"
            renderTrigger={date}
            renderContent={intl.formatMessage({
              id: ETranslations.earn_fixed_rate_early_sale__desc,
            })}
          />
        ) : (
          date
        )}
      </FactCell>,
    );
  }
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
  // cell each, and a chevron at its end. It takes that press alone: the tip
  // under it opens where it is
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
  // light theme, darker than it in the dark one. The tip grows in under its
  // row once it is read, and is there at once the next time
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
      <ProtocolTipsFold tips={tips} isExpanded={isTipsExpanded}>
        {(shown) => (
          <OfferTips
            tips={shown.tips}
            isWhole={shown.isWhole}
            isExpanded={isTipsExpanded}
            onToggle={toggleTips}
          />
        )}
      </ProtocolTipsFold>
    </YStack>
  );
}
