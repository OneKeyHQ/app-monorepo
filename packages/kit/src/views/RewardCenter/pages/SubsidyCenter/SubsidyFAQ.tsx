import { useIntl } from 'react-intl';

import { Accordion, Icon, SizableText, Stack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

const subsidyFAQs = [
  {
    question: ETranslations.subsidy_faq_claim__title,
    answer: ETranslations.subsidy_faq_claim__desc,
  },
  {
    question: ETranslations.subsidy_faq_unavailable__title,
    answer: ETranslations.subsidy_faq_unavailable__desc,
  },
  {
    question: ETranslations.subsidy_faq_multichain__title,
    answer: ETranslations.subsidy_faq_multichain__desc,
  },
  {
    question: ETranslations.subsidy_faq_fees__title,
    answer: ETranslations.subsidy_faq_fees__desc,
  },
];

export function SubsidyFAQ({
  alignChevronToEdge,
}: {
  alignChevronToEdge: boolean;
}) {
  const intl = useIntl();
  return (
    <Accordion type="single" collapsible>
      {subsidyFAQs.map(({ question, answer }) => (
        <Accordion.Item key={question} value={question}>
          <Accordion.Trigger
            unstyled
            group
            cursor="pointer"
            flexDirection="row"
            alignItems="center"
            gap="$3"
            minHeight="$11"
            borderWidth={0}
            borderRadius="$3"
            mx="$-2"
            px="$2"
            py="$2"
            bg="$transparent"
            hoverStyle={{ bg: '$bgSubdued' }}
            pressStyle={{ bg: '$bgActive' }}
            focusVisibleStyle={{
              outlineWidth: 2,
              outlineStyle: 'solid',
              outlineColor: '$focusRing',
            }}
          >
            {({ open }: { open: boolean }) => (
              <>
                <SizableText
                  flex={1}
                  minWidth={0}
                  textAlign="left"
                  size={open ? '$bodyMdMedium' : '$bodyMd'}
                  color="$text"
                >
                  {intl.formatMessage({ id: question })}
                </SizableText>
                <Stack
                  flexShrink={0}
                  mr={alignChevronToEdge ? '$-1' : undefined}
                  transition="quick"
                  rotate={open ? '-180deg' : '0deg'}
                >
                  <Icon
                    name="ChevronDownSmallOutline"
                    size="$4"
                    color={open ? '$iconActive' : '$iconSubdued'}
                    $group-hover={{ color: '$iconHover' }}
                  />
                </Stack>
              </>
            )}
          </Accordion.Trigger>
          <Accordion.HeightAnimator transition="quick" overflow="hidden">
            <Accordion.Content unstyled pt="$1" pb="$3" pr="$6">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({ id: answer })}
              </SizableText>
            </Accordion.Content>
          </Accordion.HeightAnimator>
        </Accordion.Item>
      ))}
    </Accordion>
  );
}
