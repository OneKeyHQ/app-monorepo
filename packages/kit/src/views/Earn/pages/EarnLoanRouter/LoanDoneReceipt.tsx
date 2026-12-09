import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import { Image, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';
import {
  EarnDoneHeader,
  formatDoneAmount,
} from '../EarnRouter/EarnDepositDone';

import type { ILoanRunDone, ILoanRunPlan } from './useLoanRouterRun';
import type { IEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';

// What went in as collateral: the token the wallet paid (WETH supplied as
// itself to a native reserve), else the route's. Holdings keep reading the
// route's reserve
export function getLoanSupplySymbol(
  plan: Pick<ILoanRunPlan, 'route' | 'supplyToken'>,
): string {
  return (plan.supplyToken ?? plan.route.collateral).symbol;
}

function ReceiptRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <XStack ai="center" jc="space-between" gap="$3" minHeight="$6">
      <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
        {label}
      </SizableText>
      <XStack ai="center" jc="flex-end" gap="$2" flexShrink={1} minWidth={0}>
        {value}
      </XStack>
    </XStack>
  );
}

export function LoanDoneReceipt({ done }: { done: ILoanRunDone }) {
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  const { plan, supplied } = done;
  const { route } = plan;
  const marketLogoURI = plan.marketLogoURI ?? route.market.logoURI;
  const amountText = (amount: string, symbol: string) => (
    <SizableText size="$bodyLgMedium" textAlign="right" flexShrink={1}>
      {formatDoneAmount(amount, symbol)}
    </SizableText>
  );

  return (
    <YStack
      testID="earn-loan-done-receipt"
      px="$3.5"
      gap="$2"
      {...(reduceMotion
        ? null
        : {
            transition: 'fast',
            animateOnly: ANIMATE_ONLY_OPACITY,
            enterStyle: { opacity: 0 },
          })}
    >
      {supplied ? (
        <ReceiptRow
          label={intl.formatMessage({
            id: ETranslations.wallet_defi_asset_type_supplied,
          })}
          value={amountText(plan.collateralAmount, getLoanSupplySymbol(plan))}
        />
      ) : null}
      {new BigNumber(plan.borrowAmount || 0).gt(0) ? (
        <ReceiptRow
          label={intl.formatMessage({
            id: ETranslations.wallet_defi_asset_type_borrowed,
          })}
          value={amountText(plan.borrowAmount, route.borrow.symbol)}
        />
      ) : null}
      <ReceiptRow
        label={intl.formatMessage({ id: ETranslations.global_market })}
        value={
          <>
            {marketLogoURI ? (
              <Image
                w="$5"
                h="$5"
                borderRadius="$1"
                source={{ uri: marketLogoURI }}
              />
            ) : null}
            <SizableText size="$bodyLgMedium" textAlign="right" flexShrink={1}>
              {route.marketLabel}
            </SizableText>
          </>
        }
      />
    </YStack>
  );
}

// The receipt rows on every platform (D425). In the window (768 px and
// wider, off native) the block fills the body and stands centred in the
// fixed 640 x 640 frame; on native and in narrower windows it starts at the
// top under the title bar
export function LoanDoneView({
  done,
}: {
  done: ILoanRunDone;
  // No longer read: the receipt replaced the sentence it built
  earnCopy?: Pick<IEarnDesktopHomeCopy, 'loanSupplyDone' | 'loanDone'>;
}) {
  const isWide = useIsEarnDesktopDesign();
  return (
    <YStack
      testID="earn-loan-done"
      py="$6"
      gap={isWide ? '$3' : '$8'}
      flex={isWide ? 1 : undefined}
      jc={isWide ? 'center' : undefined}
    >
      <EarnDoneHeader titleLineHeight={isWide ? 28 : undefined} />
      <LoanDoneReceipt done={done} />
    </YStack>
  );
}
