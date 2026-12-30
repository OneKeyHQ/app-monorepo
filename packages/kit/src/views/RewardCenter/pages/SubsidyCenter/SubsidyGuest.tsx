import { useIntl } from 'react-intl';

import {
  Button,
  Divider,
  IconButton,
  Page,
  Popover,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IPageNavigationProp } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IModalRewardCenterParamList,
  ISubsidyBenefit,
} from '@onekeyhq/shared/src/routes';
import { EModalRewardCenterRoutes } from '@onekeyhq/shared/src/routes';

import { MultichainBenefitCard, TronBenefitCard } from './BenefitCard';
import { EnergyArtwork } from './EnergyArtwork';

type ISignIn = () => void | Promise<void>;

const usageSteps = [
  {
    title: ETranslations.sign_in_to_onekey_id__title,
    description: ETranslations.subsidy_guide_signin__desc,
  },
  {
    title: ETranslations.subsidy_guide_claim__title,
    description: ETranslations.subsidy_guide_claim__desc,
  },
  {
    title: ETranslations.subsidy_guide_transact__title,
    description: ETranslations.subsidy_guide_transact__desc,
  },
];

export function TronGuestDetails() {
  const intl = useIntl();
  return (
    <YStack gap="$5">
      <YStack gap="$3">
        <SizableText size="$headingSm">
          {intl.formatMessage({ id: ETranslations.subsidy_daily_claim__title })}
        </SizableText>
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.subsidy_daily_reset__desc })}
        </SizableText>
      </YStack>
      <YStack gap="$3">
        <SizableText size="$headingSm">
          {intl.formatMessage({
            id: ETranslations.subsidy_instructions__title,
          })}
        </SizableText>
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.subsidy_faq_claim__desc })}
        </SizableText>
      </YStack>
    </YStack>
  );
}

export function GuestUsageGuide() {
  const intl = useIntl();
  return (
    <YStack gap="$4">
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
                  bg="$bgAccent"
                  alignItems="center"
                  justifyContent="center"
                >
                  <SizableText size="$bodyXsMedium" color="$textInverse">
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
                pb={index < usageSteps.length - 1 ? '$5' : '$0'}
              >
                <SizableText
                  size="$bodySm"
                  lineHeight={20}
                  color="$textSubdued"
                >
                  {intl.formatMessage({
                    id: step.description,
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

function SignInButton({ onSignIn }: { onSignIn: ISignIn }) {
  const intl = useIntl();
  return (
    <Button
      testID="subsidy-login"
      variant="accent"
      size="large"
      onPress={() => onSignIn()}
    >
      {intl.formatMessage({
        id: ETranslations.sign_in_to_onekey_id__title,
      })}
    </Button>
  );
}

export function GuestSignInFooter({ onSignIn }: { onSignIn: ISignIn }) {
  return (
    <Page.Footer>
      <Stack px="$5" pt="$2" pb="$5">
        <SignInButton onSignIn={onSignIn} />
      </Stack>
    </Page.Footer>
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

const guestSteps = [
  ETranslations.sign_in_to_onekey_id__title,
  ETranslations.subsidy_guide_claim_short__desc,
  ETranslations.subsidy_guide_transact_short__desc,
];

function DesktopGuestGuide() {
  const intl = useIntl();
  return (
    <YStack p="$4" gap="$3">
      <SizableText size="$headingSm">
        {intl.formatMessage({ id: ETranslations.subsidy_guide__title })}
      </SizableText>
      {guestSteps.map((id, index) => (
        <XStack key={id} alignItems="flex-start" gap="$2.5">
          <Stack
            width="$5"
            height="$5"
            alignItems="center"
            justifyContent="center"
            borderRadius="$full"
            bg="$bgSuccessSubdued"
          >
            <SizableText size="$bodyXsMedium" color="$textSuccess">
              {index + 1}
            </SizableText>
          </Stack>
          <SizableText flex={1} size="$bodyMd">
            {intl.formatMessage({ id })}
          </SizableText>
        </XStack>
      ))}
    </YStack>
  );
}

export function DesktopGuestGuideButton() {
  const intl = useIntl();
  const guideTitle = intl.formatMessage({
    id: ETranslations.subsidy_guide__title,
  });
  return (
    <Popover
      title={guideTitle}
      placement="bottom"
      floatingPanelProps={{ w: 340 }}
      renderTrigger={
        <IconButton
          testID="subsidy-guide"
          aria-label={guideTitle}
          icon="InfoCircleOutline"
          iconColor="$iconSubdued"
          iconSize="$6"
          variant="tertiary"
        />
      }
      renderContent={DesktopGuestGuide}
    />
  );
}

export function DesktopGuestLayout({
  onSignedIn,
}: {
  onSignedIn: (benefit: ISubsidyBenefit) => void;
}) {
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalRewardCenterParamList>>();
  const openDetails = (benefit: ISubsidyBenefit) => {
    navigation.push(EModalRewardCenterRoutes.SubsidyBenefitDetails, {
      benefit,
      onSignedIn,
    });
  };
  return (
    <YStack
      testID="subsidy-desktop-guest"
      flexGrow={1}
      px="$5"
      justifyContent="center"
      gap="$2"
    >
      <Stack
        alignSelf="center"
        width={240}
        height={240}
        my="$-6"
        pointerEvents="none"
      >
        <EnergyArtwork />
      </Stack>
      <YStack>
        <TronBenefitCard
          wide
          signedIn={false}
          onPress={() => openDetails('tron')}
        />
        <Divider />
        <MultichainBenefitCard
          wide
          signedIn={false}
          onPress={() => openDetails('multichain')}
        />
      </YStack>
    </YStack>
  );
}
