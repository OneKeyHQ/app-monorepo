import { useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Page, XStack, YStack } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';

import { getEarnAssetClassLabel } from '../../EarnAssetSelect/earnAssetClassLabel';
import { EarnOfferOptionCard } from '../EarnOfferOptionCard';
import { EarnClassHint } from '../EarnOffersDeposit';
import { getOfferNetwork } from '../useEarnNetworkAssets';

import { useEarnOffersSheet } from './earnOffersSheetStore';
import { EarnPhoneContent } from './EarnSheetPhoneLayout';

import type { IEarnDesktopHoldOffer } from '../../../components/desktopHome/earnDesktopHome.utils';

/**
 * The Earn panel's offers in the phone design (P412), pushed over its form:
 * the network field (P413), then every offer, the one the form is on
 * checked. A pick goes to the form with what was typed and comes back to it.
 * The last row compares the token's whole kind: the home's list of it
 * (P466), which closes the panel, or the kind's offers here where the home
 * has no such list
 */
function EarnOffersPage() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.EarnOffers
  >();
  const sheet = useEarnOffersSheet(route.params.sheetId);
  const hasSheet = Boolean(sheet);
  // Once only: a pop from a page already leaving (its closing animation)
  // would pop the form under it, and with it the panel
  const isLeavingRef = useRef(false);
  const leave = useCallback(() => {
    if (isLeavingRef.current) return;
    isLeavingRef.current = true;
    navigation.pop();
  }, [navigation]);
  // The panel it lists for has closed under it
  useEffect(() => {
    if (!hasSheet) leave();
  }, [hasSheet, leave]);
  const handleSelect = useCallback(
    (offer: IEarnDesktopHoldOffer) => {
      if (!sheet || sheet.disabled || isLeavingRef.current) return;
      sheet.onSelect(offer);
      leave();
    },
    [leave, sheet],
  );
  const compare = sheet?.compareClass;
  const handleCompare = useCallback(() => {
    if (!compare || sheet?.disabled || isLeavingRef.current) return;
    if (!compare.opensHome) {
      // The form compares the kind: its offers replace the token's here
      compare.onPress();
      return;
    }
    // The panel closes for the home's list of the kind
    isLeavingRef.current = true;
    compare.onPress();
  }, [compare, sheet?.disabled]);
  return (
    <Page scrollEnabled>
      <Page.Header
        // Interim title until earn_offers__title lands (newCopy)
        title={intl.formatMessage({ id: ETranslations.defi_select_protocol })}
      />
      <Page.Body>
        <EarnPhoneContent>
          {sheet?.networkField ? (
            <XStack px="$5" pb="$3">
              {sheet.networkField}
            </XStack>
          ) : null}
          <YStack
            testID="earn-phone-offers"
            role="radiogroup"
            aria-label={intl.formatMessage({
              id: ETranslations.global_protocol,
            })}
            px="$5"
            pb={compare ? '$3' : '$5'}
            gap="$3"
          >
            {(sheet?.offers ?? []).map((offer) => (
              <EarnOfferOptionCard
                key={offer.key}
                testID={`earn-phone-offer-${offer.key}`}
                offer={offer}
                networkLogoURI={
                  getOfferNetwork(offer).logoURI || sheet?.networkLogoURI
                }
                networkName={
                  sheet?.showsNetwork ? getOfferNetwork(offer).name : undefined
                }
                token={sheet?.tokenOf?.(offer)}
                payRoute={sheet?.payRouteOf?.(offer)}
                isSelected={offer.key === sheet?.selectedKey}
                disabled={sheet?.disabled}
                marksTapTarget
                onSelect={handleSelect}
              />
            ))}
          </YStack>
          {compare ? (
            <YStack testID="earn-phone-offers-compare" px="$5" pb="$5">
              <EarnClassHint
                label={getEarnAssetClassLabel(intl, compare.assetClass)}
                logos={compare.logos}
                rate={compare.rate}
                disabled={sheet?.disabled}
                onPress={handleCompare}
              />
            </YStack>
          ) : null}
        </EarnPhoneContent>
      </Page.Body>
    </Page>
  );
}

export default EarnOffersPage;
