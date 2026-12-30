import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import type { IButtonProps } from '@onekeyhq/components';
import { Button, SizableText, resetToRoute } from '@onekeyhq/components';
import { AccountSelectorCreateAddressButton } from '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorCreateAddressButton';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useSelectedAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { shouldRedirectOnboardingToTravelMode } from '@onekeyhq/kit/src/utils/onboardingEntryGate';
import {
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountStatusAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EOnboardingPages,
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';

import { usePerpsAccountSelectionState } from '../../hooks/usePerpsAccountScopedCacheAddress';
import { PerpTestIDs } from '../../testIDs';

const sharedButtonProps = {
  size: 'medium',
  borderRadius: '$full',
};

// Only TradingButtonGroup can place orders. This fallback handles setup or
// displays an inert button while the selected wallet and Perps are out of sync.
export function PerpTradingButton({
  isMobile = false,
}: {
  isMobile?: boolean;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const { isAccountSelectionPending } = usePerpsAccountSelectionState();
  const [perpsAccount] = usePerpsActiveAccountAtom();
  const [perpsAccountStatus] = usePerpsActiveAccountStatusAtom();
  const isConnectWalletDisabled = shouldRedirectOnboardingToTravelMode();

  const handleConnectWallet = useCallback(async () => {
    if (platformEnv.isWebDappMode) {
      navigation.pushModal(EModalRoutes.OnboardingModal, {
        screen: EOnboardingPages.ConnectWalletOptions,
      });
    } else {
      resetToRoute(ERootRoutes.Onboarding, {
        screen: EOnboardingV2Routes.OnboardingV2,
        params: {
          screen: EOnboardingPagesV2.GetStarted,
        },
      });
    }
  }, [navigation]);

  const createAddressButtonRender = useCallback(
    (props: IButtonProps) => (
      <Button
        testID="perp-create-address-btn"
        {...sharedButtonProps}
        variant="primary"
        {...props}
      />
    ),
    [],
  );

  if (
    isAccountSelectionPending ||
    (perpsAccount.accountAddress &&
      (!perpsAccountStatus.accountNotSupport || !perpsAccountStatus.details))
  ) {
    return (
      <Button
        {...sharedButtonProps}
        disabled
        childrenAsText={false}
        testID="perp-order-confirm-btn"
      >
        <SizableText
          color="$textDisabled"
          size={isMobile ? '$bodySmMedium' : '$bodyMdMedium'}
        >
          {intl.formatMessage({
            id: ETranslations.perp_trade_button_place_order,
          })}
        </SizableText>
      </Button>
    );
  }

  if (perpsAccountStatus.canCreateAddress) {
    const createAddressAccount = {
      ...selectedAccount,
      deriveType: perpsAccount.deriveType,
      indexedAccountId:
        perpsAccount.indexedAccountId || selectedAccount.indexedAccountId,
      networkId: getNetworkIdsMap().onekeyall,
    };
    return (
      <AccountSelectorCreateAddressButton
        autoCreateAddress={false}
        num={0}
        account={createAddressAccount}
        buttonRender={createAddressButtonRender}
      />
    );
  }
  return (
    <Button
      {...sharedButtonProps}
      testID={PerpTestIDs.ConnectWalletButton}
      variant="primary"
      onPress={handleConnectWallet}
      disabled={isConnectWalletDisabled}
    >
      {intl.formatMessage({
        id: ETranslations.global_connect_wallet,
      })}
    </Button>
  );
}
