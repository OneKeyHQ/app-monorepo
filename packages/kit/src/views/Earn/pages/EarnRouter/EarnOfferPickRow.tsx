import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import {
  HeightTransition,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  EarnPickCheck,
  EarnProtocolLogo,
  useEarnPickRow,
} from '../../components/desktopHome/EarnDesktopPickRow';
import {
  EarnDesktopSurfaceProvider,
  buildKeyboardPressProps,
} from '../../components/desktopHome/earnDesktopPressable';
import { SCROLL_CLEAR_OF_FADE } from '../../components/desktopHome/useScrollEdgeFade';
import { LIST_FOLD_MS } from '../../utils/earnListMotion';

import {
  ACCOUNT_WARNING_LIGHT,
  OfferChoiceMarks,
  TokenOnProtocolImage,
  getOfferChoiceText,
} from './EarnOfferOptionCard';
import { buildOfferRowProps } from './EarnRouterOffer';
import { getOfferNetwork } from './useEarnNetworkAssets';

import type { IEarnOfferChoiceProps } from './EarnOfferOptionCard';

// Two lines, 24 and 20, with 8 px over and under
export const EARN_OFFER_ROW_HEIGHT = 60;
const ROW_PY = 8;

/**
 * An offer as a choice in the deposit window on the desktop: a flat row, as
 * the token list opened from that window has its rows (OK-68932). Its network
 * is the badge on its logo, named where it is pointed at; the marks after its
 * name say what else sets it apart (OK-70466)
 */
export function EarnOfferPickRow({
  offer,
  isSelected = false,
  accountWarning,
  onSelect,
  onHoverIn,
  disabled = false,
  token,
  payRoute,
  networkName,
  networkLogoURI,
  facts,
  testID,
}: IEarnOfferChoiceProps) {
  const intl = useIntl();
  const isLight = useThemeVariant() === 'light';
  const { surface, bg, handlers } = useEarnPickRow({
    isPicked: isSelected,
    isPressable: !disabled,
  });
  const select = useCallback(() => onSelect?.(offer), [offer, onSelect]);
  const { logoURI, name, subtitle, aprElement, tvlText } = buildOfferRowProps(
    offer,
    { intl, isOnPicked: isSelected, isListRow: true },
  );
  const { title, caption } = getOfferChoiceText({
    offer,
    token,
    name,
    subtitle,
    accountWarning,
  });
  const network = getOfferNetwork(offer);
  const closedReason = offer.catalogOffer?.disable
    ? offer.catalogOffer.disableReason
    : undefined;
  return (
    <EarnDesktopSurfaceProvider value={surface}>
      <YStack
        testID={testID}
        role="radio"
        aria-checked={isSelected}
        aria-disabled={disabled ? true : undefined}
        px="$3"
        py={ROW_PY}
        bg={bg}
        borderRadius="$3"
        borderCurve="continuous"
        style={SCROLL_CLEAR_OF_FADE}
        userSelect="none"
        cursor={
          !platformEnv.isNativeAndroid && !disabled ? 'pointer' : undefined
        }
        onPress={disabled ? undefined : select}
        {...handlers}
        onHoverIn={() => {
          handlers?.onHoverIn();
          onHoverIn?.(offer);
        }}
        // The ring inside the row: the list's column ends at its edge
        {...buildKeyboardPressProps(disabled ? undefined : select, -2)}
      >
        <XStack
          ai="center"
          gap="$3"
          minHeight={EARN_OFFER_ROW_HEIGHT - ROW_PY * 2}
        >
          {token ? (
            // 36 px with its rings: the logo itself stands on the others' line
            <Stack m="$-0.5">
              <TokenOnProtocolImage
                tokenLogoURI={token.logoURI}
                protocolLogoURI={logoURI}
                ringColor={surface}
              />
            </Stack>
          ) : (
            <EarnProtocolLogo
              logoURI={logoURI}
              networkId={network.id}
              networkName={network.name}
            />
          )}
          <YStack flex={1} minWidth={0}>
            <XStack ai="center" gap="$2" minWidth={0}>
              <SizableText
                size="$bodyLgMedium"
                numberOfLines={1}
                flexShrink={1}
                minWidth={0}
              >
                {title}
              </SizableText>
              <OfferChoiceMarks
                offer={offer}
                // Comparing a kind of token, the logo's corner is the
                // protocol's: the network stands with the marks
                networkName={token ? networkName : undefined}
                networkLogoURI={networkLogoURI}
                payRoute={accountWarning ? undefined : payRoute}
                testID={testID}
              />
            </XStack>
            {closedReason ? (
              <SizableText size="$bodyMd" color="$textSubdued">
                {closedReason}
              </SizableText>
            ) : null}
            {caption ? (
              <SizableText
                size="$bodyMd"
                color="$textSubdued"
                numberOfLines={1}
              >
                {caption}
              </SizableText>
            ) : null}
          </YStack>
          <YStack ai="flex-end" flexShrink={0}>
            {accountWarning ? (
              <Stack opacity={0.5}>{aprElement}</Stack>
            ) : (
              aprElement
            )}
            {tvlText ? (
              <SizableText
                size="$bodyMd"
                color={accountWarning ? '$textDisabled' : '$textSubdued'}
              >
                {`TVL ${tvlText}`}
              </SizableText>
            ) : null}
          </YStack>
          <EarnPickCheck isPicked={isSelected} />
        </XStack>
        {accountWarning ? (
          <SizableText
            size="$bodyMd"
            color={isLight ? ACCOUNT_WARNING_LIGHT : '$textCaution'}
            pl="$12"
            pt="$1"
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
            <YStack>{facts}</YStack>
          </HeightTransition>
        ) : null}
      </YStack>
    </EarnDesktopSurfaceProvider>
  );
}
