import { rootNavigationRef } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  supportLogHandoffKey,
  withSupportLogHandoffLock,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/extensionSupportLogHandoff';
import type {
  ISupportErrorContext,
  ISupportLogHandoff,
  ISupportLogHandoffRequest,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/extensionSupportLogHandoff';
import type { IIntercomImage } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import { notifyIntercomOpenFailed } from '@onekeyhq/shared/src/modules3rdParty/intercom/openFailure';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { closeExtensionPopupAfterExpandTabOpen } from '@onekeyhq/shared/src/utils/extUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { waitAsync } from '@onekeyhq/shared/src/utils/promiseUtils';

import { tryShowIntercom } from '../client';
import { getCurrentIntercomUserId } from '../client/identity';

import { showSupportLogConsentDialog } from './showSupportLogConsentDialog';
import {
  readSupportHandoffPhoto,
  removeSupportHandoffPhoto,
  stageSupportHandoffPhoto,
} from './supportHandoffPhoto';
import { startSupportLogUpload } from './supportLogJobs';

import type { IntlShape } from 'react-intl';

export type { ISupportErrorContext };

type ISupportCompose = {
  upload?: Parameters<typeof startSupportLogUpload>[0];
  errorContext?: ISupportErrorContext;
  draft?: string;
  photo?: Awaited<ReturnType<typeof readSupportHandoffPhoto>>;
};

// Route params carry only this id, so diagnostic text never reaches a URL.
const composes = new Map<string, ISupportCompose>();

export const getSupportCompose = (id?: string) =>
  id ? composes.get(id) : undefined;

export const deleteSupportCompose = (id?: string) => {
  if (id) composes.delete(id);
};

export function claimSupportComposeUpload(id?: string) {
  const compose = getSupportCompose(id);
  if (!compose?.upload) return undefined;
  const upload = compose.upload;
  compose.upload = undefined;
  return startSupportLogUpload(upload);
}

function createSupportCompose(compose: ISupportCompose) {
  const id = generateUUID();
  composes.set(id, compose);
  return id;
}

const supportLogUploadParams = (
  intl: IntlShape,
  ownerUserId: string | null,
  target: { conversationId?: string; requestId?: string } = {},
) => ({
  ownerUserId,
  ...target,
  messageTitle: intl.formatMessage({
    id: ETranslations.support_log_attached__msg,
  }),
});

// The extension popup and approval window close as soon as they lose focus,
// which would end an upload running in them; the expanded tab stays open.
const shouldHandOffUpload = () =>
  platformEnv.isExtensionUiPopup || platformEnv.isExtensionUiStandaloneWindow;

async function handOffToExpandTab(
  handoff: ISupportLogHandoffRequest,
  image?: IIntercomImage,
) {
  let photo: ISupportLogHandoffRequest['photo'];
  try {
    if (image) photo = await stageSupportHandoffPhoto(image);
    await backgroundApiProxy.serviceApp.handOffExtensionSupportLogs({
      ...handoff,
      ...(photo ? { photo } : {}),
    });
    closeExtensionPopupAfterExpandTabOpen();
  } catch (error) {
    if (photo) await removeSupportHandoffPhoto(photo.id).catch(() => {});
    notifyIntercomOpenFailed(error);
  }
}

// Asks before a new conversation. Resolves the compose id to open it with,
// or undefined when the dialog was dismissed or the request moved to the
// extension's expanded tab.
export async function prepareNewSupportConversation({
  intl,
  ownerUserId,
  errorContext,
  requestId,
}: {
  intl: IntlShape;
  ownerUserId: string | null;
  errorContext?: ISupportErrorContext;
  requestId?: string;
}) {
  const choice = await showSupportLogConsentDialog({
    variant: errorContext ? 'error' : 'generic',
    intl,
  });
  if (!choice) return undefined;
  if (choice === 'upload' && shouldHandOffUpload()) {
    await handOffToExpandTab({ ownerUserId, errorContext, requestId });
    return undefined;
  }
  return createSupportCompose({
    errorContext,
    upload:
      choice === 'upload'
        ? supportLogUploadParams(intl, ownerUserId, { requestId })
        : undefined,
  });
}

// Adds logs to an open conversation, or to the new one once it is created.
// Resolves the job id when the upload started here.
export async function attachSupportLogs({
  intl,
  ownerUserId,
  conversationId,
  requestId,
  errorContext,
  draft,
  image,
}: {
  intl: IntlShape;
  ownerUserId: string | null;
  conversationId?: string;
  requestId?: string;
  errorContext?: ISupportErrorContext;
  draft?: string;
  image?: IIntercomImage;
}) {
  const choice = await showSupportLogConsentDialog({
    variant: 'conversation',
    intl,
  });
  if (choice !== 'upload') return undefined;
  // The popup closes on blur, including before the first message exists.
  if (shouldHandOffUpload()) {
    await handOffToExpandTab(
      { ownerUserId, conversationId, requestId, errorContext, draft },
      image,
    );
    return undefined;
  }
  return startSupportLogUpload(
    supportLogUploadParams(intl, ownerUserId, { conversationId, requestId }),
  );
}

// Error toasts open a new conversation directly, skipping the support home.
export async function contactSupportForError({
  intl,
  requestId,
  errorContext,
}: {
  intl: IntlShape;
  requestId?: string;
  errorContext: ISupportErrorContext;
}) {
  try {
    const ownerUserId = await getCurrentIntercomUserId();
    const composeId = await prepareNewSupportConversation({
      intl,
      ownerUserId,
      errorContext,
      requestId,
    });
    if (!composeId) return;
    if (!(await tryShowIntercom({ requestId, composeId }, ownerUserId))) {
      deleteSupportCompose(composeId);
    }
  } catch (error) {
    notifyIntercomOpenFailed(error);
  }
}

async function resumeSupportHandoff(
  intl: IntlShape,
  key: string,
  signal: AbortSignal,
) {
  const storage = globalThis.chrome.storage.session;
  await withSupportLogHandoffLock(key, async () => {
    const handoff = (await storage.get(key))[key] as
      | ISupportLogHandoff
      | undefined;
    if (!handoff) return;
    // The target tab may still be mounting or unlocking its navigator.
    for (
      let attempt = 0;
      attempt < 50 && !signal.aborted && !rootNavigationRef.current?.isReady();
      attempt += 1
    ) {
      await waitAsync(200);
    }
    if (signal.aborted || !rootNavigationRef.current?.isReady()) return;
    const ownerUserId = await getCurrentIntercomUserId();
    if (signal.aborted) return;
    if (
      handoff.expiresAt <= Date.now() ||
      handoff.ownerUserId !== ownerUserId
    ) {
      await storage.remove(key);
      if (handoff.photo) {
        await removeSupportHandoffPhoto(handoff.photo.id).catch(() => {});
      }
      return;
    }
    const { conversationId, requestId, errorContext, draft } = handoff;
    const photo = handoff.photo
      ? await readSupportHandoffPhoto(handoff.photo)
      : undefined;
    if (signal.aborted) return;
    const composeId = createSupportCompose({
      upload: supportLogUploadParams(intl, ownerUserId, {
        conversationId,
        requestId,
      }),
      errorContext,
      draft,
      photo,
    });
    let accepted = false;
    try {
      const presented = await tryShowIntercom(
        { conversationId, requestId, composeId, preserveSupportStack: true },
        ownerUserId,
      );
      if (!presented || signal.aborted) return;
      await storage.remove(key);
      accepted = true;
      if (handoff.photo) {
        await removeSupportHandoffPhoto(handoff.photo.id).catch(() => {});
      }
    } finally {
      if (!accepted) deleteSupportCompose(composeId);
    }
  });
}

// A tab can receive its own handoff on mount or while it is already open.
export function listenForSupportHandoff(intl: IntlShape) {
  const onChanged = globalThis.chrome?.storage?.onChanged;
  if (!platformEnv.isExtensionUiExpandTab || !onChanged) return undefined;
  const controller = new AbortController();
  const { signal } = controller;
  let listener:
    | ((
        changes: Record<string, chrome.storage.StorageChange>,
        areaName: string,
      ) => void)
    | undefined;
  void (async () => {
    const tab = await globalThis.chrome.tabs.getCurrent();
    if (signal.aborted || tab?.id === undefined) return;
    const key = supportLogHandoffKey(tab.id);
    const resume = () => {
      void resumeSupportHandoff(intl, key, signal).catch(
        notifyIntercomOpenFailed,
      );
    };
    listener = (changes, areaName) => {
      if (areaName === 'session' && changes[key]?.newValue) resume();
    };
    onChanged.addListener(listener);
    resume();
  })().catch(notifyIntercomOpenFailed);
  return () => {
    controller.abort();
    if (listener) onChanged.removeListener(listener);
  };
}
