import { useIntl } from 'react-intl';

import { SizableText, Skeleton, XStack, YStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useIsEarnDesktopDesign } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { FAQAccordion } from '@onekeyhq/kit/src/views/Staking/components/FAQAccordion';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { DetailsSectionContainer } from './DetailsSectionContainer';

function FAQPanelSkeleton() {
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  return (
    <YStack>
      {Array.from({ length: 4 }).map((_, index) => (
        <XStack key={index} py={isEarnDesktopDesign ? '$4' : '$5'}>
          <Skeleton width="100%" height={24} borderRadius="$2" />
        </XStack>
      ))}
    </YStack>
  );
}

export function BorrowFAQSection({
  networkId,
  provider,
  marketAddress,
  reserveAddress,
}: {
  networkId: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
}) {
  const intl = useIntl();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const { result: faqData, isLoading } = usePromiseResult(
    async () => {
      if (
        !networkId ||
        !provider ||
        !marketAddress ||
        reserveAddress === undefined
      ) {
        return undefined;
      }
      return backgroundApiProxy.serviceStaking.getBorrowFaqList({
        networkId,
        provider,
        marketAddress,
        reserveAddress,
      });
    },
    [networkId, provider, marketAddress, reserveAddress],
    { watchLoading: true, revalidateOnFocus: true },
  );

  const faqList = faqData?.list;
  const hasFaqList = Boolean(faqList?.length);

  if (!isLoading && !hasFaqList) {
    return null;
  }

  return (
    <DetailsSectionContainer
      title={intl.formatMessage({ id: ETranslations.global_faqs })}
      titleTextProps={{
        size: isEarnDesktopDesign ? '$headingXl' : '$headingLg',
        color: '$text',
      }}
      showDivider={false}
    >
      {/* The first question's own 16 px are part of the section's gap */}
      <YStack mt={isEarnDesktopDesign ? '$-4' : undefined}>
        {isLoading && !hasFaqList ? (
          <FAQPanelSkeleton />
        ) : (
          <FAQAccordion
            items={faqList}
            highlightsRows
            getQuestion={(item) => item.question}
            renderContent={(item) => (
              <SizableText
                size="$bodyLg"
                color="$textSubdued"
                whiteSpace="pre-line"
              >
                {item.answer}
              </SizableText>
            )}
          />
        )}
      </YStack>
    </DetailsSectionContainer>
  );
}
