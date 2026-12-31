// A "+" beside a device's name: what adds a hidden wallet to it. With no standard wallet on it yet there are two it could be,
// so it asks which.
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import {
  resolveWalletPassphraseProtection,
  shouldShowCreateHiddenWalletSidebarButtonForWallet,
} from '../../views/AccountManagerStacks/components/WalletEdit/WalletEditButtonUtils';
import { useAddHiddenWallet } from '../../views/AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/hooks/useAddHiddenWallet';

import { AddButton } from './Add';
import { askKeyOf } from './Menus';
import { AccountPickerTestIDs } from './testIDs';
import { canAddStandard, isHiddenWallet } from './walletKind';
import { useWords } from './words';

import type { IHome } from './types';
import type { IPlace } from './usePlace';

// For whom, as in the app's own list: the device has its passphrase on or holds a hidden wallet, and the shortcut was not
// turned off on the card that comes next.
function useTakesHidden(
  { group: { wallet }, wallets }: IHome,
  editable: boolean,
) {
  const [{ showAddHiddenInWalletSidebar = true }] = useSettingsPersistAtom();
  const walletId = wallet.id;
  const device = wallet.associatedDeviceInfo;
  return shouldShowCreateHiddenWalletSidebarButtonForWallet({
    isEditableRouteParams: editable,
    showAddHiddenInWalletSidebar,
    isDeprecated: wallet.deprecated,
    isHiddenWallet: false,
    isHwOrQrWallet: accountUtils.isHwOrQrWallet({ walletId }),
    isHwWallet: accountUtils.isHwWallet({ walletId }),
    isQrWallet: accountUtils.isQrWallet({ walletId }),
    hasPassphraseProtection: resolveWalletPassphraseProtection({
      deviceState: device?.deviceStateInfo,
      features: device?.featuresInfo,
    }),
    hiddenWalletsLength: wallets.filter(isHiddenWallet).length,
    vendor: device?.vendor,
  });
}

export function AddToDevice({
  home,
  place,
  on,
}: {
  home: IHome;
  place: IPlace;
  on: boolean;
}) {
  const words = useWords();
  const takesHidden = useTakesHidden(home, place.editable);
  const { createHiddenWalletWithDialogConfirm } = useAddHiddenWallet();
  const { group } = home;
  if (!takesHidden) return null;
  const { wallet } = group;
  const asked = { group, level: 'adds' } as const;
  const asksWhich = canAddStandard(group);
  const isAsking = place.asks === askKeyOf(asked);
  const addHidden = () =>
    place.leave(() => {
      createHiddenWalletWithDialogConfirm({ wallet }).catch((error: Error) => {
        if (error.message !== 'User cancelled') {
          errorToastUtils.toastIfError(error);
        }
      });
    });
  return (
    <span
      data-adds-wallet=""
      className={`tw:absolute tw:right-8.25 tw:group-hover/line:flex tw:[&_button]:before:inset-x-0! ${isAsking || on ? 'tw:flex' : 'tw:hidden'}`}
    >
      <AddButton
        testID={AccountPickerTestIDs.addToDevice}
        label={asksWhich ? words.addOnDevice : words.addHidden}
        open={asksWhich ? isAsking : undefined}
        onAdd={(spot) =>
          asksWhich ? place.ask({ ...asked, spot }) : addHidden()
        }
      />
    </span>
  );
}
