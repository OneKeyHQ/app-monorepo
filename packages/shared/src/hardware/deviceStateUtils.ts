import { cloneDeep, isNil } from 'lodash';

import { EOneKeyDeviceMode } from '../../types/device';

import type {
  IOneKeyDeviceFeatures,
  IOneKeyDeviceState,
} from '../../types/device';

const isConfirmedDeviceId = (value?: string | null): value is string =>
  typeof value === 'string' && value.length > 0;

const nullableToUndefined = (value?: string | null) => value ?? undefined;

const isLoaderMode = (mode?: string | null) =>
  mode === EOneKeyDeviceMode.bootloader || mode === EOneKeyDeviceMode.romloader;

export function resolveHardwarePassphraseEnabled({
  features,
}: {
  features: IOneKeyDeviceFeatures;
}) {
  return Boolean(
    features.passphrase_protection ?? features.passphraseProtection,
  );
}

export function hasDeviceStateIdentityMismatch({
  currentDeviceId,
  incomingDeviceId,
}: {
  currentDeviceId?: string | null;
  incomingDeviceId?: string | null;
}) {
  return (
    isConfirmedDeviceId(currentDeviceId) &&
    isConfirmedDeviceId(incomingDeviceId) &&
    currentDeviceId !== incomingDeviceId
  );
}

export function getValidDeviceStateVersionKeys(
  state: IOneKeyDeviceState,
): string[] {
  return Object.entries(state.versions).flatMap(([field, value]) =>
    typeof value === 'string' && value && value !== '0.0.0'
      ? [`versions.${field}`]
      : [],
  );
}

export function hasAuthoritativeDeviceInfoVersionChange({
  currentState,
  incomingState,
  changedKeys,
  source,
}: {
  currentState?: IOneKeyDeviceState;
  incomingState: IOneKeyDeviceState;
  changedKeys: string[];
  source?: string;
}) {
  const validVersionKeys = getValidDeviceStateVersionKeys(incomingState);
  const authoritativeVersionKeys = validVersionKeys.filter(
    (key) => changedKeys.includes('versions') || changedKeys.includes(key),
  );
  return Boolean(
    currentState &&
    source === 'device-info' &&
    authoritativeVersionKeys.some((key) => {
      const field = key.slice('versions.'.length);
      return (
        (currentState.versions as Record<string, unknown>)[field] !==
        (incomingState.versions as Record<string, unknown>)[field]
      );
    }),
  );
}

export function getDeviceStateSettingsRecoveryKeys({
  currentState,
  incomingState,
  source,
}: {
  currentState?: IOneKeyDeviceState;
  incomingState: IOneKeyDeviceState;
  source?: string;
}): string[] {
  if (
    currentState?.protocol !== 'V1' ||
    incomingState.protocol !== 'V1' ||
    incomingState.status.mode !== EOneKeyDeviceMode.normal ||
    source !== 'device-info' ||
    hasDeviceStateIdentityMismatch({
      currentDeviceId: currentState.identity.deviceId,
      incomingDeviceId: incomingState.identity.deviceId,
    })
  ) {
    return [];
  }
  // V1 firmware read-backs also carry GetFeatures settings. Only recover
  // missing App values; the SDK snapshot must not overwrite newer settings.
  return Object.entries(incomingState.settings).flatMap(([field, value]) =>
    !isNil(value) &&
    isNil((currentState.settings as Record<string, unknown>)[field])
      ? [`settings.${field}`]
      : [],
  );
}

export function getDeviceStateIdentityRecoveryKeys({
  currentState,
  incomingState,
  source,
}: {
  currentState?: IOneKeyDeviceState;
  incomingState: IOneKeyDeviceState;
  source?: string;
}): string[] {
  if (
    !currentState ||
    (currentState.protocol !== 'V1' && currentState.protocol !== 'V2') ||
    currentState.protocol !== incomingState.protocol ||
    incomingState.status.mode !== EOneKeyDeviceMode.normal ||
    source !== 'device-info' ||
    hasDeviceStateIdentityMismatch({
      currentDeviceId: currentState.identity.deviceId,
      incomingDeviceId: incomingState.identity.deviceId,
    }) ||
    (currentState.identity.serialNo &&
      incomingState.identity.serialNo &&
      currentState.identity.serialNo !== incomingState.identity.serialNo)
  ) {
    return [];
  }
  const matchesDeviceId =
    isConfirmedDeviceId(currentState.identity.deviceId) &&
    currentState.identity.deviceId === incomingState.identity.deviceId;
  const matchesSerialNo =
    currentState.identity.serialNo &&
    currentState.identity.serialNo === incomingState.identity.serialNo;
  if (!matchesDeviceId && !matchesSerialNo) {
    return [];
  }
  // A firmware read-back can restore identity omitted by the loader even when
  // the SDK already observed it and emits only version keys to the App.
  return (['serialNo', 'bleName'] as const).flatMap((field) =>
    !currentState.identity[field] && incomingState.identity[field]
      ? [`identity.${field}`]
      : [],
  );
}

function sanitizeState(state: IOneKeyDeviceState) {
  const nextState = cloneDeep(state);
  delete (nextState as unknown as { raw?: unknown }).raw;
  delete (nextState as unknown as { session?: unknown }).session;
  delete (
    nextState.identity as unknown as {
      displayName?: unknown;
    }
  ).displayName;
  return nextState;
}

export function mergeDeviceStateEvent({
  currentState,
  incomingState,
  changedKeys,
  source,
}: {
  currentState?: IOneKeyDeviceState;
  incomingState: IOneKeyDeviceState;
  changedKeys: string[];
  source?: string;
}): IOneKeyDeviceState {
  if (!currentState) {
    return sanitizeState(incomingState);
  }

  let mergedState = sanitizeState(currentState);
  const recoveryKeys = [
    ...getDeviceStateSettingsRecoveryKeys({
      currentState,
      incomingState,
      source,
    }),
    ...getDeviceStateIdentityRecoveryKeys({
      currentState,
      incomingState,
      source,
    }),
  ];
  // Equal-metadata read-backs may fill holes, but must not replay other fields.
  const isRecoveryOnly =
    recoveryKeys.length > 0 &&
    currentState.updatedAt === incomingState.updatedAt &&
    currentState.revision === incomingState.revision &&
    !hasAuthoritativeDeviceInfoVersionChange({
      currentState,
      incomingState,
      changedKeys,
      source,
    });
  // V1 snapshots may contain current device values that are absent from
  // changedKeys because the SDK cache observed them before App persistence.
  const isAuthoritativeSettingsSnapshot =
    source === 'settings-read' ||
    (incomingState.protocol === 'V1' &&
      (source === 'initialize' || source === 'settings-write'));
  const isAuthoritativeV1DeviceSnapshot =
    incomingState.protocol === 'V1' &&
    (source === 'initialize' || source === 'device-info');
  const authoritativeVersionKeys = isAuthoritativeV1DeviceSnapshot
    ? getValidDeviceStateVersionKeys(incomingState)
    : [];
  const authoritativeKeys = [
    ...(isAuthoritativeSettingsSnapshot ? ['settings'] : []),
    ...authoritativeVersionKeys,
  ];
  const mergeKeys = isRecoveryOnly
    ? recoveryKeys
    : Array.from(
        new Set([...changedKeys, ...authoritativeKeys, ...recoveryKeys]),
      );
  for (const changedKey of mergeKeys) {
    const isNonPersistedKey =
      changedKey === 'identity.displayName' ||
      changedKey === 'raw' ||
      changedKey === 'session';
    if (isNonPersistedKey) {
      // Ignore SDK-internal and derived fields.
    } else if (changedKey === '*') {
      mergedState = sanitizeState(incomingState);
      break;
    } else {
      const [section, field] = changedKey.split('.');
      const incomingRecord = incomingState as unknown as Record<
        string,
        unknown
      >;
      const mergedRecord = mergedState as unknown as Record<string, unknown>;
      if (!field) {
        if (section in incomingRecord) {
          mergedRecord[section] = cloneDeep(incomingRecord[section]);
        }
      } else {
        const incomingSection = incomingRecord[section];
        if (incomingSection && typeof incomingSection === 'object') {
          const targetSection =
            mergedRecord[section] && typeof mergedRecord[section] === 'object'
              ? (mergedRecord[section] as Record<string, unknown>)
              : {};
          targetSection[field] = cloneDeep(
            (incomingSection as Record<string, unknown>)[field],
          );
          mergedRecord[section] = targetSection;
        }
      }
    }
  }

  if (isRecoveryOnly) {
    return mergedState;
  }
  if (
    (currentState.protocol === 'V1' || currentState.protocol === 'V2') &&
    currentState.protocol === incomingState.protocol &&
    isLoaderMode(incomingState.status.mode)
  ) {
    if (
      !hasDeviceStateIdentityMismatch({
        currentDeviceId: currentState.identity.deviceId,
        incomingDeviceId: incomingState.identity.deviceId,
      }) &&
      (!currentState.identity.serialNo ||
        !incomingState.identity.serialNo ||
        currentState.identity.serialNo === incomingState.identity.serialNo)
    ) {
      // Loader firmware may omit these fields without erasing device identity.
      for (const field of ['serialNo', 'bleName'] as const) {
        const value = currentState.identity[field];
        if (value && !incomingState.identity[field]) {
          mergedState.identity[field] = value;
        }
      }
    }
    if (currentState.protocol === 'V1') {
      // V1 loader snapshots omit application settings. Apply this after every
      // merge form, including whole-section and wildcard replacements.
      for (const [field, value] of Object.entries(currentState.settings)) {
        if (
          !isNil(value) &&
          isNil((mergedState.settings as Record<string, unknown>)[field])
        ) {
          Object.assign(mergedState.settings, { [field]: value });
        }
      }
    }
  }

  if (
    isConfirmedDeviceId(currentState.identity.deviceId) &&
    !isConfirmedDeviceId(incomingState.identity.deviceId)
  ) {
    mergedState.identity.deviceId = currentState.identity.deviceId;
  }
  mergedState.schemaVersion = incomingState.schemaVersion;
  mergedState.revision = incomingState.revision;
  mergedState.updatedAt = incomingState.updatedAt;
  mergedState.protocol = incomingState.protocol;
  if (incomingState.protocolVersion !== undefined) {
    mergedState.protocolVersion = incomingState.protocolVersion;
  }
  return mergedState;
}

/**
 * DeviceState is the source of truth. This projection only keeps legacy App
 * consumers working while they still read the persisted Features shape.
 */
export function projectLegacyDeviceFeaturesFromState(
  state: IOneKeyDeviceState,
): IOneKeyDeviceFeatures {
  const { identity, status, settings, versions, verification } = state;
  const loaderMode = isLoaderMode(status.mode);

  return {
    onekey_serial_no: identity.serialNo,
    onekey_ble_name: identity.bleName || '',
    onekey_firmware_version: nullableToUndefined(versions.firmware),
    onekey_boot_version: nullableToUndefined(versions.bootloader),
    onekey_board_version: nullableToUndefined(versions.board),
    onekey_ble_version: nullableToUndefined(versions.ble),
    onekey_firmware_hash: verification?.firmwareHash,
    onekey_boot_hash: verification?.bootloaderHash,
    onekey_board_hash: verification?.boardHash,
    onekey_ble_hash: verification?.bleHash,
    onekey_firmware_build_id: verification?.firmwareBuildId,
    onekey_boot_build_id: verification?.bootloaderBuildId,
    onekey_board_build_id: verification?.boardBuildId,
    onekey_ble_build_id: verification?.bleBuildId,
    onekey_se01_version: nullableToUndefined(versions.se01 ?? versions.se),
    onekey_se02_version: nullableToUndefined(versions.se02),
    onekey_se03_version: nullableToUndefined(versions.se03),
    onekey_se04_version: nullableToUndefined(versions.se04),
    onekey_se01_hash: verification?.se01Hash,
    onekey_se02_hash: verification?.se02Hash,
    onekey_se03_hash: verification?.se03Hash,
    onekey_se04_hash: verification?.se04Hash,
    onekey_se01_build_id: verification?.se01BuildId,
    onekey_se02_build_id: verification?.se02BuildId,
    onekey_se03_build_id: verification?.se03BuildId,
    onekey_se04_build_id: verification?.se04BuildId,
    onekey_se01_boot_version: nullableToUndefined(versions.se01Boot),
    onekey_se02_boot_version: nullableToUndefined(versions.se02Boot),
    onekey_se03_boot_version: nullableToUndefined(versions.se03Boot),
    onekey_se04_boot_version: nullableToUndefined(versions.se04Boot),
    onekey_se01_boot_hash: verification?.se01BootHash,
    onekey_se02_boot_hash: verification?.se02BootHash,
    onekey_se03_boot_hash: verification?.se03BootHash,
    onekey_se04_boot_hash: verification?.se04BootHash,
    onekey_se01_boot_build_id: verification?.se01BootBuildId,
    onekey_se02_boot_build_id: verification?.se02BootBuildId,
    onekey_se03_boot_build_id: verification?.se03BootBuildId,
    onekey_se04_boot_build_id: verification?.se04BootBuildId,
    onekey_device_type: identity.deviceType,
    protocol: state.protocol,
    protocolVersion:
      state.protocolVersion ?? (state.protocol === 'V1' ? 1 : null),
    deviceType: identity.deviceType,
    firmwareType: identity.firmwareType,
    model: identity.model,
    vendor: identity.vendor,
    deviceId: identity.deviceId,
    serialNo: identity.serialNo,
    label: identity.label,
    bleName: identity.bleName,
    capabilities: state.capabilities,
    mode: status.mode,
    initialized: status.initialized,
    bootloaderMode: loaderMode,
    unlocked: status.unlocked,
    firmwarePresent: status.firmwarePresent,
    passphraseProtection: status.passphraseProtection,
    pinProtection: status.pinProtection,
    backupRequired: status.backupRequired,
    noBackup: status.noBackup,
    unfinishedBackup: status.unfinishedBackup,
    recoveryMode: status.recoveryMode,
    language: settings.language,
    bleEnabled: settings.bleEnabled,
    sdCardPresent: settings.sdCardPresent,
    sdProtection: settings.sdProtection,
    wipeCodeProtection: settings.wipeCodeProtection,
    passphraseAlwaysOnDevice: settings.passphraseAlwaysOnDevice,
    attachToPinEnabled: status.attachToPinEnabled,
    safetyChecks: settings.safetyChecks,
    autoLockDelayMs: settings.autoLockDelayMs,
    autoShutdownDelayMs: settings.autoShutdownDelayMs,
    displayRotation: settings.displayRotation,
    experimentalFeatures: settings.experimentalFeatures,
    wallpaperPath: settings.wallpaperPath,
    themeGuid: settings.themeGuid ?? null,
    brightness: settings.brightness,
    animationEnabled: settings.animationEnabled,
    tapToWake: settings.tapToWake,
    hapticFeedback: settings.hapticFeedback,
    deviceNameDisplayEnabled: settings.deviceNameDisplayEnabled,
    airgapMode: settings.airgapMode,
    fidoEnabled: settings.fidoEnabled,
    usbLockEnabled: settings.usbLockEnabled,
    randomKeypad: settings.randomKeypad,
    firmwareVersion: versions.firmware,
    bootloaderVersion: versions.bootloader,
    boardVersion: versions.board,
    bleVersion: versions.ble,
    seVersion: versions.se ?? versions.se01,
    se01Version: versions.se01 ?? versions.se,
    se02Version: versions.se02,
    se03Version: versions.se03,
    se04Version: versions.se04,
    se01BootVersion: versions.se01Boot,
    se02BootVersion: versions.se02Boot,
    se03BootVersion: versions.se03Boot,
    se04BootVersion: versions.se04Boot,
    verify: verification,
    sessionId: null,
    unlockedAttachPin: status.unlockedAttachPin ?? undefined,
    device_id: identity.deviceId ?? undefined,
    bootloader_mode: loaderMode,
    passphrase_protection: status.passphraseProtection ?? undefined,
    pin_protection: status.pinProtection ?? undefined,
  };
}
