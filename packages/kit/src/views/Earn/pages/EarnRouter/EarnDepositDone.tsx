import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import { Button, Icon, Page, SizableText, YStack } from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_OPACITY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import { openTransactionDetailsUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';

import { EarnFooterFade } from '../../../Staking/components/EarnFooterFade';
import {
  EARN_FULL_WIDTH_BUTTONS,
  EARN_HALF_BUTTON,
} from '../../../Staking/components/EarnFormFooter';
import { EarnOutcomeRow } from '../../../Staking/components/UniversalStake/EarnFormSummary';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';

import { EarnDoneReceiptRow } from './EarnDoneReceiptRow';

import type { IEarnOutcome } from '../../../Staking/components/UniversalStake/EarnFormSummary';
import type { IServerDepositReceipt } from '../../../Staking/hooks/useUniversalHooks';

export type IEarnDepositDoneInfo = {
  amount: string;
  serverReceipt?: IServerDepositReceipt;
  symbol: string;
  // Where it went: the protocol, and its vault where it has one
  target?: string;
  targetLogoURI?: string;
  // The protocol the deposit went to (its provider name), for My portfolio
  // to scroll to
  provider?: string;
  // The result the form showed for the amount
  outcome?: IEarnOutcome;
};

const CHECK_ENTER_STYLE = { opacity: 0, scale: 0.8 } as const;
const TEXT_ENTER_STYLE = { opacity: 0 } as const;

export const formatDoneAmount = (amount: string, symbol: string) =>
  `${numberFormat(amount, { formatter: 'balance' })} ${symbol}`;

/**
 * The top of a deposit or withdraw modal once the transaction is out: the
 * check grows in, then what was submitted and where it went
 */
export function EarnDoneHeader({
  line,
  settled,
  titleLineHeight,
}: {
  line?: string;
  settled?: boolean;
  titleLineHeight?: number;
}) {
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  return (
    <YStack ai="center" gap="$3">
      <YStack
        {...(reduceMotion
          ? null
          : {
              transition: 'fast',
              animateOnly: ANIMATE_ONLY_OPACITY_TRANSFORM,
              enterStyle: CHECK_ENTER_STYLE,
            })}
      >
        <Icon name="CheckRadioSolid" size="$12" color="$iconSuccess" />
      </YStack>
      <YStack
        ai="center"
        gap="$1"
        {...(reduceMotion
          ? null
          : {
              transition: 'fast',
              animateOnly: ANIMATE_ONLY_OPACITY,
              enterStyle: TEXT_ENTER_STYLE,
            })}
      >
        <SizableText
          size="$headingLg"
          lineHeight={titleLineHeight}
          textAlign="center"
        >
          {intl.formatMessage({
            id: settled
              ? ETranslations.swap_review_transaction_succeeded
              : ETranslations.feedback_transaction_submitted,
          })}
        </SizableText>
        {line ? (
          <SizableText size="$bodyLg" color="$textSubdued" textAlign="center">
            {line}
          </SizableText>
        ) : null}
      </YStack>
    </YStack>
  );
}

// The deposit modal once the deposit is out: what went where, and the
// result the form showed for it, as receipt rows on every platform (P416).
// Closed only by its own buttons
export function EarnDepositDone({
  info,
  onPortfolio,
  onDone,
}: {
  info: IEarnDepositDoneInfo;
  onPortfolio: () => void;
  onDone: () => void;
}) {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const reduceMotion = useReducedMotion();
  const isWide = useIsEarnDesktopDesign();
  const buttonProps = isWide
    ? { ...EARN_HALF_BUTTON, minHeight: 50 }
    : EARN_HALF_BUTTON;
  const deposited = formatDoneAmount(info.amount, info.symbol);
  const description = info.target
    ? copy.depositedTo(deposited, info.target)
    : deposited;
  const outcomeRow = info.outcome?.values.length ? (
    <YStack
      px="$3.5"
      {...(reduceMotion
        ? null
        : {
            transition: 'fast',
            animateOnly: ANIMATE_ONLY_OPACITY,
            enterStyle: TEXT_ENTER_STYLE,
          })}
    >
      <EarnOutcomeRow
        testID="earn-deposit-done-outcome"
        outcome={info.outcome}
      />
    </YStack>
  ) : null;
  return (
    <>
      <YStack px="$5" pt="$5" pb="$5" gap={isWide ? '$7' : '$8'}>
        <EarnDoneHeader settled={info.serverReceipt?.status === 'success'} />
        <YStack gap="$2" ml="$0.5" mr="$-0.5">
          <EarnDoneReceiptRow
            target={info.target}
            targetLogoURI={info.targetLogoURI}
            amount={deposited}
            accessibilityLabel={description}
          />
          {outcomeRow}
          {info.serverReceipt?.txId ? (
            <Button
              testID="earn-deposit-done-explorer"
              size="small"
              variant="tertiary"
              iconAfter="OpenOutline"
              onPress={() =>
                openTransactionDetailsUrl({
                  networkId: info.serverReceipt?.networkId,
                  txid: info.serverReceipt?.txId,
                  openInExternal: true,
                })
              }
            >
              {intl.formatMessage({
                id: ETranslations.swap_history_detail_view_in_browser,
              })}
            </Button>
          ) : null}
        </YStack>
      </YStack>
      <Page.Footer>
        <EarnFooterFade fadesIn>
          <Page.FooterActions
            pr={isWide ? 18 : undefined}
            pb={isWide ? '$2.5' : undefined}
            onCancelText={intl.formatMessage({
              id: ETranslations.earn_my_portfolio__title,
            })}
            onCancel={onPortfolio}
            onConfirmText={intl.formatMessage({
              id: ETranslations.global_done,
            })}
            onConfirm={onDone}
            buttonContainerProps={
              isWide
                ? { ...EARN_FULL_WIDTH_BUTTONS, gap: '$3.5' }
                : EARN_FULL_WIDTH_BUTTONS
            }
            cancelButtonProps={{
              ...buttonProps,
              testID: 'earn-deposit-done-portfolio',
            }}
            confirmButtonProps={{
              ...buttonProps,
              testID: 'earn-deposit-done',
            }}
          />
        </EarnFooterFade>
      </Page.Footer>
    </>
  );
}
