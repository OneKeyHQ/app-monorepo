import { useEffect, useSyncExternalStore } from 'react';

import { debounce, omit } from 'lodash';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePrimePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  buildNextNotificationSettings,
  isNotificationCategorySettings,
} from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import type {
  INotificationPushSettings,
  INotificationPushSettingsPatch,
  INotificationPushToggleKey,
} from '@onekeyhq/shared/types/notification';

export type INotificationSettingsChange = Partial<
  Record<INotificationPushToggleKey, boolean>
>;

type INotificationSettingsState = {
  identityKey: string | undefined;
  settings: INotificationPushSettings | undefined;
};

// One store for the notifications page. It outlives the page, so a reopened
// page renders the last settings at once and revalidates them.
let state: INotificationSettingsState = {
  identityKey: undefined,
  settings: undefined,
};
const listeners = new Set<() => void>();
// Last settings confirmed by the server, used to roll back a failed save.
let confirmedSettings: INotificationPushSettings | undefined;
// A server with the split switches takes only what changed; an older one
// replaces its config with the posted object.
let pendingPatch: INotificationPushSettingsPatch | undefined;
let pendingWhole: INotificationPushSettings | undefined;
let isSaving = false;
let mutationVersion = 0;
// Bumped on every identity change, so a save or reload started for an earlier
// session of the same identity cannot touch the current one.
let identityEpoch = 0;
// Only the latest reload may apply; an earlier one can resolve later.
let reloadGeneration = 0;

function setState(next: INotificationSettingsState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function hasPendingSave() {
  return Boolean(pendingPatch || pendingWhole);
}

function applyServerSettings(
  identityKey: string,
  settings: INotificationPushSettings | undefined,
) {
  if (state.identityKey !== identityKey) {
    return;
  }
  // A missing payload keeps what is shown.
  if (!settings && state.settings) {
    return;
  }
  const next = settings ?? {};
  confirmedSettings = next;
  setState({ identityKey, settings: next });
}

// What the page shows while edits are still queued: the confirmed settings
// plus those edits.
function withPendingEdits(settings: INotificationPushSettings) {
  if (pendingWhole) {
    return pendingWhole;
  }
  return pendingPatch
    ? buildNextNotificationSettings(settings, pendingPatch)
    : settings;
}

async function saveSettings() {
  const { identityKey } = state;
  if (!identityKey || isSaving || !hasPendingSave()) {
    return;
  }
  const epoch = identityEpoch;
  isSaving = true;
  const patchToSave = pendingPatch;
  const wholeToSave = pendingWhole;
  pendingPatch = undefined;
  pendingWhole = undefined;
  try {
    let updated: INotificationPushSettings | undefined;
    if (patchToSave) {
      updated =
        await backgroundApiProxy.serviceNotification.patchServerNotificationSettings(
          patchToSave,
        );
    } else if (wholeToSave) {
      updated =
        await backgroundApiProxy.serviceNotification.updateServerNotificationSettings(
          wholeToSave,
        );
    }
    isSaving = false;
    if (epoch !== identityEpoch) {
      // Edits made under the new identity waited for this save to finish.
      if (hasPendingSave()) {
        void saveSettings();
      }
      return;
    }
    if (hasPendingSave()) {
      // Keep the saved result as the rollback point for the queued edits.
      if (updated) {
        confirmedSettings = updated;
      }
      void saveSettings();
    } else {
      applyServerSettings(identityKey, updated);
    }
  } catch {
    // The service already shows the error toast.
    isSaving = false;
    if (epoch !== identityEpoch) {
      if (hasPendingSave()) {
        void saveSettings();
      }
      return;
    }
    if (confirmedSettings) {
      setState({ identityKey, settings: withPendingEdits(confirmedSettings) });
    }
    if (hasPendingSave()) {
      void saveSettings();
    }
  }
}

const scheduleSave = debounce(
  () => {
    void saveSettings();
  },
  2000,
  { leading: false, trailing: true },
);

async function reloadSettings(identityKey: string) {
  reloadGeneration += 1;
  const generation = reloadGeneration;
  const requestVersion = mutationVersion;
  let settings: INotificationPushSettings | undefined;
  try {
    settings =
      await backgroundApiProxy.serviceNotification.fetchServerNotificationSettings();
  } catch {
    // The service already shows the error toast.
    return;
  }
  if (generation !== reloadGeneration || requestVersion !== mutationVersion) {
    return;
  }
  applyServerSettings(identityKey, settings);
}

function activateIdentity(identityKey: string | undefined) {
  if (state.identityKey !== identityKey) {
    // Unsaved edits belong to the previous identity; drop them.
    scheduleSave.cancel();
    pendingPatch = undefined;
    pendingWhole = undefined;
    confirmedSettings = undefined;
    mutationVersion += 1;
    identityEpoch += 1;
    setState({ identityKey, settings: undefined });
  } else if (hasPendingSave() || isSaving) {
    return;
  }
  if (identityKey) {
    void reloadSettings(identityKey);
  }
}

function updateSettings(change: INotificationSettingsChange) {
  const { identityKey, settings } = state;
  if (!identityKey || !settings) {
    return;
  }
  mutationVersion += 1;
  const next = buildNextNotificationSettings(settings, change);
  if (isNotificationCategorySettings(settings)) {
    // The server derives dailyUpdateEnabled from the split switches.
    pendingPatch = { ...pendingPatch, ...omit(change, 'dailyUpdateEnabled') };
  } else {
    pendingWhole = next;
  }
  setState({ identityKey, settings: next });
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

  const isOneKeyIdLoggedIn = Boolean(
    primePersistAtom.isLoggedIn && primePersistAtom.isLoggedInOnServer,
  );
  return {
    settings:
      snapshot.identityKey === identityKey ? snapshot.settings : undefined,
    updateSettings,
    isPrimeActive: Boolean(
      isOneKeyIdLoggedIn && primePersistAtom.primeSubscription?.isActive,
    ),
    isOneKeyIdLoggedIn,
  };
}
