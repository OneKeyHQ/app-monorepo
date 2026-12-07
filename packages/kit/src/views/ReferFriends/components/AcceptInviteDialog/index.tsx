import { Dialog } from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { AcceptInviteDialogContent } from './AcceptInviteDialogContent';

import type { IAcceptInvitePrefetch } from './acceptInvitePrefetch';

export {
  prefetchAcceptInvite,
  takeAcceptInvitePrefetch,
} from './acceptInvitePrefetch';
export type { IAcceptInvitePrefetch } from './acceptInvitePrefetch';

// Accepting an invite from a link: one screen, one tap to bind. Closing the
// dialog (close button, swipe down or backdrop) declines without binding.
// A centered dialog on wide windows and a bottom sheet on phones.
//
// Takes the code check, the inviter profile and the rebate rate already read
// (`takeAcceptInvitePrefetch`), so the header is final when it appears.
export function showAcceptInviteDialog({
  referralCode,
  prefetched: { lookup, postConfig },
}: {
  referralCode: string;
  prefetched: IAcceptInvitePrefetch;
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
        <AcceptInviteDialogContent
          referralCode={referralCode}
          lookup={lookup}
          initialPostConfig={postConfig}
        />
      </AccountSelectorProviderMirror>
    ),
  });
}
