import { memo, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, Skeleton, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { EARN_LIST_ROW_GAP } from '../earnListRhythm';
import { EarnPhoneSectionTitle } from '../EarnPhoneSectionTitle';

import { EarnAccountMarketsError } from './EarnAccountMarketsError';
import {
  EarnDesktopLoanFailedRow,
  EarnDesktopLoanPairRow,
  EarnDesktopLoansGhostFrame,
  useEarnDesktopLoanPairs,
} from './EarnDesktopBorrowTab';
import {
  EARN_DESKTOP_LOAN_LTV,
  pickLoanPreviewPairs,
} from './earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from './earnDesktopHomeCopy';

import type {
  IEarnDesktopLoanPair,
  IEarnDesktopMarketReserves,
} from './earnDesktopHome.utils';

const PREVIEW_COUNT = 3;
// The Loans rows' height, as the list draws them
const ROW_HEIGHT = 56;

function PreviewSkeleton() {
  return (
    <YStack gap="$3">
      <XStack minHeight="$12" px="$pagePadding" py="$1" ai="center">
        <Skeleton w={72} h={20} borderRadius="$2" />
      </XStack>
      <YStack gap={EARN_LIST_ROW_GAP}>
        {Array.from({ length: PREVIEW_COUNT }).map((_, index) => (
          <XStack
            key={index}
            h={ROW_HEIGHT}
            mx="$2"
            px="$3"
            ai="center"
            gap="$3"
          >
            <Skeleton w={52} h={32} borderRadius="$full" />
            <YStack flex={1} gap="$2">
              <Skeleton w={96} h={14} borderRadius="$2" />
              <Skeleton w={72} h={12} borderRadius="$2" />
            </YStack>
            <Skeleton w={56} h={14} borderRadius="$2" />
          </XStack>
        ))}
      </YStack>
    </YStack>
  );
}

/**
 * Loans on the phone home: the first pairs of the Loans list as it opens,
 * each opening the Loans router on its pair. The title opens the whole list;
 * the rate on the right is the one the list sorts by, named there
 */
function BasicEarnPhoneLoansPreview({
  markets,
  isMarketsLoaded,
  onOpenPair,
  onOpenAll,
  hasListError,
  retryList,
  retryFailedReserves,
}: {
  markets: IEarnDesktopMarketReserves[];
  isMarketsLoaded: boolean;
  onOpenPair: (pair: IEarnDesktopLoanPair) => void;
  onOpenAll: () => void;
  hasListError?: boolean;
  retryList?: () => Promise<void>;
  retryFailedReserves?: () => Promise<void>;
}) {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const { pairs, isStableListIn, hasStableListError, retryStableList } =
    useEarnDesktopLoanPairs(markets);
  const preview = useMemo(
    () => pickLoanPreviewPairs(pairs, PREVIEW_COUNT),
    [pairs],
  );
  let error = null;
  if (hasListError && retryList) {
    error = (
      <EarnAccountMarketsError
        title={earnCopy.loadFailed}
        onRetry={retryList}
      />
    );
  } else if (hasStableListError) {
    error = (
      <EarnAccountMarketsError
        testID="earn-loans-stable-retry"
        title={earnCopy.loadFailed}
        onRetry={retryStableList}
      />
    );
  }
  // A market that failed keeps a row that names it (GLOBAL-08)
  const failedRows =
    !hasListError && retryFailedReserves
      ? markets
          .filter((entry) => entry.reservesUnavailable)
          .map(({ market }) => (
            <EarnDesktopLoanFailedRow
              key={buildBorrowMarketKey(market)}
              market={market}
              isWide={false}
              onRetry={retryFailedReserves}
            />
          ))
      : [];
  const hasVisiblePairs = preview.length > 0;
  const hasFailure = Boolean(error || failedRows.length);
  if (
    !hasFailure &&
    (!isMarketsLoaded || !isStableListIn) &&
    !hasVisiblePairs
  ) {
    return <PreviewSkeleton />;
  }
  // No market answered with a pair: the section leaves rather than stays
  // empty
  if (!hasFailure && !hasVisiblePairs) {
    return null;
  }
  return (
    <YStack gap="$3">
      <EarnPhoneSectionTitle
        title={intl.formatMessage({ id: ETranslations.earn_loans__action })}
        testID="earn-phone-loans-title"
        onPress={onOpenAll}
        trailing={
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {earnCopy.loanNetApyHeader(`${EARN_DESKTOP_LOAN_LTV * 100}%`)}
          </SizableText>
        }
      />
      {hasVisiblePairs || !error ? (
        <YStack gap={EARN_LIST_ROW_GAP}>
          {/* What failed and its Retry lead the rows that did load */}
          {error ? <YStack px="$pagePadding">{error}</YStack> : null}
          {failedRows}
          {preview.map((pair) => (
            <EarnDesktopLoanPairRow
              key={pair.key}
              pair={pair}
              isWide={false}
              // The home's other sections' rows end in their figure
              hidesChevron
              onOpenPair={onOpenPair}
            />
          ))}
        </YStack>
      ) : (
        // A section that failed keeps its title and its rows' shapes
        <YStack gap={EARN_LIST_ROW_GAP}>
          {failedRows}
          <EarnDesktopLoansGhostFrame
            isWide={false}
            hidesChevron
            testID="earn-phone-loans-failed"
          >
            {error}
          </EarnDesktopLoansGhostFrame>
        </YStack>
      )}
    </YStack>
  );
}

export const EarnPhoneLoansPreview = memo(BasicEarnPhoneLoansPreview);
