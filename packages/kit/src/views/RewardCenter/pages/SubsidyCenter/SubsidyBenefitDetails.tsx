import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import { Page, YStack } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalRewardCenterRoutes,
  IModalRewardCenterParamList,
} from '@onekeyhq/shared/src/routes';

import { MultichainDetails, multichainBenefit } from './MultichainDetails';
import { useSubsidySignIn } from './subsidyCenterHooks';
import { GuestSignInFooter, TronGuestDetails } from './SubsidyGuest';

import type { RouteProp } from '@react-navigation/core';

export default function SubsidyBenefitDetails() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const {
    params: { benefit, onSignedIn },
  } =
    useRoute<
      RouteProp<
        IModalRewardCenterParamList,
        EModalRewardCenterRoutes.SubsidyBenefitDetails
      >
    >();
  const { showLogin } = useSubsidySignIn();
  const isTron = benefit === 'tron';
  const handleSignIn = () =>
    showLogin(() => {
      onSignedIn(benefit);
      navigation.pop();
    });

  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: isTron
            ? ETranslations.subsidy_tron_energy__title
            : multichainBenefit.title,
        })}
      />
      <Page.Body>
        <YStack px="$5" py="$3">
          {isTron ? <TronGuestDetails /> : <MultichainDetails />}
        </YStack>
      </Page.Body>
      <GuestSignInFooter onSignIn={handleSignIn} />
    </Page>
  );
}
