import { Suspense, useCallback, useContext, useState } from 'react';
import type { ReactNode } from 'react';

import { NavigationContext } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { SizableText, Spinner, YStack, useMedia } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import BootRecovery from '@onekeyhq/shared/src/modules/BootRecovery';
import { useIOSBootRecoveryMainUILayout } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import type { IBootRecoveryFocusNavigation } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EOnboardingPagesV2 } from '@onekeyhq/shared/src/routes/onboardingv2';
import type { IOnboardingParamListV2 } from '@onekeyhq/shared/src/routes/onboardingv2';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { useKeylessWallet } from '../../../components/KeylessWallet/useKeylessWallet';
import PasswordSetupContainer from '../../../components/Password/container/PasswordSetupContainer';
import PasswordVerifyContainer from '../../../components/Password/container/PasswordVerifyContainer';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useAppRoute } from '../../../hooks/useAppRoute';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import {
  OnboardingHeading,
  OnboardingIconBadge,
  OnboardingPage,
  OnboardingSidebar,
} from '../components/Layout';
import { OnboardingTestIDs } from '../testIDs';

function PasscodeFormBootRecoverySurface({
  children,
}: {
  children: ReactNode;
}) {
  const navigation = useContext(NavigationContext) as
    | IBootRecoveryFocusNavigation
    | undefined;
  const isIOSBootRecoveryAvailable =
    platformEnv.isNativeIOS === true &&
    BootRecovery.isIOSLifecycleCoordinatorAvailable();
  const handleBootRecoveryLayout = useIOSBootRecoveryMainUILayout({
    source: 'BasicPage',
    enabled: isIOSBootRecoveryAvailable && Boolean(navigation),
    navigation,
  });

  if (!handleBootRecoveryLayout) {
    return <>{children}</>;
  }

  return (
    <YStack collapsable={false} onLayout={handleBootRecoveryLayout}>
      {children}
    </YStack>
  );
}

function PasscodeFormView() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  // The numeric passcode setup runs two steps inside one page, so the heading
  // has to follow along instead of reading "Set passcode" on both.
  const [passcodeStep, setPasscodeStep] = useState<'create' | 'confirm'>(
    'create',
  );
  const { result: isPasswordSet } = usePromiseResult(async () => {
    return backgroundApiProxy.servicePassword.checkPasswordSet();
  }, []);
  const { finalizeKeylessWalletV2 } = useKeylessWallet();
  const route = useAppRoute<
    IOnboardingParamListV2,
    EOnboardingPagesV2.CreatePasscode
  >();

  const handlePasscodeConfirm = useCallback(
    async (_passcode: string) => {
      const mnemonic = route?.params?.mnemonic;
      if (mnemonic) {
        navigation.push(EOnboardingPagesV2.FinalizeWalletSetup, {
          mnemonic,
          isWalletBackedUp: route?.params?.isWalletBackedUp ?? false,
        });
        defaultLogger.account.wallet.onboard({ onboardMethod: 'createWallet' });
        return;
      }
      await finalizeKeylessWalletV2({ action: route?.params?.action });
    },
    [
      finalizeKeylessWalletV2,
      navigation,
      route?.params?.action,
      route?.params?.mnemonic,
      route?.params?.isWalletBackedUp,
    ],
  );

  if (isPasswordSet === undefined) {
    return <Spinner size="large" />;
  }
  let formView = null;
  if (isPasswordSet) {
    formView = (
      <Suspense fallback={<Spinner size="large" />}>
        <PasscodeFormBootRecoverySurface key="verify">
          <PasswordVerifyContainer
            pageMode
            onVerifyRes={handlePasscodeConfirm}
          />
        </PasscodeFormBootRecoverySurface>
      </Suspense>
    );
  } else {
    formView = (
      <Suspense fallback={<Spinner size="large" />}>
        <PasscodeFormBootRecoverySurface key="setup">
          <PasswordSetupContainer
            pageMode
            onSetupRes={handlePasscodeConfirm}
            onStepChange={setPasscodeStep}
          />
        </PasscodeFormBootRecoverySurface>
      </Suspense>
    );
  }
  const isConfirmStep = isPasswordSet || passcodeStep === 'confirm';
  return (
    <>
      <YStack gap="$2">
        <OnboardingHeading>
          {isConfirmStep
            ? intl.formatMessage({
                id: ETranslations.confirm_unlock_passcode__title,
              })
            : intl.formatMessage({
                id: ETranslations.set_unlock_passcode__title,
              })}
        </OnboardingHeading>
        {!isPasswordSet ? (
          <SizableText size="$bodyLg" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.create_passcode_desc })}
          </SizableText>
        ) : null}
      </YStack>
      {formView}
    </>
  );
}

function CreatePasscodePage() {
  const { gtMd } = useMedia();
  const intl = useIntl();
  return (
    <OnboardingPage
      reportIOSBootRecoveryReady={false}
      testID={OnboardingTestIDs.createPasscodePage}
      contentContainerProps={{
        $gtMd: { minHeight: 600, flexDirection: 'row' },
      }}
    >
      <YStack
        w="100%"
        $md={{ flex: 1 }}
        $gtMd={{ flexDirection: 'row', alignSelf: 'flex-start' }}
      >
        <YStack flex={1} gap="$10">
          <PasscodeFormView />
        </YStack>
        {gtMd ? (
          <OnboardingSidebar>
            <OnboardingIconBadge icon="LockSolid" />
            <YStack gap="$4">
              <SizableText size="$bodyLg">
                {intl.formatMessage({
                  id: ETranslations.onboarding_passcode_tip,
                })}
              </SizableText>
            </YStack>
          </OnboardingSidebar>
        ) : null}
      </YStack>
    </OnboardingPage>
  );
}

function CreatePasscodePageWithContext() {
  return (
    <AccountSelectorProviderMirror
      enabledNum={[0]}
      config={{
        sceneName: EAccountSelectorSceneName.home,
      }}
    >
      <CreatePasscodePage />
    </AccountSelectorProviderMirror>
  );
}

export { CreatePasscodePageWithContext as default };
