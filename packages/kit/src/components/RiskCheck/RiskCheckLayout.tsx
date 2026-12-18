import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import { KYT_LEVEL_TEXT_COLOR } from '@onekeyhq/kit/src/utils/kytRiskLevelColorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { EKytRiskLevel } from '@onekeyhq/shared/types/kyt';

import {
  RiskCheckReportRow,
  isRiskReportUrlAllowed,
} from './RiskCheckReportRow';
import { CardRow } from './RiskCheckShared';

// Building blocks shared by the risk result pages (address risk check, receive
// screening), so both read the same way while each fills in its own content.

// What was checked, shown first so the user can tell which address or
// transfer the result is about.
export function RiskCheckSubject({
  avatar,
  title,
  subtitle,
  action,
  breakTitle,
}: {
  avatar: ReactNode;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  // Long unbroken strings such as addresses wrap at any character.
  breakTitle?: boolean;
}) {
  // Top-aligned: a long address wraps to several lines, and a centered
  // avatar would float between them.
  return (
    <XStack ai="flex-start" gap="$3">
      {avatar}
      <YStack flex={1} minWidth={0} gap="$0.5">
        <SizableText
          size="$bodyLgMedium"
          style={
            breakTitle && !platformEnv.isNative
              ? { wordBreak: 'break-all' }
              : undefined
          }
        >
          {title}
        </SizableText>
        {subtitle ? (
          <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
            {subtitle}
          </SizableText>
        ) : null}
      </YStack>
      {action ? (
        // Centered on the first title line.
        <XStack h="$6" ai="center">
          {action}
        </XStack>
      ) : null}
    </XStack>
  );
}

// The advice runs into the next sentence; CJK full-width punctuation already
// separates them, Latin text needs a space.
function withTrailingSpace(text: string) {
  return /[\u3002\uff01\uff1f]$/.test(text) ? text : `${text} `;
}

// Verdict: the level as a colored title, an optional description, and for
// risky results what to do about it (an emphasized lead plus a reason).
export function RiskCheckSummary({
  level,
  title,
  description,
  adviceLead,
  advice,
  children,
}: {
  level: EKytRiskLevel;
  title: string;
  description?: ReactNode;
  adviceLead?: string;
  advice?: string;
  children?: ReactNode;
}) {
  return (
    <YStack gap="$1">
      <SizableText
        size="$headingXl"
        color={KYT_LEVEL_TEXT_COLOR[level]}
        numberOfLines={2}
      >
        {title}
      </SizableText>
      {description ? (
        <SizableText size="$bodyMd" color="$textSubdued">
          {description}
        </SizableText>
      ) : null}
      {adviceLead || advice ? (
        <SizableText size="$bodyMd">
          {adviceLead ? (
            <SizableText size="$bodyMdMedium">
              {advice ? withTrailingSpace(adviceLead) : adviceLead}
            </SizableText>
          ) : null}
          {advice}
        </SizableText>
      ) : null}
      {children}
    </YStack>
  );
}

// Check time and the report link, the last card of a result page.
export function RiskCheckDetailsCard({
  checkedAt,
  reportUrl,
  reportTestID,
}: {
  checkedAt?: string;
  reportUrl?: string;
  reportTestID: string;
}) {
  const intl = useIntl();
  if (!checkedAt && !isRiskReportUrlAllowed(reportUrl)) {
    return null;
  }
  return (
    <YStack
      borderWidth={StyleSheet.hairlineWidth}
      borderColor="$borderSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      overflow="hidden"
    >
      {checkedAt ? (
        <CardRow
          label={intl.formatMessage({
            id: ETranslations.kyt_last_checked__title,
          })}
        >
          <SizableText
            size="$bodyMdMedium"
            textAlign="right"
            numberOfLines={1}
            flexShrink={1}
          >
            {checkedAt}
          </SizableText>
        </CardRow>
      ) : null}
      <RiskCheckReportRow
        reportUrl={reportUrl}
        testID={reportTestID}
        showDivider={Boolean(checkedAt)}
      />
    </YStack>
  );
}
