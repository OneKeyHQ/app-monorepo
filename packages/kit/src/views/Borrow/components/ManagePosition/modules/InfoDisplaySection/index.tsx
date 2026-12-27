import { StyleSheet } from 'react-native';

import { Divider, YStack } from '@onekeyhq/components';
import { useBorrowHealthFactor } from '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowHealthFactor';
import { useIsEarnPhoneSheet } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { useIsEarnWideDesktop } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';

import { useManagePositionContext } from '../../ManagePositionContext';
import { useBorrowReserveFormScope } from '../../reserveFormScope';

import { ApyInfo } from './ApyInfo';
import { BorrowInfoSectionSkeleton } from './BorrowInfoSectionSkeleton';
import { CollateralInfo } from './CollateralInfo';
import { EarnLendingSummary } from './EarnLendingSummary';
import { FeeInfo } from './FeeInfo';
import { HealthFactorInfo } from './HealthFactorInfo';
import { PositionInfo } from './PositionInfo';
import { ReserveBorrowSummary } from './ReserveBorrowSummary';
import { SwapOrBridgeInfo } from './SwapOrBridgeInfo';

import type {
  IInfoDisplaySectionProps,
  IManagePositionActionResult,
  IManagePositionState,
} from '../../types';

/**
 * The lending form's info card for an amount: health factor, position, then
 * APY, fees, collateral and the swap or bridge row. Takes its data as props so
 * a form outside the lending form's context can show the same card
 */
export function BorrowInfoCard({
  action,
  isDisabled,
  token,
  accountId,
  networkId,
  showApyDetail,
  transactionConfirmation,
  transactionConfirmationLoading,
  showSwapOrBridge = true,
}: Pick<
  IManagePositionState,
  'action' | 'isDisabled' | 'token' | 'accountId' | 'networkId'
> &
  Pick<
    IManagePositionActionResult,
    'transactionConfirmation' | 'transactionConfirmationLoading'
  > & {
    showApyDetail: boolean;
    showSwapOrBridge?: boolean;
  }) {
  // Supply always renders info section (no isDisabled check in original code)
  // Other actions check isDisabled
  if (action !== 'supply' && isDisabled) return null;

  if (!transactionConfirmation && transactionConfirmationLoading) {
    return <BorrowInfoSectionSkeleton action={action} />;
  }

  // Check what info items are available
  const hasHealthFactor = !!transactionConfirmation?.healthFactor;
  const hasMySupply = !!transactionConfirmation?.mySupply;
  const hasMyBorrow = !!transactionConfirmation?.myBorrow;
  const hasApyDetail = showApyDetail && !!transactionConfirmation?.apyDetail;
  const hasRefundableFee = !!transactionConfirmation?.refundableFee;
  const hasRefundFee = !!transactionConfirmation?.refundFee;
  const canBeCollateral = transactionConfirmation?.canBeCollateral;
  const usageAsCollateral = transactionConfirmation?.usageAsCollateral;
  // Older responses omit usageAsCollateral; do not infer the collateral switch state.
  const hasCollateralStatus =
    canBeCollateral === false ||
    (canBeCollateral === true && usageAsCollateral !== undefined);

  // Determine if we should show swap/bridge based on action
  const shouldShowSwapOrBridge =
    showSwapOrBridge && token && (action === 'supply' || action === 'repay');

  const hasPrimaryInfo = hasHealthFactor || hasMySupply || hasMyBorrow;
  const hasSecondaryInfo =
    hasApyDetail ||
    hasRefundableFee ||
    hasRefundFee ||
    hasCollateralStatus ||
    shouldShowSwapOrBridge;

  const showInfoSection = hasPrimaryInfo || hasSecondaryInfo;

  if (!showInfoSection) return null;

  // Without the swap or bridge row, which otherwise always follows it, the
  // divider only goes between two parts that both have rows.
  // With it, the rendering logic differs by action:
  // - Supply: shows divider when token exists and has primary or secondary info
  // - Borrow/Repay: always shows divider
  // - Withdraw: shows divider when has primary info AND has secondary info
  const showDivider = (() => {
    if (!showSwapOrBridge) {
      return hasPrimaryInfo && hasSecondaryInfo;
    }
    if (action === 'supply') {
      // Supply: complex condition from original code
      return (
        token &&
        (hasHealthFactor ||
          hasMySupply ||
          hasApyDetail ||
          hasRefundableFee ||
          hasCollateralStatus)
      );
    }
    if (action === 'borrow' || action === 'repay') {
      // Borrow/Repay: always show divider
      return true;
    }
    // Withdraw: show divider when both sections have content
    return (hasHealthFactor || hasMySupply) && (hasApyDetail || hasRefundFee);
  })();

  return (
    <YStack
      p="$3.5"
      pt="$5"
      borderRadius="$3"
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
    >
      {/* Primary Info (Health Factor, Position) */}
      {hasPrimaryInfo ? (
        <YStack gap="$6">
          {hasHealthFactor ? (
            <HealthFactorInfo
              data={transactionConfirmation.healthFactor!}
              liquidationAt={transactionConfirmation.liquidationAt}
            />
          ) : null}
          {hasMySupply ? (
            <PositionInfo
              type="supply"
              data={transactionConfirmation.mySupply!}
            />
          ) : null}
          {hasMyBorrow ? (
            <PositionInfo
              type="borrow"
              data={transactionConfirmation.myBorrow!}
            />
          ) : null}
        </YStack>
      ) : null}

      {/* Divider based on action-specific logic */}
      {showDivider ? <Divider my="$5" /> : null}

      {/* Secondary Info (APY, Fees, Collateral, Swap) */}
      {hasSecondaryInfo ? (
        <YStack gap="$6">
          {hasApyDetail ? (
            <ApyInfo
              action={action}
              data={transactionConfirmation.apyDetail!}
            />
          ) : null}
          {hasRefundableFee ? (
            <FeeInfo
              type="refundable"
              data={transactionConfirmation.refundableFee!}
            />
          ) : null}
          {hasRefundFee ? (
            <FeeInfo type="refund" data={transactionConfirmation.refundFee!} />
          ) : null}
          {hasCollateralStatus ? (
            <CollateralInfo
              canBeCollateral={canBeCollateral}
              usageAsCollateral={usageAsCollateral}
            />
          ) : null}
          {shouldShowSwapOrBridge ? (
            <SwapOrBridgeInfo
              token={token}
              accountId={accountId}
              networkId={networkId}
            />
          ) : null}
        </YStack>
      ) : null}
    </YStack>
  );
}

export function InfoDisplaySection({
  showApyDetail: showApyDetailProp,
  showSwapOrBridge,
}: IInfoDisplaySectionProps) {
  const { state, actionResult } = useManagePositionContext();
  const isEarnPhoneSheet = useIsEarnPhoneSheet();
  const isDesktopDesign = useIsEarnWideDesktop();
  const usesWaysDesign = isDesktopDesign || isEarnPhoneSheet;
  const effectiveShowSwapOrBridge = showSwapOrBridge ?? !usesWaysDesign;
  const formScope = useBorrowReserveFormScope();
  // The Earn form shows the position's health factor before an amount: the
  // market's answer for an empty amount doesn't carry it
  const { healthFactorData } = useBorrowHealthFactor({
    networkId: state.networkId,
    provider: state.providerName,
    marketAddress: state.borrowMarketAddress,
    accountId: state.accountId,
    enabled: state.isEarnForm,
  });

  if (state.isEarnForm) {
    return (
      <EarnLendingSummary
        action={state.action === 'withdraw' ? 'withdraw' : 'supply'}
        currentHealthFactor={healthFactorData?.healthFactor?.text}
        amountValue={state.amountValue}
        tokenSymbol={state.tokenSymbol ?? state.token?.symbol}
        price={state.price}
        currencySymbol={state.currencySymbol}
        transactionConfirmation={actionResult.transactionConfirmation}
        rowsStandIn={actionResult.transactionConfirmationStandIn}
        transactionConfirmationLoading={
          actionResult.transactionConfirmationLoading
        }
        // A window says nothing of an amount that is not there (QA 048, 055);
        // compact forms do so by themselves
        hidesEmptyFigures={state.isInModalContext ? true : undefined}
      />
    );
  }

  // On a reserve's own page a loan's side lists its rows as the supply side
  // does, without the card's outline and dividers
  if (formScope && (state.action === 'borrow' || state.action === 'repay')) {
    if (state.isDisabled) {
      return null;
    }
    return (
      <ReserveBorrowSummary
        action={state.action}
        amountValue={state.amountValue}
        token={state.token}
        accountId={state.accountId}
        networkId={state.networkId}
        showApyDetail={showApyDetailProp ?? state.showApyDetail}
        showSwapOrBridge={effectiveShowSwapOrBridge}
        transactionConfirmation={actionResult.transactionConfirmation}
        transactionConfirmationLoading={
          actionResult.transactionConfirmationLoading
        }
        position={formScope.position}
      />
    );
  }

  return (
    <BorrowInfoCard
      action={state.action}
      isDisabled={state.isDisabled}
      token={state.token}
      accountId={state.accountId}
      networkId={state.networkId}
      showApyDetail={showApyDetailProp ?? state.showApyDetail}
      transactionConfirmation={actionResult.transactionConfirmation}
      transactionConfirmationLoading={
        actionResult.transactionConfirmationLoading
      }
      showSwapOrBridge={effectiveShowSwapOrBridge}
    />
  );
}
