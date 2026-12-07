import { Dialog } from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { AcceptInviteDialogContent } from './AcceptInviteDialogContent';

// Accepting an invite from a link: one screen, one tap to bind. Closing the
// dialog (close button, swipe down or backdrop) declines without binding.
// A centered dialog on wide windows and a bottom sheet on phones.
export function showAcceptInviteDialog({
  referralCode,
}: {
  referralCode: string;
}) {
  return Dialog.show({
    testID: 'accept-referral-invite-dialog',
    renderContent: (
      <AccountSelectorProviderMirror
        config={{
          sceneName: EAccountSelectorSceneName.home,
          sceneUrl: '',
        }}
        enabledNum={[0]}
      >
        <AcceptInviteDialogContent referralCode={referralCode} />
      </AccountSelectorProviderMirror>
    ),
  });
}
