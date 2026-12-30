import { useCallback, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import type { IKeyOfIcons } from '@onekeyhq/components';
import {
  Icon,
  SizableText,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IOnboardingParamListV2 } from '@onekeyhq/shared/src/routes';
import { EOnboardingPagesV2 } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { useKeylessWalletCreationIsEnabled } from '../../../components/KeylessWallet/useKeylessWallet';
import useAppNavigation from '../../../hooks/useAppNavigation';
import {
  OnboardingHeading,
  OnboardingIconBadge,
  OnboardingIconButton,
  OnboardingOrDivider,
  OnboardingPage,
  OnboardingSidebar,
} from '../components/Layout';
import { useAutoStartKeylessProvider } from '../hooks/useAutoStartKeylessProvider';
import { useKeylessLocalExistenceLogin } from '../hooks/useKeylessLocalExistenceLogin';
import { OnboardingTestIDs } from '../testIDs';

import { KeylessOnboardingDebugPanel } from './KeylessOnboardingDebugPanel';

import type { RouteProp } from '@react-navigation/core';

const bullets: ReadonlyArray<{
  icon: IKeyOfIcons;
  titleId: ETranslations;
  descriptionId: ETranslations;
}> = [
  {
    icon: 'LightningOutline',
    titleId: ETranslations.onboarding_benefit_setup_title,
    descriptionId: ETranslations.onboarding_benefit_setup_description,
  },
  {
    icon: 'CubeOutline',
    titleId: ETranslations.onboarding_benefit_security_title,
    descriptionId: ETranslations.onboarding_benefit_security_description,
  },
  {
    icon: 'RenewOutline',
    titleId: ETranslations.onboarding_benefit_recovery_title,
    descriptionId: ETranslations.onboarding_benefit_recovery_description,
  },
];

function getSeedPhraseSidebarCopy(locale?: string): {
  tagline: string;
  bullets: ReadonlyArray<{
    icon: IKeyOfIcons;
    title: string;
    description: string;
  }>;
} {
  const isZh = (locale || '').toLowerCase().startsWith('zh');
  if (isZh) {
    return {
      tagline: '创建由助记词保护的自托管钱包',
      bullets: [
        {
          icon: 'LightningOutline',
          title: '完全自托管',
          description: '由你独自掌握助记词，完全掌控钱包与链上资产',
        },
        {
          icon: 'CubeOutline',
          title: '本地加密保护',
          description: '助记词仅在本地设备加密存储，不会上传至服务器',
        },
        {
          icon: 'RenewOutline',
          title: '随时通用恢复',
          description: '可在 OneKey 或任意兼容钱包中通过助记词随时恢复',
        },
      ],
    };
  }
  return {
    tagline: 'Create a self-custody wallet secured by a recovery phrase',
    bullets: [
      {
        icon: 'LightningOutline',
        title: 'Full self-custody',
        description:
          'You hold the recovery phrase and have full control over your assets',
      },
      {
        icon: 'CubeOutline',
        title: 'Local security',
        description:
          'Your recovery phrase is encrypted locally and never leaves your device',
      },
      {
        icon: 'RenewOutline',
        title: 'Universal recovery',
        description:
          'Restore access anytime in OneKey or any compatible wallet',
      },
    ],
  };
}

function CreateNewWallet() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const route =
    useRoute<
      RouteProp<IOnboardingParamListV2, EOnboardingPagesV2.CreateNewWallet>
    >();

  const autoLoginKeylessProvider = route?.params?.autoLoginKeylessProvider;
  const autoConnectNonce = route?.params?.autoConnectNonce;
  const isWebKeylessSidePanelMode = Boolean(
    route?.params?.fromExt && autoLoginKeylessProvider,
  );
  const isKeylessWalletEnabled = useKeylessWalletCreationIsEnabled();
  const [isResetMode, setIsResetMode] = useState(false);

  const {
    enableKeylessWalletLoading,
    loadingProvider,
    handleGoogleLogin,
    handleAppleLogin,
  } = useKeylessLocalExistenceLogin({
    autoLoginKeylessProvider,
    isResetMode,
    onResetModeChange: setIsResetMode,
  });

  const handleCreateSeedPhraseWallet = useCallback(async () => {
    const mnemonic = await backgroundApiProxy.serviceAccount.generateMnemonic();
    const encodedMnemonic =
      await backgroundApiProxy.servicePassword.encodeSensitiveText({
        text: mnemonic,
      });
    const hasCachedPassword =
      await backgroundApiProxy.servicePassword.hasCachedPassword();
    if (hasCachedPassword) {
      navigation.push(EOnboardingPagesV2.FinalizeWalletSetup, {
        mnemonic: encodedMnemonic,
        isWalletBackedUp: false,
      });
      defaultLogger.account.wallet.onboard({ onboardMethod: 'createWallet' });
      return;
    }
    navigation.push(EOnboardingPagesV2.CreatePasscode, {
      mnemonic: encodedMnemonic,
      isWalletBackedUp: false,
    });
  }, [navigation]);

  useAutoStartKeylessProvider({
    autoStartProvider: autoLoginKeylessProvider,
    autoStartTriggerKey: autoConnectNonce,
    enabled: isKeylessWalletEnabled && !enableKeylessWalletLoading,
    onGoogleLogin: handleGoogleLogin,
    onAppleLogin: handleAppleLogin,
  });

  const isGoogleLoading = loadingProvider === EOAuthSocialLoginProvider.Google;
  const isAppleLoading = loadingProvider === EOAuthSocialLoginProvider.Apple;
  // Disable both provider buttons whenever any keyless login/reset is in
  // flight. enableKeylessWalletLoading covers the create/restore path; reset
  // mode only sets loadingProvider, so include it here too.
  const isKeylessLoginInProgress =
    enableKeylessWalletLoading || loadingProvider !== null;

  const { md } = useMedia();
  const seedPhraseSidebarCopy = getSeedPhraseSidebarCopy(intl.locale);
  const sidebarTagline = isKeylessWalletEnabled
    ? intl.formatMessage({
        id: ETranslations.onboarding_keyless_tagline,
      })
    : seedPhraseSidebarCopy.tagline;
  const sidebarBullets = isKeylessWalletEnabled
    ? bullets.map((item) => ({
        key: item.titleId,
        icon: item.icon,
        title: intl.formatMessage({ id: item.titleId }),
        description: intl.formatMessage({ id: item.descriptionId }),
      }))
    : seedPhraseSidebarCopy.bullets.map((item) => ({
        key: item.title,
        icon: item.icon,
        title: item.title,
        description: item.description,
      }));

  const actions = (
    <YStack
      gap="$3"
      $md={{
        pt: '$3',
        pb: '$5',
      }}
      $gtMd={{
        flex: 1,
        pt: 88,
        gap: '$5',
      }}
    >
      {isKeylessWalletEnabled ? (
        <>
          <OnboardingIconButton
            testID={OnboardingTestIDs.googleSignInButton}
            variant="primary"
            icon="GoogleIllus"
            isLoading={isGoogleLoading}
            disabled={isKeylessLoginInProgress}
            onPress={handleGoogleLogin}
          >
            {intl.formatMessage(
              { id: ETranslations.continue_with_social_platform },
              { platform: 'Google' },
            )}
          </OnboardingIconButton>
          <OnboardingIconButton
            testID={OnboardingTestIDs.appleSignInButton}
            variant="primary"
            icon="AppleBrand"
            isLoading={isAppleLoading}
            disabled={isKeylessLoginInProgress}
            onPress={handleAppleLogin}
          >
            {intl.formatMessage(
              { id: ETranslations.continue_with_social_platform },
              { platform: 'Apple' },
            )}
          </OnboardingIconButton>
        </>
      ) : null}
      {isWebKeylessSidePanelMode ? null : (
        <>
          {!md && isKeylessWalletEnabled ? <OnboardingOrDivider /> : null}
          <OnboardingIconButton
            testID={OnboardingTestIDs.createNewWalletSeedPhraseBtn}
            variant={isKeylessWalletEnabled ? 'secondary' : 'primary'}
            icon="SecretPhraseOutline"
            onPress={handleCreateSeedPhraseWallet}
          >
            {intl.formatMessage({
              id: ETranslations.create_seed_phrase_wallet,
            })}
          </OnboardingIconButton>
        </>
      )}
      {isWebKeylessSidePanelMode || !isKeylessWalletEnabled ? null : (
        <KeylessOnboardingDebugPanel
          isResetMode={isResetMode}
          onResetModeChange={setIsResetMode}
        />
      )}
    </YStack>
  );

  // A phone-class window pins the actions under a scrolling page: a long
  // locale on a short screen used to push the last button off a fixed page.
  return (
    <OnboardingPage scrollable={md} footer={md ? actions : undefined}>
      <OnboardingHeading>
        {intl.formatMessage({
          id: ETranslations.onboarding_create_new_wallet,
        })}
      </OnboardingHeading>
      <YStack
        $md={{
          flex: 1,
        }}
        $gtMd={{
          flexDirection: 'row-reverse',
          mt: -40,
        }}
      >
        <OnboardingSidebar $md={{ pt: '$5', pb: '$5' }}>
          {md ? null : <OnboardingIconBadge icon="WalletCryptoSolid" />}
          <YStack gap="$6">
            <SizableText size="$headingMd">{sidebarTagline}</SizableText>
            {sidebarBullets.map((item) => (
              <XStack key={item.key} gap="$5" alignItems="flex-start">
                {md ? (
                  <Icon
                    name={item.icon}
                    color="$iconSubdued"
                    size="$6"
                    flexShrink={0}
                  />
                ) : null}
                <YStack flex={1} gap="$1">
                  <SizableText size="$bodyLgMedium">{item.title}</SizableText>
                  <SizableText size="$bodyLg" color="$textSubdued">
                    {item.description}
                  </SizableText>
                </YStack>
              </XStack>
            ))}
          </YStack>
        </OnboardingSidebar>
        {md ? null : actions}
      </YStack>
    </OnboardingPage>
  );
}

function CreateNewWalletWithContext() {
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{
        sceneName: EAccountSelectorSceneName.home,
      }}
    >
      <CreateNewWallet />
    </AccountSelectorProviderMirror>
  );
}

export default CreateNewWalletWithContext;
