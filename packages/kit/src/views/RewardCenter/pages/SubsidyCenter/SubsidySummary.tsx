import { useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  NumberSizeableText,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SubsidySummaryIssue } from './SubsidyRecords';
import { formatSubsidyCount } from './subsidyRecordUtils';

import type { ISubsidySummaryView } from './subsidyRecordUtils';
import type { ISubsidyQuery } from './useSubsidyRecords';

export const summaryCopy = {
  totalLabel: ETranslations.subsidy_total__title,
  gaSettledLabel: ETranslations.subsidy_transaction_count__title,
  tronAcceptedLabel: ETranslations.subsidy_energy_count__title,
};

// The summary view maps a null sponsor cost to zero while keeping a missing
// response unknown.
export function SubsidyTotalAmount({
  query,
  ...textProps
}: {
  query: ISubsidyQuery<ISubsidySummaryView>;
} & Omit<ISizableTextProps, 'children'>) {
  if (query.isLoading) {
    // An invisible copy of the amount holds the exact line box of the final
    // text, so the placeholder and the value occupy the same height.
    return (
      <Stack>
        <SizableText {...textProps} opacity={0} aria-hidden>
          --
        </SizableText>
        <Stack
          position="absolute"
          top={0}
          bottom={0}
          left={0}
          right={0}
          justifyContent="center"
          alignItems={
            textProps.textAlign === 'center' ? 'center' : 'flex-start'
          }
        >
          <Skeleton width={96} height="$6" />
        </Stack>
      </Stack>
    );
  }
  const amount = query.data?.sponsorCostUsd;
  if (!amount) {
    return <SizableText {...textProps}>--</SizableText>;
  }
  return (
    <NumberSizeableText
      {...textProps}
      formatter="value"
      formatterOptions={{ currency: '$' }}
    >
      {amount}
    </NumberSizeableText>
  );
}

// Settled Gas Account sponsorships and accepted TRON energy requests are
// counted separately: the server does not merge them into one number.
export function SubsidySummaryStats({
  query,
  compact = false,
}: {
  query: ISubsidyQuery<ISubsidySummaryView>;
  // Plain rows for the desktop sidebar, where the two-cell card would push
  // the panel links below the fold of the fixed-height modal.
  compact?: boolean;
}) {
  const intl = useIntl();
  const summaryStats = [
    {
      label: intl.formatMessage({ id: summaryCopy.gaSettledLabel }),
      value: formatSubsidyCount(query.data?.gaSettledCount),
    },
    {
      label: intl.formatMessage({ id: summaryCopy.tronAcceptedLabel }),
      value: formatSubsidyCount(query.data?.tronAcceptedCount),
    },
  ];
  const { width, fontScale } = useWindowDimensions();
  // Start from the width the card will be laid out at (the page's 20px
  // gutters) so the first frame already picks the right arrangement.
  const [containerWidth, setContainerWidth] = useState(width - 40);
  const stacked = containerWidth < 320 || fontScale > 1.3;

  if (query.isError) {
    return <SubsidySummaryIssue compact={compact} query={query} />;
  }
  // Totals that could not be refreshed stay on screen, with a one-row retry
  // under them.
  const refreshIssue = <SubsidySummaryIssue compact query={query} />;

  if (compact) {
    return (
      <YStack mt="$2" gap="$1" testID="subsidy-summary-stats">
        {summaryStats.map(({ label, value }) => (
          <XStack key={label} alignItems="center" gap="$3">
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              flex={1}
              minWidth={0}
              numberOfLines={1}
            >
              {label}
            </SizableText>
            <SizableText size="$bodySmMedium" flexShrink={0}>
              {value}
            </SizableText>
          </XStack>
        ))}
        {refreshIssue}
      </YStack>
    );
  }

  return (
    <>
      <Stack
        flexDirection={stacked ? 'column' : 'row'}
        mt="$2"
        bg="$bgSubdued"
        borderRadius="$6"
        borderCurve="continuous"
        overflow="hidden"
        onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)}
      >
        {summaryStats.map(({ label, value }, index) => (
          <Stack
            key={label}
            flex={stacked ? undefined : 1}
            minWidth={0}
            flexDirection={stacked ? 'row' : 'column'}
            alignItems={stacked ? 'center' : 'stretch'}
            gap={stacked ? '$4' : '$1'}
            p="$4"
            borderLeftWidth={!stacked && index === 1 ? 1 : 0}
            borderLeftColor="$bgApp"
            borderTopWidth={stacked && index === 1 ? 1 : 0}
            borderTopColor="$bgApp"
          >
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              textAlign={stacked ? 'left' : 'center'}
              flex={1}
              minWidth={0}
            >
              {label}
            </SizableText>
            <SizableText
              size="$headingMd"
              textAlign={stacked ? 'right' : 'center'}
              flexShrink={0}
            >
              {value}
            </SizableText>
          </Stack>
        ))}
      </Stack>
      {refreshIssue}
    </>
  );
}

// The narrow page's summary: the total centered above its label, then the
// counts. The wide page hands the same total and counts to its sidebar.
export function SubsidySummaryHero({
  query,
  totalLabel,
  summary,
}: {
  query: ISubsidyQuery<ISubsidySummaryView>;
  totalLabel: string;
  summary: ReactNode;
}) {
  return (
    <YStack gap="$2">
      <YStack alignItems="center" gap="$2" pt="$2">
        <SubsidyTotalAmount
          query={query}
          size="$heading4xl"
          fontSize={40}
          lineHeight={48}
          textAlign="center"
        />
        <SizableText
          size="$bodyXs"
          color="$textDisabled"
          letterSpacing={1.2}
          textAlign="center"
        >
          {totalLabel}
        </SizableText>
      </YStack>
      {summary}
    </YStack>
  );
}
