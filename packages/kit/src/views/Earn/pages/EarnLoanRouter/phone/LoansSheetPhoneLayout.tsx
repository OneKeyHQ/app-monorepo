import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useEarnDesktopHomeCopy } from '../../../components/desktopHome/earnDesktopHomeCopy';
import { buildKeyboardPressProps } from '../../../components/desktopHome/earnDesktopPressable';
import { EarnPhoneContent } from '../../EarnRouter/phone/EarnSheetPhoneLayout';
import {
  LoanMarketCell,
  formatLoanNet,
  formatLoanPercent,
  getLoanBlockText,
  isLoanGain,
} from '../LoanRouterParts';
import { useLoanToneColors } from '../loanToneColors';

import type { ILoanRouteItem } from '../LoanRouterParts';

// The card's top row, as the Markets page's cards: the logo's height with
// the name's two lines centred in it
const CARD_TOP_HEIGHT = 42;

/**
 * The market the Loans panel is on, as one card under the Borrow box (P430):
 * its logo, name and marks, what the plan makes there, and why it can't take
 * the loan where it can't (LOANS-14). A press opens the Markets page (P432).
 * While the markets load the card's room is kept (P437)
 */
export function LoanPhoneMarketCard({
  item,
  isLoading,
  currency,
  disabled,
  onPress,
}: {
  item?: ILoanRouteItem;
  isLoading: boolean;
  currency: string;
  // Held while a press runs
  disabled?: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  const earnCopy = useEarnDesktopHomeCopy();
  const noteColor = useLoanToneColors().note;
  if (isLoading || !item) {
    return (
      <YStack testID="earn-loan-phone-market-loading" gap="$2">
        <Skeleton w={120} h={14} borderRadius="$2" />
        <Skeleton w="100%" h={64} borderRadius="$3" />
      </YStack>
    );
  }
  const { route, metrics } = item;
  const { block } = metrics;
  const isBlocked = item.isBlocked ?? Boolean(block);
  // What the plan makes or costs a year where no Net APY holds, as the
  // Markets page's cards read
  const yearly = metrics.netApy === undefined ? metrics.annualNet : undefined;
  const rate = yearly ?? metrics.netApy;
  // A gain in green; a loss in the text color, red being for risk (12-08)
  let rateColor: '$textDisabled' | '$textSuccess' | '$text' = '$text';
  if (isBlocked) {
    rateColor = '$textDisabled';
  } else if (isLoanGain(rate)) {
    rateColor = '$textSuccess';
  }
  // The borrow input already explains how much supply clears a deficit.
  const blockText =
    block && !(block.kind === 'maxLtv' && metrics.supplyThreshold)
      ? getLoanBlockText({
          block,
          route,
          currency,
          earnCopy,
          intl,
          canCreateAddress: Boolean(item.facts?.createAddress),
        })
      : undefined;
  const isPressable = !disabled;
  return (
    <YStack
      testID="earn-loan-phone-market"
      role="button"
      aria-label={`${intl.formatMessage({ id: ETranslations.global_market })} ${
        route.marketLabel
      }`}
      aria-disabled={!isPressable}
      gap="$2"
      px="$4"
      py="$3"
      bg="$bgSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      userSelect="none"
      cursor={isPressable ? 'pointer' : 'default'}
      pressStyle={isPressable ? { bg: '$bgActive' } : undefined}
      onPress={isPressable ? onPress : undefined}
      {...buildKeyboardPressProps(isPressable ? onPress : undefined, 2)}
    >
      <XStack
        ai="center"
        gap="$3"
        minHeight={CARD_TOP_HEIGHT}
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
        // Dim only the market row so its reason keeps its own color.
        opacity={isBlocked ? 0.6 : 1}
      >
        <LoanMarketCell
          route={route}
          pairLabel={item.pairLabel}
          payPath={item.payPath}
          ringColor="$bgSubdued"
        />
        <YStack ai="flex-end" flexShrink={0}>
          <SizableText size="$bodyLgMedium" color={rateColor} numberOfLines={1}>
            {yearly !== undefined
              ? formatLoanNet(yearly, currency)
              : formatLoanPercent(metrics.netApy)}
          </SizableText>
          {/* The rate alone, with no label (12-08); a year's amount keeps
              its unit */}
          {yearly !== undefined ? (
            <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
              {earnCopy.aYear}
            </SizableText>
          ) : null}
        </YStack>
        <Icon
          name="ChevronGrabberVerOutline"
          size="$5"
          color="$iconSubdued"
          flexShrink={0}
        />
      </XStack>
      {blockText ? (
        <SizableText
          testID="earn-loan-phone-market-reason"
          size="$bodySm"
          style={{ color: noteColor }}
        >
          {blockText}
        </SizableText>
      ) : null}
    </YStack>
  );
}

/**
 * The Loans panel in the phone design (P430): the form in the phone's
 * centred column (640 at most on a wide native screen, 12-06 Q6). The
 * liquidation price, the ways, the steps and the button stay in the page's
 * footer, pinned to the bottom, where the keyboard covers them
 */
export function LoansSheetPhoneLayout({ form }: { form: ReactNode }) {
  return (
    <EarnPhoneContent>
      <YStack testID="earn-loan-router" px="$5" pt="$2" pb="$5">
        {form}
      </YStack>
    </EarnPhoneContent>
  );
}
