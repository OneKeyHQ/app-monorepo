import BigNumber from 'bignumber.js';
import { StyleSheet } from 'react-native';

import { Divider, Skeleton, XStack, YStack } from '@onekeyhq/components';
import { useIsEarnPhoneSheet } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { useIsEarnWideDesktop } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';

import { useBorrowReserveFormScope } from '../../reserveFormScope';

import { ReserveFormRowsSkeleton } from './ReserveBorrowSummary';

import type { IBorrowActionType } from '../../types';

function InfoRowSkeleton({
  highlight = false,
  tall = false,
}: {
  highlight?: boolean;
  tall?: boolean;
}) {
  let minHeight: '$5' | '$10' | number = '$5';
  if (highlight) {
    minHeight = '$10';
  } else if (tall) {
    minHeight = 29;
  }

  return (
    <XStack
      minHeight={minHeight}
      alignItems="center"
      justifyContent="space-between"
      gap="$4"
    >
      <Skeleton
        h={highlight ? '$4' : '$3.5'}
        w={highlight ? 88 : 104}
        borderRadius="$1"
      />
      <YStack alignItems="flex-end" gap="$1">
        <Skeleton h="$4" w={96} borderRadius="$1" />
        {highlight ? <Skeleton h="$3" w={64} borderRadius="$1" /> : null}
      </YStack>
    </XStack>
  );
}

export function BorrowInfoSectionSkeleton({
  action,
  amountValue,
  showApyDetail = true,
  showSwapOrBridge,
}: {
  action: IBorrowActionType;
  amountValue?: string;
  showApyDetail?: boolean;
  showSwapOrBridge?: boolean;
}) {
  const formScope = useBorrowReserveFormScope();
  const isEarnPhoneSheet = useIsEarnPhoneSheet();
  const isDesktopDesign = useIsEarnWideDesktop();
  const usesWaysDesign = isDesktopDesign || isEarnPhoneSheet;
  const effectiveShowSwapOrBridge = showSwapOrBridge ?? !usesWaysDesign;
  // A reserve's own page lists every side's rows plainly, so its loading
  // does too
  if (formScope) {
    return (
      <ReserveFormRowsSkeleton
        action={action}
        hidesMySupply={formScope.position?.hasSupply === false}
        hidesMyBorrow={formScope.position?.hasBorrow === false}
      />
    );
  }
  const amountBN =
    amountValue === undefined ? undefined : new BigNumber(amountValue);
  const hasPositiveAmount =
    amountBN === undefined ? true : !amountBN.isNaN() && amountBN.gt(0);
  const primaryRowCount =
    (action === 'borrow' || action === 'repay') && hasPositiveAmount ? 2 : 1;
  let secondaryRowCount = 0;
  if (action === 'supply') {
    secondaryRowCount =
      (showApyDetail ? 1 : 0) + 1 + (effectiveShowSwapOrBridge ? 1 : 0);
  } else if (action === 'borrow') {
    secondaryRowCount = showApyDetail ? 1 : 0;
  } else if (action === 'repay') {
    secondaryRowCount = effectiveShowSwapOrBridge ? 1 : 0;
  }
  const showSecondaryInfo = secondaryRowCount > 0;
  const hasTallLastRow =
    effectiveShowSwapOrBridge && (action === 'supply' || action === 'repay');

  return (
    <YStack
      testID="borrow-info-section-skeleton"
      width="100%"
      px="$3.5"
      pt="$5"
      pb={hasTallLastRow ? '$3.5' : '$5'}
      borderRadius="$3"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
    >
      <YStack gap="$6">
        {Array.from({ length: primaryRowCount }).map((_, index) => (
          <InfoRowSkeleton key={`primary-${index}`} highlight />
        ))}
      </YStack>
      {primaryRowCount > 0 && showSecondaryInfo ? <Divider my="$5" /> : null}
      {showSecondaryInfo ? (
        <YStack gap="$6">
          {Array.from({ length: secondaryRowCount }).map((_, index) => (
            <InfoRowSkeleton
              key={`secondary-${index}`}
              tall={Boolean(hasTallLastRow && index === secondaryRowCount - 1)}
            />
          ))}
        </YStack>
      ) : null}
    </YStack>
  );
}
