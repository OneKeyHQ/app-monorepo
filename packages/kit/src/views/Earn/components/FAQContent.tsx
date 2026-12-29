import { memo } from 'react';

import { isEmpty } from 'lodash';

import { SizableText, Skeleton, YStack } from '@onekeyhq/components';

import { FAQAccordion } from '../../Staking/components/FAQAccordion';
import { EarnTestIDs } from '../testIDs';

function FAQPanelSkeleton() {
  return (
    <YStack gap="$4">
      <Skeleton width={80} height={24} borderRadius="$2" />
      <YStack gap="$2">
        {Array.from({ length: 4 }).map((_, index) => (
          <YStack key={index} gap="$2">
            <Skeleton width="100%" height={32} borderRadius="$2" />
          </YStack>
        ))}
      </YStack>
    </YStack>
  );
}

function BaseFAQContent({
  faqList,
  isLoading = false,
}: {
  faqList?: Array<{ question: string; answer: string }>;
  isLoading?: boolean;
}) {
  if (isLoading && isEmpty(faqList)) {
    return <FAQPanelSkeleton />;
  }

  if (!faqList?.length) {
    return null;
  }

  return (
    <YStack testID={EarnTestIDs.faqSection} pb="$8">
      <FAQAccordion
        items={faqList}
        getItemKey={(item) => item.question}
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
    </YStack>
  );
}

export const FAQContent = memo(BaseFAQContent);
