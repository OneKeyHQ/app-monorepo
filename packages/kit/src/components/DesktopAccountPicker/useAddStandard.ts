// A standard wallet for a device that has hidden ones only. The picker is gone by then: the app opens something of its own.
import { Toast } from '@onekeyhq/components';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useAccountSelectorActions } from '../../states/jotai/contexts/accountSelector/actions';
import qrHiddenCreateGuideDialog from '../../views/Onboarding/pages/ConnectHardwareWallet/qrHiddenCreateGuideDialog';
import { useCreateQrWallet } from '../AccountSelector/hooks/useCreateQrWallet';

import { sayError } from './sayError';
import { useWords } from './words';

import type { IGroup } from './types';

export function useAddStandard() {
  const words = useWords();
  const actions = useAccountSelectorActions();
  const { createQrWallet } = useCreateQrWallet();
  return ({ wallet, device }: Pick<IGroup, 'wallet' | 'device'>) => {
    // By QR code it is read off the device's screen, which has to show the right one first.
    if (accountUtils.isQrWallet({ walletId: wallet.id })) {
      qrHiddenCreateGuideDialog.showDialogForCreatingStandardWallet({
        onConfirm: () => {
          createQrWallet({ isOnboarding: true }).catch(sayError);
        },
      });
      return;
    }
    if (!device?.featuresInfo) {
      Toast.error({
        title: words.cannotReadDevice,
        message: words.addDeviceAgain,
      });
      return;
    }
    void actions.current
      .createHWWalletWithoutHidden({ device, features: device.featuresInfo })
      .catch(sayError);
  };
}
