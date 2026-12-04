import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import { Image, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { formatDoneAmount } from '../EarnRouter/EarnDepositDone';

import type { ILoanRunDone } from './useLoanRouterRun';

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
      px="$4"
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
          value={amountText(plan.collateralAmount, route.collateral.symbol)}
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
