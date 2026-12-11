import { useHeaderHeight } from '@react-navigation/elements';

import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { EarnEarningsPeriodProvider } from '../../../Earn/components/EarnTotalEarned/EarnEarningsPeriodContext';

import { useReservePage } from './hooks/useReservePage';
import { ReserveDetailsPhone } from './phone/ReserveDetailsPhone';

const ReserveDetailsPage = () => {
  const page = useReservePage();
  const headerHeight = useHeaderHeight();
  const bodyPaddingTop =
    platformEnv.isNativeIOS26Plus && !page.isModalPage ? headerHeight : 0;
  return <ReserveDetailsPhone page={page} bodyPaddingTop={bodyPaddingTop} />;
};

function ReserveDetailsPageWithProvider() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <EarnEarningsPeriodProvider>
        <ReserveDetailsPage />
      </EarnEarningsPeriodProvider>
    </AccountSelectorProviderMirror>
  );
}

export default ReserveDetailsPageWithProvider;
