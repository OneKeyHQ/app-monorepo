import { useCallback, useMemo } from 'react';

import {
  IconButton,
  Page,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';

import { DetailsPart } from '../components/DetailsPart';
import { ReservePositionSection } from '../components/ReservePositionSection';
import { ReserveTabFooter } from '../components/ReserveTabFooter';

import type { IReservePageModel } from '../hooks/useReservePage';

export type IReserveDetailsPhoneProps = {
  page: IReservePageModel;
  // Native iOS 26 draws the page under a see-through header
  bodyPaddingTop?: number;
};

/**
 * The reserve page in the phone design (P290-P296), native and web under
 * 768 px: a page to read, Your position over the tabs and the tab the
 * token's side opens. On its own it has a foot that follows the tab (P293,
 * P295, P296); pushed inside a sheet (the Earn panel's lending strip, the
 * Loans sheet) it has none, and Back returns to what pushed it (P290-P292)
 */
export function ReserveDetailsPhone({
  page,
  bodyPaddingTop,
}: IReserveDetailsPhoneProps) {
  const {
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    symbol,
    logoURI,
    details,
    isLoading,
    refreshData,
    isShareMetadataReady,
    shareUrl,
    handleShare,
    position,
    hasPosition,
    health,
    totalEarned,
    initialTab,
    handleTabChange,
    footButtons,
    showsFoot,
    handleAction,
    handleOpenPortfolio,
  } = page;

  const headerTitle = useCallback(
    () => (
      <XStack gap="$2" alignItems="center">
        <Token size="sm" tokenImageUri={logoURI} symbol={symbol} />
        <SizableText size="$headingLg" numberOfLines={1}>
          {symbol}
        </SizableText>
      </XStack>
    ),
    [symbol, logoURI],
  );

  const headerRight = useCallback(
    () => (
      <IconButton
        testID="borrow-header-right-icon-btn"
        icon="ShareOutline"
        size="small"
        variant="tertiary"
        iconColor="$iconSubdued"
        disabled={!shareUrl || !isShareMetadataReady}
        onPress={handleShare}
      />
    ),
    [handleShare, isShareMetadataReady, shareUrl],
  );

  const positionBlock = useMemo(
    () =>
      hasPosition ? (
        <ReservePositionSection
          isWide={false}
          networkId={networkId}
          supplied={position.supplied}
          borrowed={position.borrowed}
          health={health}
          totalEarned={totalEarned}
          onOpenPortfolio={handleOpenPortfolio}
        />
      ) : null,
    [
      handleOpenPortfolio,
      hasPosition,
      health,
      networkId,
      position.borrowed,
      position.supplied,
      totalEarned,
    ],
  );

  return (
    <Page>
      <Page.Header headerTitle={headerTitle} headerRight={headerRight} />
      <Page.Body pt={bodyPaddingTop}>
        <YStack flex={1}>
          <DetailsPart
            details={details}
            isLoading={isLoading}
            onRefresh={refreshData}
            networkId={networkId}
            provider={provider}
            marketAddress={marketAddress}
            reserveAddress={reserveAddress}
            symbol={symbol}
            logoURI={logoURI}
            position={positionBlock}
            onRetryPosition={position.isError ? position.refresh : undefined}
            initialTab={initialTab}
            onTabChange={handleTabChange}
          />
        </YStack>
      </Page.Body>
      {showsFoot ? (
        <ReserveTabFooter buttons={footButtons} onAction={handleAction} />
      ) : null}
    </Page>
  );
}
