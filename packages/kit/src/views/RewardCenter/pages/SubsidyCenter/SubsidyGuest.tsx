import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  ScrollView,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IButtonProps } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { desktopSubsidySidebarWidth } from './DesktopSubsidyLayout';
import { EnergyArtwork } from './EnergyArtwork';

type ISignIn = () => void | Promise<void>;

const usageSteps = [
  {
    title: ETranslations.sign_in_to_onekey_id__title,
    shortDescription: ETranslations.subsidy_guide_signin_short__desc,
    description: ETranslations.subsidy_guide_signin__desc,
  },
  {
    title: ETranslations.subsidy_guide_claim__title,
    shortDescription: ETranslations.subsidy_guide_claim_short__desc,
    description: ETranslations.subsidy_guide_claim__desc,
  },
  {
    title: ETranslations.subsidy_guide_transact__title,
    shortDescription: ETranslations.subsidy_guide_transact_short__desc,
    description: ETranslations.subsidy_guide_transact__desc,
  },
];

export function GuestUsageGuide({ compact = false }: { compact?: boolean }) {
  const intl = useIntl();
  const stepSpacing = compact ? '$3' : '$5';
  return (
    <YStack gap={compact ? '$5' : '$4'}>
      <SizableText size="$headingMd">
        {intl.formatMessage({ id: ETranslations.subsidy_guide__title })}
      </SizableText>
      <YStack>
        {usageSteps.map((step, index) => (
          <YStack key={step.title}>
            <XStack gap="$3" alignItems="center">
              <Stack width="$6" alignItems="center" flexShrink={0}>
                <Stack
                  width={18}
                  height={18}
                  borderRadius="$full"
                  bg={compact ? '$bgStrong' : '$bgAccent'}
                  alignItems="center"
                  justifyContent="center"
                >
                  <SizableText
                    size="$bodyXsMedium"
                    color={compact ? '$text' : '$textInverse'}
                  >
                    {index + 1}
                  </SizableText>
                </Stack>
              </Stack>
              <SizableText size="$bodyMdMedium" color="$text" flex={1}>
                {intl.formatMessage({ id: step.title })}
              </SizableText>
            </XStack>
            <XStack gap="$3" alignItems="stretch">
              <YStack width="$6" alignItems="center" flexShrink={0}>
                {index < usageSteps.length - 1 ? (
                  <Stack width={1} flex={1} bg="$borderSubdued" my="$1" />
                ) : null}
              </YStack>
              <YStack
                flex={1}
                minWidth={0}
                pt="$1"
                pb={index < usageSteps.length - 1 ? stepSpacing : '$0'}
              >
                <SizableText
                  size="$bodySm"
                  lineHeight={20}
                  color="$textSubdued"
                >
                  {intl.formatMessage({
                    id: compact ? step.shortDescription : step.description,
                  })}
                </SizableText>
              </YStack>
            </XStack>
          </YStack>
        ))}
      </YStack>
    </YStack>
  );
}

function SignInButton({
  onSignIn,
  ...sizeProps
}: { onSignIn: ISignIn } & Pick<IButtonProps, 'width' | 'maxWidth'>) {
  const intl = useIntl();
  return (
    <Button
      testID="subsidy-login"
      variant="accent"
      size="large"
      {...sizeProps}
      onPress={() => onSignIn()}
    >
      {intl.formatMessage({
        id: ETranslations.sign_in_to_onekey_id__title,
      })}
    </Button>
  );
}

// The narrow page's sign-in prompt: the artwork overlaps the top of the card.
export function GuestSignInCard({ onSignIn }: { onSignIn: ISignIn }) {
  const intl = useIntl();
  return (
    <YStack>
      <Stack
        alignSelf="center"
        width={240}
        height={240}
        mt={-24}
        mb={-116}
        zIndex={1}
        pointerEvents="none"
        $gtMd={{ width: 280, height: 280, mt: -28, mb: -136 }}
      >
        <EnergyArtwork />
      </Stack>
      <YStack
        bg="$bgSubdued"
        borderRadius="$6"
        borderCurve="continuous"
        p="$4"
        pt={96}
        gap="$5"
        $gtMd={{ pt: 112 }}
      >
        <SizableText size="$bodyLgMedium" textAlign="center" py="$2">
          {intl.formatMessage({
            id: ETranslations.subsidy_signin_benefit__title,
          })}
        </SizableText>
        <SignInButton onSignIn={onSignIn} />
      </YStack>
    </YStack>
  );
}

// The wide page before sign-in: the sign-in prompt takes the sidebar's place,
// next to the benefits and the short guide.
export function DesktopGuestLayout({
  benefitsTitle,
  benefitCards,
  onSignIn,
}: {
  benefitsTitle: string;
  benefitCards: ReactNode;
  onSignIn: ISignIn;
}) {
  const intl = useIntl();
  return (
    <ScrollView
      flex={1}
      contentContainerStyle={{ flexGrow: 1 }}
      testID="subsidy-desktop-guest"
    >
      <XStack
        flexGrow={1}
        px="$6"
        pt="$2"
        pb="$6"
        gap="$6"
        alignItems="stretch"
      >
        <YStack
          width={desktopSubsidySidebarWidth}
          borderRadius="$5"
          bg="$bgSubdued"
          p="$5"
          gap="$4"
          alignItems="center"
          justifyContent="center"
        >
          {/* Discount the PNG's transparent padding when centering the login content. */}
          <Stack
            width="100%"
            maxWidth={248}
            aspectRatio={1}
            y={-20}
            mt="$-11"
            mb="$-8"
            pointerEvents="none"
          >
            <EnergyArtwork />
          </Stack>
          <SizableText size="$headingMd" textAlign="center">
            {intl.formatMessage({
              id: ETranslations.subsidy_signin_benefit__title,
            })}
          </SizableText>
          <SignInButton width="100%" maxWidth={216} onSignIn={onSignIn} />
        </YStack>
        <YStack flex={1} minWidth={0} gap="$6">
          <YStack gap="$3">
            <SizableText size="$headingMd">{benefitsTitle}</SizableText>
            <YStack gap="$3">{benefitCards}</YStack>
          </YStack>
          <GuestUsageGuide compact />
        </YStack>
      </XStack>
    </ScrollView>
  );
}
