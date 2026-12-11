import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  ScrollView,
  SizableText,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { GuestUsageGuide } from './SubsidyGuest';
import { subsidyRecordsCopy } from './SubsidyRecords';

// The narrow page: one scrolling column. The wide page arranges the same
// blocks in DesktopSubsidyLayout, or in DesktopGuestLayout before sign-in.
export function MobileSubsidyLayout({
  signedIn,
  overview,
  benefitsTitle,
  benefitCards,
  recentRecords,
  hasMoreRecords,
  onViewAllRecords,
  faq,
}: {
  signedIn: boolean;
  // The summary once signed in, the sign-in prompt before.
  overview: ReactNode;
  benefitsTitle: string;
  benefitCards: ReactNode;
  // The records and the FAQ are shown once signed in; before that the usage
  // guide takes their place.
  recentRecords: ReactNode;
  hasMoreRecords: boolean;
  onViewAllRecords: () => void;
  faq: ReactNode;
}) {
  const intl = useIntl();
  const { bottom } = useSafeAreaInsets();
  return (
    <ScrollView flex={1} contentContainerStyle={{ paddingBottom: bottom }}>
      <YStack
        width="100%"
        maxWidth={960}
        alignSelf="center"
        px="$5"
        pt={signedIn ? '$2' : 0}
        pb="$5"
        gap="$6"
      >
        {overview}

        <YStack gap="$3">
          <SizableText size="$headingMd">{benefitsTitle}</SizableText>
          {benefitCards}
        </YStack>

        {signedIn ? (
          <YStack gap="$3">
            <XStack alignItems="center" justifyContent="space-between" gap="$3">
              <SizableText size="$headingMd">
                {intl.formatMessage({ id: subsidyRecordsCopy.title })}
              </SizableText>
              {hasMoreRecords ? (
                <Button
                  testID="subsidy-view-all-records"
                  childrenAsText={false}
                  variant="tertiary"
                  size="small"
                  ml="$0"
                  mr="$-1.5"
                  my="$0"
                  px="$0"
                  py="$0"
                  borderWidth={0}
                  hitSlop={12}
                  hoverStyle={{ bg: '$transparent', opacity: 0.8 }}
                  pressStyle={{ bg: '$transparent', opacity: 0.6 }}
                  onPress={onViewAllRecords}
                >
                  <XStack alignItems="center" gap="$1">
                    <SizableText size="$bodySm" color="$textDisabled">
                      {intl.formatMessage({
                        id: ETranslations.global_view_more,
                      })}
                    </SizableText>
                    <Icon
                      name="ChevronRightSmallOutline"
                      size="$4"
                      color="$iconDisabled"
                    />
                  </XStack>
                </Button>
              ) : null}
            </XStack>
            {recentRecords}
          </YStack>
        ) : null}

        {signedIn ? (
          <YStack gap="$2">
            <SizableText size="$headingMd">
              {intl.formatMessage({ id: ETranslations.global_faqs })}
            </SizableText>
            {faq}
          </YStack>
        ) : (
          <GuestUsageGuide />
        )}
      </YStack>
    </ScrollView>
  );
}
