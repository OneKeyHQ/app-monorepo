import { useCallback, useRef } from 'react';

import { useNavigation } from '@react-navigation/core';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EOnboardingPagesV2 } from '@onekeyhq/shared/src/routes';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../../hooks/useAppNavigation';

export function useCreateSeedPhraseWallet() {
  const navigation = useAppNavigation();
  const { isFocused } = useNavigation();
  const isCreatingRef = useRef(false);

  return useCallback(async () => {
    // A second press would generate another wallet and open the page twice.
    if (isCreatingRef.current) {
      return;
    }
    isCreatingRef.current = true;
    try {
      const mnemonic =
        await backgroundApiProxy.serviceAccount.generateMnemonic();
      const encodedMnemonic =
        await backgroundApiProxy.servicePassword.encodeSensitiveText({
          text: mnemonic,
        });
      const hasCachedPassword =
        await backgroundApiProxy.servicePassword.hasCachedPassword();
      // The user may have opened another page meanwhile.
      if (!isFocused()) {
        return;
      }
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
    } finally {
      isCreatingRef.current = false;
    }
  }, [isFocused, navigation]);
}
