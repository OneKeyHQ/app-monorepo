import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  getExtExpandTabHashParams,
  stripExtExpandTabHashParams,
} from '@onekeyhq/kit/src/utils/extExpandTabHashParams';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { SUPPORT_LOGS_EXT_HANDOFF_QUERY } from '@onekeyhq/shared/src/consts/deeplinkConsts';
import { notifyIntercomOpenFailed } from '@onekeyhq/shared/src/modules3rdParty/intercom/openFailure';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { closeExtensionPopupAfterExpandTabOpen } from '@onekeyhq/shared/src/utils/extUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { whenIntercomUnlocked } from './whenIntercomUnlocked';

// These windows close as soon as they lose the focus, and an upload with them.
export const uploadsLogsInTab = () =>
  !!(
    platformEnv.isExtensionUiPopup || platformEnv.isExtensionUiStandaloneWindow
  );

const NEW_CONVERSATION = 'new';

// The tab asks once more: only the user starts an upload.
export async function askForLogsInTab(conversationId?: string) {
  try {
    await backgroundApiProxy.serviceApp.openExtensionExpandTab({
      path: '/',
      params: {
        [SUPPORT_LOGS_EXT_HANDOFF_QUERY]: conversationId ?? NEW_CONVERSATION,
      },
    });
    closeExtensionPopupAfterExpandTabOpen();
  } catch (error) {
    notifyIntercomOpenFailed(error);
  }
}

async function openFromUrl() {
  const value = getExtExpandTabHashParams()?.get(
    SUPPORT_LOGS_EXT_HANDOFF_QUERY,
  );
  if (!value) return;
  stripExtExpandTabHashParams([SUPPORT_LOGS_EXT_HANDOFF_QUERY]);
  // Lets a new tab finish mounting its navigation.
  await timerUtils.wait(600);
  await whenIntercomUnlocked();
  await showIntercom({
    logs: true,
    // Only an id: a URL can come from anywhere.
    conversationId: /^\d+$/.test(value) ? value : undefined,
  });
}

let listening = false;

// In the tab, as long as it lives: a new one has the request in its URL, one
// that was there gets it with a change of the hash.
export function listenForLogsHandoff() {
  if (listening) return;
  listening = true;
  globalThis.addEventListener('hashchange', () => void openFromUrl());
  void openFromUrl();
}
