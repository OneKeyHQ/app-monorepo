import { useCallback } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  HeightTransition,
  Icon,
  Image,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IColorTokens } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { getBorrowMarketLabel } from '../../../Borrow/borrowMarketDisplayName';
import { ProtocolImage } from '../../../Staking/components/ProtocolDisplayShared';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';
import { LIST_FOLD_MS } from '../../utils/earnListMotion';

import {
  OfferMark,
  OfferMarks,
  buildOfferRowProps,
  getOfferMarkItems,
  getOfferTarget,
  hasOfferMarks,
} from './EarnRouterOffer';
import { EarnOfferMarksTarget } from './phone/EarnOfferMarksTarget';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IntlShape } from 'react-intl';

// The Loans router draws its route marks with the same mark
export { OfferMark };

// The account note sits on the active surface in both Earn windows.
export const ACCOUNT_WARNING_LIGHT = '#5E4200D6';

const EARN_OFFER_OPTION_HEIGHT = 74;
// The card's padding over and under its row
const CARD_PY = 14;

// Comparing a kind of token, the token leads: its logo, the protocol's on
// it where a network's would be
export function TokenOnProtocolImage({
  tokenLogoURI,
  protocolLogoURI,
  ringColor = '$bgApp',
}: {
  tokenLogoURI?: string;
  protocolLogoURI?: string;
  ringColor?: IColorTokens;
}) {
  return (
    <Stack
      position="relative"
      w="$9"
      h="$9"
      ai="center"
      jc="center"
      flexShrink={0}
    >
      <Token size="md" tokenImageUri={tokenLogoURI} />
      {protocolLogoURI ? (
        // The 1 px ring cuts the protocol's logo out of the token's, as a
        // network badge's does
        <Stack
          position="absolute"
          bottom={-2}
          right={-2}
          p={1}
          bg={ringColor}
          borderRadius="$1.5"
        >
          <Image
            w="$4"
            h="$4"
            borderRadius="$1"
            source={{ uri: protocolLogoURI }}
          />
        </Stack>
      ) : null}
    </Stack>
  );
}

export type IEarnOfferChoiceProps = {
  offer: IEarnDesktopHoldOffer;
  networkLogoURI?: string;
  isSelected?: boolean;
  accountWarning?: string;
  // A choice; without it the card only names the offer
  onSelect?: (offer: IEarnDesktopHoldOffer) => void;
  // The pointer over it, to read its form ahead
  onHoverIn?: (offer: IEarnDesktopHoldOffer) => void;
  // A deposit or a swap is running: the choice holds still until it ends
  disabled?: boolean;
  // Comparing a kind of token: the token the card holds, named first, the
  // protocol and its vault under it
  token?: { symbol: string; logoURI?: string };
  // What comes before its deposit: a swap (another token on its network)
  // or a bridge (Pay with's token is on another network)
  payRoute?: 'swap' | 'bridge';
  // The cards span networks (All Networks): the card's own, by its name
  networkName?: string;
  // Under the row while the card is picked: what tells the offer apart. It
  // unfolds as the card is picked and folds as another is
  facts?: ReactNode;
  testID?: string;
};

const PAY_ROUTE_MARKS = {
  bridge: { icon: 'BridgeOutline', tone: 'warning' },
  swap: { icon: 'SwitchHorOutline', tone: 'info' },
} as const;

const getPayRouteLabel = (payRoute: 'swap' | 'bridge', intl: IntlShape) =>
  intl.formatMessage({
    id:
      payRoute === 'bridge'
        ? ETranslations.swap_page_bridge
        : ETranslations.global_swap,
  });

// What an offer's choice is called, and the line under it
export function getOfferChoiceText({
  offer,
  token,
  name,
  subtitle,
  accountWarning,
}: Pick<IEarnOfferChoiceProps, 'offer' | 'token' | 'accountWarning'> & {
  name: string;
  subtitle?: string;
}) {
  if (token) return { title: token.symbol, caption: getOfferTarget(offer) };
  if (accountWarning && offer.kind === 'lending' && !subtitle) {
    return { title: getBorrowMarketLabel({ name }), caption: subtitle };
  }
  return { title: name, caption: subtitle };
}

/**
 * What sets an offer apart, as marks after its name: its network where its
 * logo doesn't carry it, a fixed rate, a bonus, a wait to withdraw, and what
 * comes before the deposit. Nothing where it has none
 */
export function OfferChoiceMarks({
  offer,
  networkName,
  networkLogoURI,
  payRoute,
  withWait,
  testID,
}: Pick<
  IEarnOfferChoiceProps,
  'offer' | 'networkName' | 'networkLogoURI' | 'payRoute' | 'testID'
> & { withWait?: boolean }) {
  const intl = useIntl();
  if (!networkName && !payRoute && !hasOfferMarks(offer, withWait)) return null;
  return (
    <XStack
      testID={testID ? `${testID}-tags` : undefined}
      ai="center"
      gap="$1"
      flexShrink={0}
    >
      {networkName && networkLogoURI ? (
        <OfferMark label={networkName} imageUri={networkLogoURI} />
      ) : null}
      {networkName && !networkLogoURI ? (
        <Badge badgeType="default" badgeSize="sm" flexShrink={0}>
          <Badge.Text>{networkName}</Badge.Text>
        </Badge>
      ) : null}
      <OfferMarks offer={offer} withWait={withWait} />
      {payRoute ? (
        <OfferMark
          testID={`earn-offer-pay-route-${payRoute}`}
          label={getPayRouteLabel(payRoute, intl)}
          {...PAY_ROUTE_MARKS[payRoute]}
        />
      ) : null}
    </XStack>
  );
}

// An offer as a choice, as the Swap page lists its routes: every option a
// card in view, the one picked a lighter card with the app's active border
// and a check. Green stays with what is earned and with health, so a pick
// is told by the card, not by a color (11-11). Name and rate as the deposit
// modal's rows write them, TVL under the rate. The desktop design lists its
// offers as rows instead (EarnOfferPickRow)
export function EarnOfferOptionCard({
  offer,
  networkLogoURI,
  isSelected = false,
  accountWarning,
  onSelect,
  onHoverIn,
  disabled = false,
  token,
  payRoute: fundingRoute,
  networkName,
  facts,
  onOpen,
  marksTapTarget = false,
  testID,
}: IEarnOfferChoiceProps & {
  // The phone design's form: the card of the offer it is on opens the
  // Offers page (P412) instead of being a choice
  onOpen?: (offer: IEarnDesktopHoldOffer) => void;
  // The phone design: the marks after the name are one tap target that
  // lists their words (P417), the wait's hourglass among them (P494)
  marksTapTarget?: boolean;
}) {
  const isLight = useThemeVariant() === 'light';
  const handlePress = useCallback(() => onSelect?.(offer), [offer, onSelect]);
  const handleOpen = useCallback(() => onOpen?.(offer), [offer, onOpen]);
  const handleHoverIn = useCallback(
    () => onHoverIn?.(offer),
    [offer, onHoverIn],
  );
  const isChoice = Boolean(onSelect);
  const isOpener = !isChoice && Boolean(onOpen);
  const isPressable = (isChoice || isOpener) && !disabled;
  const handleCardPress = isChoice ? handlePress : handleOpen;
  const intl = useIntl();
  const { logoURI, name, subtitle, aprElement, tvlText } = buildOfferRowProps(
    offer,
    { intl, isOnPicked: isSelected },
  );
  const { title, caption } = getOfferChoiceText({
    offer,
    token,
    name,
    subtitle,
    accountWarning,
  });
  const payRoute = accountWarning ? undefined : fundingRoute;
  const withWait = marksTapTarget || undefined;
  const hasTags = Boolean(
    networkName || payRoute || hasOfferMarks(offer, withWait),
  );
  const tags = (
    <OfferChoiceMarks
      offer={offer}
      networkName={networkName}
      networkLogoURI={networkLogoURI}
      payRoute={payRoute}
      withWait={withWait}
      testID={testID}
    />
  );
  let tagsView = tags;
  if (hasTags && marksTapTarget) {
    tagsView = (
      <EarnOfferMarksTarget
        testID={testID ? `${testID}-marks` : undefined}
        title={title}
        items={[
          ...(networkName
            ? [{ key: 'network', label: networkName, imageUri: networkLogoURI }]
            : []),
          ...getOfferMarkItems(offer, intl, true),
          ...(payRoute
            ? [
                {
                  key: `pay-route-${payRoute}`,
                  label: getPayRouteLabel(payRoute, intl),
                  ...PAY_ROUTE_MARKS[payRoute],
                },
              ]
            : []),
        ]}
      >
        {tags}
      </EarnOfferMarksTarget>
    );
  }
  let selectedBg: '$bg' | '$bgActive' | '$bgSubdued' = '$bgSubdued';
  if (isSelected) selectedBg = isLight && !accountWarning ? '$bg' : '$bgActive';
  let role: 'radio' | 'button' | undefined;
  if (isChoice) role = 'radio';
  else if (isOpener) role = 'button';
  return (
    <YStack
      testID={testID}
      role={role}
      aria-checked={isChoice ? isSelected : undefined}
      aria-disabled={(isChoice || isOpener) && disabled ? true : undefined}
      px="$4"
      // The border's own width comes off the padding: every card one height
      py={CARD_PY - 1}
      // Usable offers stay white in the light theme (QA 12-10).
      bg={selectedBg}
      borderWidth={1}
      borderColor={isSelected ? '$borderActive' : '$transparent'}
      borderRadius="$3"
      borderCurve="continuous"
      userSelect={isChoice || isOpener ? 'none' : undefined}
      cursor={
        !platformEnv.isNativeAndroid && isPressable ? 'pointer' : undefined
      }
      hoverStyle={isPressable && !isSelected ? { bg: '$bgHover' } : undefined}
      pressStyle={isPressable ? { bg: '$bgActive' } : undefined}
      onPress={isPressable ? handleCardPress : undefined}
      onHoverIn={onHoverIn ? handleHoverIn : undefined}
      {...(isPressable
        ? buildKeyboardPressProps(handleCardPress, 2)
        : undefined)}
    >
      <XStack
        ai="center"
        gap="$3"
        minHeight={EARN_OFFER_OPTION_HEIGHT - CARD_PY * 2}
      >
        {token ? (
          <TokenOnProtocolImage
            tokenLogoURI={token.logoURI}
            protocolLogoURI={logoURI}
          />
        ) : (
          // Where the network is a mark after the name, the logo keeps
          // to the protocol: the network once
          <ProtocolImage
            logoURI={logoURI}
            networkLogoURI={networkName ? undefined : networkLogoURI}
          />
        )}
        {/* The canvas's 2 px between a line and the one under it (24 + 2 +
            20 fills the 46 px row), as the protocol rows set theirs */}
        <YStack flex={1} minWidth={0} gap="$0.5">
          {/* The name that tells the offers apart, its tags as marks after
              it, and under them what the offer holds. As words the tags
              crowded the card (11-10): a mark each keeps them on the
              name's line, and a name too long for that sends them to the
              next */}
          <XStack
            ai="center"
            columnGap="$2"
            rowGap="$0.5"
            minWidth={0}
            flexWrap="wrap"
          >
            <SizableText
              size="$bodyLgMedium"
              numberOfLines={1}
              flexShrink={1}
              minWidth={0}
            >
              {title}
            </SizableText>
            {tagsView}
          </XStack>
          {offer.catalogOffer?.disable && offer.catalogOffer.disableReason ? (
            <SizableText size="$bodySm" color="$textSubdued">
              {offer.catalogOffer.disableReason}
            </SizableText>
          ) : null}
          {caption ? (
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              numberOfLines={token ? 1 : 2}
            >
              {caption}
            </SizableText>
          ) : null}
        </YStack>
        {/* The same 2 px between its lines as the name's side */}
        <YStack ai="flex-end" gap="$0.5" flexShrink={0}>
          {accountWarning ? (
            <Stack opacity={0.5}>{aprElement}</Stack>
          ) : (
            aprElement
          )}
          {tvlText ? (
            <SizableText
              size="$bodySm"
              color={accountWarning ? '$textDisabled' : '$textSubdued'}
            >
              {`TVL ${tvlText}`}
            </SizableText>
          ) : null}
        </YStack>
        {isChoice ? (
          <Icon
            name={isSelected ? 'CheckRadioSolid' : 'CirclePlaceholderOnOutline'}
            color={isSelected ? '$icon' : '$iconSubdued'}
            size="$6"
            flexShrink={0}
          />
        ) : null}
        {isOpener ? (
          <Icon
            name="ChevronGrabberVerOutline"
            color="$iconSubdued"
            size="$5"
            flexShrink={0}
          />
        ) : null}
      </XStack>
      {accountWarning ? (
        <SizableText
          size="$bodySm"
          color={isLight ? ACCOUNT_WARNING_LIGHT : '$textCaution'}
          pl="$12"
          pt="$2"
        >
          {accountWarning}
        </SizableText>
      ) : null}
      {facts ? (
        <HeightTransition
          hide={!isSelected}
          duration={LIST_FOLD_MS}
          skipInitialAnimation
        >
          {/* Under the name, and its values end where the rate does */}
          {/* The width of the card's row, from the logo's edge: the facts
              are a panel of their own under it */}
          <YStack>{facts}</YStack>
        </HeightTransition>
      ) : null}
    </YStack>
  );
}
