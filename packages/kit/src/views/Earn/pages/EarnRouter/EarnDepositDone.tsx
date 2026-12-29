import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import { Icon, SizableText, YStack } from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_OPACITY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import {
  DeFiActionTxConfirmResultContent,
  showDeFiActionTxConfirmDialog,
} from '@onekeyhq/kit/src/components/DeFi/DeFiActionTxConfirmResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';

import { EarnOutcomeRow } from '../../../Staking/components/UniversalStake/EarnFormSummary';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';

import { EarnDoneReceiptRow } from './EarnDoneReceiptRow';

import type { IEarnOutcome } from '../../../Staking/components/UniversalStake/EarnFormSummary';

export type IEarnDepositDoneInfo = {
  amount: string;
  symbol: string;
  // Where it went: the protocol, and its vault where it has one
  target?: string;
  targetLogoURI?: string;
  // The protocol the deposit went to (its provider name), for My portfolio
  // to scroll to
  provider?: string;
  // The result the form showed for the amount
  outcome?: IEarnOutcome;
  // Transaction context for the shared result dialog's live status and explorer link
  txid?: string;
  networkId?: string;
  accountId?: string;
  expectedAccountAddress?: string;
  // Set when a server-executed order dialog already presented the unified result
  skipDepositDoneDialog?: boolean;
  serverOrderNavigatedToPortfolio?: boolean;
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
  titleLineHeight,
}: {
  line?: string;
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
            id: ETranslations.feedback_transaction_submitted,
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

export function EarnDepositDoneReceipt({
  info,
}: {
  info: Pick<
    IEarnDepositDoneInfo,
    'amount' | 'symbol' | 'target' | 'targetLogoURI' | 'outcome'
  >;
}) {
  const copy = useEarnDesktopHomeCopy();
  const deposited = formatDoneAmount(info.amount, info.symbol);
  const description = info.target
    ? copy.depositedTo(deposited, info.target)
    : deposited;
  // The hosting Dialog already animates its card entrance; skip nested Tamagui
  // enterStyle opacity transitions that can stay at 0 on repeated overlay opens.
  const outcomeRow = info.outcome?.values.length ? (
    <YStack px="$3.5">
      <EarnOutcomeRow
        testID="earn-deposit-done-outcome"
        outcome={info.outcome}
        fadesIn={false}
      />
    </YStack>
  ) : null;

  return (
    <YStack
      w="100%"
      bg="$bgSubdued"
      borderRadius="$3"
      py="$2.5"
      mt="$1"
      gap="$2"
    >
      <EarnDoneReceiptRow
        target={info.target}
        targetLogoURI={info.targetLogoURI}
        amount={deposited}
        accessibilityLabel={description}
        animated={false}
      />
      {outcomeRow}
    </YStack>
  );
}

// Compact Earn deposit result built on the shared DeFi / Swap Review Order
// result component, with receipt rows and stacked primary/secondary actions.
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
  return (
    <DeFiActionTxConfirmResultContent
      accountId={info.accountId}
      networkId={info.networkId}
      expectedAccountAddress={info.expectedAccountAddress}
      txid={info.txid}
      actionsLayout="column"
      confirmButtonTestID="earn-deposit-done"
      secondaryAction={{
        label: intl.formatMessage({
          id: ETranslations.earn_my_portfolio__title,
        }),
        onPress: onPortfolio,
        testID: 'earn-deposit-done-portfolio',
      }}
      onDone={() => onDone()}
    >
      <EarnDepositDoneReceipt info={info} />
    </DeFiActionTxConfirmResultContent>
  );
}

export function showEarnDepositDoneDialog({
  info,
  portfolioLabel,
  onPortfolio,
  onDone,
}: {
  info: IEarnDepositDoneInfo;
  portfolioLabel: string;
  onPortfolio: () => void;
  onDone?: () => void;
}) {
  return showDeFiActionTxConfirmDialog({
    accountId: info.accountId,
    networkId: info.networkId,
    expectedAccountAddress: info.expectedAccountAddress,
    txid: info.txid,
    allowWithoutTxid: true,
    resolveOnClose: true,
    actionsLayout: 'column',
    confirmButtonTestID: 'earn-deposit-done',
    secondaryAction: {
      label: portfolioLabel,
      onPress: onPortfolio,
      testID: 'earn-deposit-done-portfolio',
    },
    onDone,
    children: <EarnDepositDoneReceipt info={info} />,
  });
}
