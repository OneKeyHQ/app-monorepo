import { resetToRoute, rootNavigationRef } from '@onekeyhq/components';
import {
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';

export const navigateToBackupWalletReminderPage = ({
  returnToSource,
  walletId,
  accountName,
  isWalletBackedUp,
  mnemonic,
}: {
  returnToSource?: boolean;
  walletId: string;
  accountName?: string;
  isWalletBackedUp: boolean;
  mnemonic: string;
}) => {
  // Atomically replace overlay routes with the target route in a single reset.
  // Using resetAboveMainRoute() + navigate() causes a race condition on iOS:
  // the native modal dismiss animation from reset can pop the subsequently
  // navigated route. See OK-50182 / 2cabd040.
  const target = {
    screen: EOnboardingV2Routes.OnboardingV2,
    params: {
      screen: EOnboardingPagesV2.BackupWalletReminder,
      params: {
        mnemonic,
        isWalletBackedUp,
        walletId,
        accountName,
      },
    },
  } as const;
  if (returnToSource) {
    rootNavigationRef.current?.navigate(ERootRoutes.Onboarding, target);
  } else {
    resetToRoute(ERootRoutes.Onboarding, target);
  }
};

// Same atomic-reset entry pattern as above (OK-50182): the KeyTag content pages
// (view dots, enter phrase, interactive import) live in the Onboarding V2 page
// stack, while the KeyTag hub + wallet selector stay in KeyTagModal. These
// helpers cross that modal→V2 boundary race-safely.
export const navigateToKeyTagBackupDotMapPage = ({
  returnToSource,
  walletId,
  isWalletBackedUp,
  encodedText,
  title,
}: {
  returnToSource?: boolean;
  walletId?: string;
  isWalletBackedUp?: boolean;
  encodedText: string;
  title: string;
}) => {
  const target = {
    screen: EOnboardingV2Routes.OnboardingV2,
    params: {
      screen: EOnboardingPagesV2.KeyTagBackupDotMap,
      params: {
        walletId,
        isWalletBackedUp,
        encodedText,
        title,
      },
    },
  } as const;
  if (returnToSource) {
    rootNavigationRef.current?.navigate(ERootRoutes.Onboarding, target);
  } else {
    resetToRoute(ERootRoutes.Onboarding, target);
  }
};

export const navigateToKeyTagImportPage = () => {
  resetToRoute(ERootRoutes.Onboarding, {
    screen: EOnboardingV2Routes.OnboardingV2,
    params: {
      screen: EOnboardingPagesV2.ImportKeyTag,
    },
  });
};

export const navigateToKeyTagEnterPhrasePage = () => {
  resetToRoute(ERootRoutes.Onboarding, {
    screen: EOnboardingV2Routes.OnboardingV2,
    params: {
      screen: EOnboardingPagesV2.KeyTagEnterPhrase,
    },
  });
};
