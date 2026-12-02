import { useEffect } from 'react';

import BigNumber from 'bignumber.js';
import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import { Image, Page, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnFooterFade } from '../../../Staking/components/EarnFooterFade';
import {
  EARN_FULL_WIDTH_BUTTONS,
  EARN_HALF_BUTTON,
} from '../../../Staking/components/EarnFormFooter';
import { ProtocolSwitchRow } from '../../../Staking/components/UniversalStake';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';

import { EarnDoneHeader, formatDoneAmount } from './EarnDepositDone';
import { EarnDoneReceiptRow } from './EarnDoneReceiptRow';
import { useWarmOfferForm } from './EarnOffersDeposit';
import {
  buildOfferRowProps,
  getOfferLogo,
  getOfferName,
  getOfferTarget,
} from './EarnRouterOffer';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

// The withdraw modal once the withdrawal is out: what it took and from
// where, under the same top as a deposit's done view, then the same token's
// better rate on the same network, one press from depositing it there, under
// the rate the withdrawal left
export function EarnWithdrawDone({
  symbol,
  amount,
  offer,
  fromOffer,
  fromName,
  isQueued,
  networkId,
  networkName,
  logoURI,
  networkLogoURI,
  onDone,
  onDeposit,
  depositDisabled = false,
}: {
  symbol: string;
  amount: string;
  offer?: IEarnDesktopHoldOffer;
  fromOffer?: IEarnDesktopHoldOffer;
  fromName?: string;
  isQueued?: boolean;
  networkId: string;
  networkName?: string;
  // The token's logo, for the deposit form Deposit opens
  logoURI?: string;
  // The badge on the offer's logo, as the form's protocol card has it
  networkLogoURI?: string;
  onDone: () => void;
  onDeposit: () => void;
  depositDisabled?: boolean;
}) {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const withdrawn = formatDoneAmount(amount, symbol);
  const target = fromOffer ? getOfferTarget(fromOffer) : fromName;
  const description = target ? copy.withdrewFrom(withdrawn, target) : withdrawn;
  // Deposit opens the offer's form: read ahead while this view shows
  const warmOfferForm = useWarmOfferForm({ networkId, symbol, logoURI });
  useEffect(() => {
    if (offer) warmOfferForm(offer);
  }, [offer, warmOfferForm]);
  return (
    <>
      <YStack px="$5" pt="$5" pb="$5" gap={platformEnv.isDesktop ? '$6' : '$8'}>
        <EarnDoneHeader
          line={platformEnv.isDesktop ? undefined : description}
        />
        <YStack gap={platformEnv.isDesktop ? '$5' : '$2'}>
          {platformEnv.isDesktop ? (
            <EarnDoneReceiptRow
              target={target}
              targetLogoURI={fromOffer ? getOfferLogo(fromOffer) : undefined}
              amount={withdrawn}
              accessibilityLabel={description}
            />
          ) : null}
          {platformEnv.isDesktop && !isQueued && networkName ? (
            <XStack px="$3.5" ai="center" jc="space-between" gap="$2">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({ id: ETranslations.global_network })}
              </SizableText>
              <XStack ai="center" gap="$2">
                {networkLogoURI ? (
                  <Image src={networkLogoURI} size={16} />
                ) : null}
                <SizableText size="$bodyLgMedium">{networkName}</SizableText>
              </XStack>
            </XStack>
          ) : null}
          {platformEnv.isDesktop && isQueued ? (
            <SizableText px="$3.5" size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.earn_withdrawal_requested,
              })}
            </SizableText>
          ) : null}
          {offer ? (
            <YStack gap="$2">
              {/* Starts where the card's content does, as the form's rows
              start where the box's text does */}
              <YStack gap="$0.5" px="$3.5">
                <SizableText size="$headingSm">
                  {copy.earnMoreOn(symbol)}
                </SizableText>
                {!platformEnv.isDesktop && fromOffer ? (
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {copy.paysRate(
                      getOfferName(fromOffer),
                      `${new BigNumber(fromOffer.apr).toFixed(2)}%`,
                    )}
                  </SizableText>
                ) : null}
              </YStack>
              {/* The offer as the deposit modal's protocol row shows it */}
              <ProtocolSwitchRow
                testID="earn-withdraw-better-offer"
                {...buildOfferRowProps(offer, { intl })}
                networkLogoURI={networkLogoURI}
                isSwitchEnabled={false}
                showChevron={false}
                onPress={noop}
              />
            </YStack>
          ) : null}
        </YStack>
      </YStack>
      <Page.Footer>
        <EarnFooterFade fadesIn>
          {offer ? (
            <Page.FooterActions
              pb={platformEnv.isDesktop ? '$3' : undefined}
              onCancelText={intl.formatMessage({
                id: ETranslations.global_done,
              })}
              onCancel={(_close) => onDone()}
              // The amount is the one above; the router opens with it filled in
              onConfirmText={intl.formatMessage({
                id: ETranslations.earn_deposit,
              })}
              onConfirm={onDeposit}
              buttonContainerProps={EARN_FULL_WIDTH_BUTTONS}
              confirmButtonProps={{
                ...EARN_HALF_BUTTON,
                testID: 'earn-withdraw-deposit-better',
                disabled: depositDisabled,
              }}
              cancelButtonProps={{
                ...EARN_HALF_BUTTON,
                testID: 'earn-withdraw-done',
              }}
            />
          ) : (
            <Page.FooterActions
              pb="$3"
              onConfirmText={intl.formatMessage({
                id: ETranslations.global_done,
              })}
              onConfirm={onDone}
              buttonContainerProps={EARN_FULL_WIDTH_BUTTONS}
              confirmButtonProps={{
                ...EARN_HALF_BUTTON,
                w: '100%',
                testID: 'earn-withdraw-done',
              }}
            />
          )}
        </EarnFooterFade>
      </Page.Footer>
    </>
  );
}
