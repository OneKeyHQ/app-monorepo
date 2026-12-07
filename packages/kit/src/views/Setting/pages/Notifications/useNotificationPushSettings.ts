import { useEffect, useSyncExternalStore } from 'react';

import { debounce } from 'lodash';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePrimePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  applyNotificationSettingsV2Patch,
  buildNextNotificationSettings,
  mergeNotificationSettingsV2Patch,
} from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import type {
  INotificationPushSettings,
  INotificationSettingsV2,
  INotificationSettingsV2Patch,
} from '@onekeyhq/shared/types/notification';

// v2 when the server has the category API, v1 otherwise.
export type INotificationSettingsData =
  | { kind: 'v2'; settings: INotificationSettingsV2 }
  | { kind: 'legacy'; settings: INotificationPushSettings };

type INotificationSettingsState = {
  identityKey: string | undefined;
  data: INotificationSettingsData | undefined;
};

// One store for the notifications page. It outlives the page, so a reopened
// page renders the last settings at once and revalidates them.
let state: INotificationSettingsState = {
  identityKey: undefined,
  data: undefined,
};
const listeners = new Set<() => void>();
// Last data confirmed by the server, used to roll back a failed save.
let confirmedData: INotificationSettingsData | undefined;
// v1 saves post the whole object; v2 saves send only what changed.
let pendingLegacy: INotificationPushSettings | undefined;
let pendingPatch: INotificationSettingsV2Patch | undefined;
let isSaving = false;
let mutationVersion = 0;

function setState(next: INotificationSettingsState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function hasPendingSave() {
  return Boolean(pendingLegacy || pendingPatch);
}

function applyServerData(
  identityKey: string,
  data: INotificationSettingsData | undefined,
) {
  if (state.identityKey !== identityKey) {
    return;
  }
  // A missing payload keeps what is shown.
  if (!data && state.data) {
    return;
  }
  const next = data ?? { kind: 'legacy' as const, settings: {} };
  confirmedData = next;
  setState({ identityKey, data: next });
}

async function saveSettings() {
  const { identityKey } = state;
  if (!identityKey || isSaving || !hasPendingSave()) {
    return;
  }
  isSaving = true;
  const legacyToSave = pendingLegacy;
  const patchToSave = pendingPatch;
  pendingLegacy = undefined;
  pendingPatch = undefined;
  try {
    let updated: INotificationSettingsData | undefined;
    if (patchToSave) {
      updated = {
        kind: 'v2',
        settings:
          await backgroundApiProxy.serviceNotification.patchNotificationSettingsV2(
            patchToSave,
          ),
      };
    } else if (legacyToSave) {
      const result =
        await backgroundApiProxy.serviceNotification.updateServerNotificationSettings(
          legacyToSave,
        );
      updated = result ? { kind: 'legacy', settings: result } : undefined;
    }
    isSaving = false;
    if (hasPendingSave()) {
      void saveSettings();
    } else {
      applyServerData(identityKey, updated);
    }
  } catch (e) {
    isSaving = false;
    if (state.identityKey === identityKey && confirmedData) {
      setState({ identityKey, data: confirmedData });
    }
    if (hasPendingSave()) {
      void saveSettings();
    }
    throw e;
  }
}

const scheduleSave = debounce(
  () => {
    void saveSettings();
  },
  2000,
  { leading: false, trailing: true },
);

async function fetchSettingsData(): Promise<
  INotificationSettingsData | undefined
> {
  const v2 =
    await backgroundApiProxy.serviceNotification.fetchNotificationSettingsV2();
  if (v2) {
    return { kind: 'v2', settings: v2 };
  }
  const legacy =
    await backgroundApiProxy.serviceNotification.fetchServerNotificationSettings();
  return legacy ? { kind: 'legacy', settings: legacy } : undefined;
}

async function reloadSettings(identityKey: string) {
  const requestVersion = mutationVersion;
  const data = await fetchSettingsData();
  if (requestVersion !== mutationVersion) {
    return;
  }
  applyServerData(identityKey, data);
}

function activateIdentity(identityKey: string | undefined) {
  if (state.identityKey !== identityKey) {
    // Unsaved edits belong to the previous identity; drop them.
    scheduleSave.cancel();
    pendingLegacy = undefined;
    pendingPatch = undefined;
    confirmedData = undefined;
    mutationVersion += 1;
    setState({ identityKey, data: undefined });
  } else if (hasPendingSave() || isSaving) {
    return;
  }
  if (identityKey) {
    void reloadSettings(identityKey);
  }
}

function updateLegacySettings(partSettings: INotificationPushSettings) {
  const { identityKey, data } = state;
  if (!identityKey || data?.kind !== 'legacy') {
    return;
  }
  mutationVersion += 1;
  const settings = buildNextNotificationSettings(data.settings, partSettings);
  pendingLegacy = settings;
  setState({ identityKey, data: { kind: 'legacy', settings } });
  scheduleSave();
}

function updateSettingsV2(patch: INotificationSettingsV2Patch) {
  const { identityKey, data } = state;
  if (!identityKey || data?.kind !== 'v2') {
    return;
  }
  mutationVersion += 1;
  pendingPatch = mergeNotificationSettingsV2Patch(pendingPatch, patch);
  setState({
    identityKey,
    data: {
      kind: 'v2',
      settings: applyNotificationSettingsV2Patch(data.settings, patch),
    },
  });
  scheduleSave();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    // Save right away once the page closes.
    if (listeners.size === 0) {
      scheduleSave.flush();
    }
  };
}

function getSnapshot() {
  return state;
}

export function useNotificationPushSettings() {
  const [primePersistAtom] = usePrimePersistAtom();
  let identityKey: string | undefined;
  if (primePersistAtom.onekeyUserId) {
    identityKey = `onekey-id:${primePersistAtom.onekeyUserId}`;
  } else if (
    !primePersistAtom.isLoggedIn &&
    !primePersistAtom.isLoggedInOnServer
  ) {
    identityKey = 'anonymous';
  }
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    activateIdentity(identityKey);
  }, [
    identityKey,
    primePersistAtom.isLoggedIn,
    primePersistAtom.isLoggedInOnServer,
    primePersistAtom.primeSubscription?.isActive,
  ]);

  return {
    data: snapshot.identityKey === identityKey ? snapshot.data : undefined,
    updateLegacySettings,
    updateSettingsV2,
    isPrimeActive: !!primePersistAtom.primeSubscription?.isActive,
    isOneKeyIdLoggedIn: !!primePersistAtom.isLoggedIn,
  };
}
