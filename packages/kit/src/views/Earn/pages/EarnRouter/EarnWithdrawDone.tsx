import { useContext, useEffect } from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import { Image, Page, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnFooterFade } from '../../../Staking/components/EarnFooterFade';
import {
  EARN_FULL_WIDTH_BUTTONS,
  EARN_HALF_BUTTON,
} from '../../../Staking/components/EarnFormFooter';
import { ProtocolSwitchRow } from '../../../Staking/components/UniversalStake';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';
import { estimatedDateLabel } from '../../utils/earnActivationLabel';

import { EarnDoneHeader, formatDoneAmount } from './EarnDepositDone';
import { EarnDoneReceiptRow } from './EarnDoneReceiptRow';
import { useWarmOfferForm } from './EarnOffersDeposit';
import {
  buildOfferRowProps,
  getOfferLogo,
  getOfferTarget,
} from './EarnRouterOffer';
import { EarnPhoneContentWidthContext } from './phone/earnSheetPageContext';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

// Deposit opens the offer's form: read ahead while the view shows it. Its
// own component, so a done view with no better offer reads no account
function WarmBetterOfferForm({
  offer,
  networkId,
  symbol,
  logoURI,
}: {
  offer: IEarnDesktopHoldOffer;
  networkId: string;
  symbol: string;
  logoURI?: string;
}) {
  const warmOfferForm = useWarmOfferForm({ networkId, symbol, logoURI });
  useEffect(() => {
    warmOfferForm(offer);
  }, [offer, warmOfferForm]);
  return null;
}

// The withdraw modal once the withdrawal is out, on every platform (P268,
// P269): what it took and from where, under the same top as a deposit's
// done view, the network it goes to or that it waits in a queue, then the
// same token's better rate on the same network, one press from depositing
// it there
export function EarnWithdrawDone({
  symbol,
  amount,
  offer,
  fromOffer,
  fromName,
  fromLogoURI,
  isQueued,
  claimableAt,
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
  // The receipt's logo where no offer names the source: the protocol's, or
  // a lending market's
  fromLogoURI?: string;
  isQueued?: boolean;
  // ms; when a queued withdrawal's funds can be claimed, where the server
  // knows it (B7). Never worked out from the unstaking period
  claimableAt?: number;
  networkId: string;
  networkName?: string;
  // The token's logo, for the deposit form Deposit opens
  logoURI?: string;
  // The badge on the offer's logo, as the form's protocol card has it
  networkLogoURI?: string;
  onDone: () => void;
  // Shown with the better offer only
  onDeposit?: () => void;
  depositDisabled?: boolean;
}) {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const isWide = useIsEarnDesktopDesign();
  const withdrawn = formatDoneAmount(amount, symbol);
  const target = fromOffer ? getOfferTarget(fromOffer) : fromName;
  const description = target ? copy.withdrewFrom(withdrawn, target) : withdrawn;
  // The better rate stands only with the Deposit that takes it
  const betterOffer = onDeposit ? offer : undefined;
  // "Est. 6 Dec", as My portfolio's Withdrawal requested row gives the same
  // day (P269); none for a date that is not in ms
  const claimableDate =
    isQueued && claimableAt !== undefined
      ? estimatedDateLabel(intl, claimableAt)
      : undefined;
  // The phone's column on a wide native screen: the footer keeps to it
  const maxContentWidth = useContext(EarnPhoneContentWidthContext);
  const footerActions = (
    <EarnFooterFade fadesIn>
      {betterOffer ? (
        <Page.FooterActions
          pb={isWide ? '$3' : undefined}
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
  );
  return (
    <>
      {betterOffer ? (
        <WarmBetterOfferForm
          offer={betterOffer}
          networkId={networkId}
          symbol={symbol}
          logoURI={logoURI}
        />
      ) : null}
      <YStack px="$5" pt="$5" pb="$5" gap={isWide ? '$6' : '$8'}>
        <EarnDoneHeader />
        <YStack gap={isWide ? '$5' : '$2'}>
          <EarnDoneReceiptRow
            target={target}
            targetLogoURI={fromOffer ? getOfferLogo(fromOffer) : fromLogoURI}
            amount={withdrawn}
            accessibilityLabel={description}
          />
          {/* The rows under the receipt keep its own 14 px inset */}
          {!isQueued && networkName ? (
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
          {isQueued ? (
            <SizableText px="$3.5" size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.earn_withdrawal_requested,
              })}
            </SizableText>
          ) : null}
          {/* The day the claim opens, as the server gives it (D261, P269) */}
          {claimableDate ? (
            <XStack
              testID="earn-withdraw-claimable-at"
              px="$3.5"
              ai="center"
              jc="space-between"
              gap="$2"
            >
              <SizableText size="$bodyMd" color="$textSubdued">
                {/* Interim until earn_withdraw_claim_available__title lands */}
                {intl.formatMessage({ id: ETranslations.earn_claimable })}
              </SizableText>
              {/* Interim until earn_withdraw_claim_available_est__desc lands */}
              <SizableText size="$bodyLgMedium">{claimableDate}</SizableText>
            </XStack>
          ) : null}
          {betterOffer ? (
            <YStack gap="$2">
              {/* Starts where the card's content does, as the form's rows
              start where the box's text does */}
              <YStack px="$3.5">
                <SizableText size="$headingSm">
                  {copy.earnMoreOn(symbol)}
                </SizableText>
              </YStack>
              {/* The offer as the deposit modal's protocol row shows it */}
              <ProtocolSwitchRow
                testID="earn-withdraw-better-offer"
                {...buildOfferRowProps(betterOffer, { intl })}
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
        {maxContentWidth ? (
          <YStack w="100%" maxWidth={maxContentWidth} alignSelf="center">
            {footerActions}
          </YStack>
        ) : (
          footerActions
        )}
      </Page.Footer>
    </>
  );
}
