import { EDeviceType, EFirmwareType } from '@onekeyfe/hd-shared';

import {
  mergeDeviceStateEvent,
  projectLegacyDeviceFeaturesFromState,
} from './deviceStateUtils';

import type { IOneKeyDeviceState } from '../../types/device';

function createState({
  revision = 1,
  updatedAt = 1,
  protocolVersion = 1,
  unlocked = false,
}: {
  revision?: number;
  updatedAt?: number;
  protocolVersion?: number;
  unlocked?: boolean;
} = {}): IOneKeyDeviceState {
  return {
    schemaVersion: 1,
    revision,
    updatedAt,
    protocol: 'V2',
    protocolVersion,
    identity: {
      deviceType: 'pro2',
      firmwareType: 'universal',
      model: 'pro2',
      vendor: 'onekey.so',
      deviceId: 'PRO2_DEVICE_ID',
      serialNo: 'PRO2_SERIAL',
      label: null,
      bleName: 'Pro2 6136',
      displayName: 'Pro2 6136',
    },
    status: {
      mode: 'normal',
      initialized: null,
      unlocked,
      firmwarePresent: null,
      backupRequired: null,
      noBackup: null,
      unfinishedBackup: null,
      recoveryMode: null,
      passphraseProtection: null,
      pinProtection: null,
      attachToPinEnabled: null,
      unlockedAttachPin: null,
    },
    settings: {
      language: null,
      bleEnabled: null,
      sdCardPresent: null,
      sdProtection: null,
      wipeCodeProtection: null,
      passphraseAlwaysOnDevice: null,
      safetyChecks: null,
      autoLockDelayMs: null,
      autoShutdownDelayMs: null,
      displayRotation: null,
      experimentalFeatures: null,
      wallpaperPath: null,
      themeGuid: null,
      brightness: null,
      animationEnabled: null,
      tapToWake: null,
      hapticFeedback: null,
      deviceNameDisplayEnabled: null,
      airgapMode: null,
      fidoEnabled: null,
      usbLockEnabled: null,
      randomKeypad: null,
    },
    versions: {
      firmware: '1.0.0',
      bootloader: '1.0.0',
      board: null,
      ble: '1.0.20',
      se: null,
    },
    capabilities: [],
    verification: {},
  } as IOneKeyDeviceState;
}

describe('deviceStateUtils', () => {
  it('keeps the wire protocol version separate from the protocol family', () => {
    const features = projectLegacyDeviceFeaturesFromState(
      createState({ protocolVersion: 1 }),
    );

    expect(features.protocol).toBe('V2');
    expect(features.protocolVersion).toBe(1);
  });

  it('uses an explicit unknown version for a legacy V2 snapshot', () => {
    const state = createState();
    delete (state as Partial<IOneKeyDeviceState>).protocolVersion;

    expect(projectLegacyDeviceFeaturesFromState(state).protocolVersion).toBe(
      null,
    );
  });

  it('preserves the single SE version for legacy devices', () => {
    const state = createState();
    state.protocol = 'V1';
    state.identity.deviceType = EDeviceType.Classic1s;
    state.versions.se = '1.1.0.2';
    delete state.versions.se01;

    expect(projectLegacyDeviceFeaturesFromState(state)).toMatchObject({
      onekey_se01_version: '1.1.0.2',
      seVersion: '1.1.0.2',
      se01Version: '1.1.0.2',
    });
  });

  it('updates root protocol metadata while merging a partial event', () => {
    const merged = mergeDeviceStateEvent({
      currentState: createState({ protocolVersion: 1 }),
      incomingState: createState({
        revision: 2,
        updatedAt: 2,
        protocolVersion: 2,
        unlocked: true,
      }),
      changedKeys: ['status.unlocked'],
    });

    expect(merged.status.unlocked).toBe(true);
    expect(merged.protocolVersion).toBe(2);
  });

  it('preserves known protocol metadata when an older event omits it', () => {
    const incomingState = createState({ revision: 2, updatedAt: 2 });
    delete (incomingState as Partial<IOneKeyDeviceState>).protocolVersion;

    const merged = mergeDeviceStateEvent({
      currentState: createState({ protocolVersion: 1 }),
      incomingState,
      changedKeys: ['status.unlocked'],
    });

    expect(merged.protocolVersion).toBe(1);
  });

  it('uses the complete SDK settings snapshot for a settings read', () => {
    const currentState = createState({ revision: 1, updatedAt: 1 });
    currentState.settings.brightness = 30;
    currentState.settings.autoLockDelayMs = 60_000;
    currentState.status.unlocked = false;

    const incomingState = createState({
      revision: 2,
      updatedAt: 2,
      unlocked: true,
    });
    incomingState.settings.brightness = 70;
    incomingState.settings.autoLockDelayMs = 300_000;

    const merged = mergeDeviceStateEvent({
      currentState,
      incomingState,
      changedKeys: ['settings.brightness'],
      source: 'settings-read',
    });

    expect(merged.settings.brightness).toBe(70);
    expect(merged.settings.autoLockDelayMs).toBe(300_000);
    // A settings read is authoritative only for the settings section.
    expect(merged.status.unlocked).toBe(false);
  });

  it('uses the complete settings snapshot for a V1 initialize read', () => {
    // BLE initialize can run before SDK event listeners attach, so a
    // device-side change (e.g. language) may already sit in the SDK cache
    // and never appear in changedKeys again. The V1 initialize event still
    // carries the full GetFeatures snapshot and must sync the whole section.
    const currentState = createState({ revision: 1, updatedAt: 1 });
    currentState.settings.language = 'en';

    const incomingState = createState({
      revision: 2,
      updatedAt: 2,
      unlocked: true,
    });
    incomingState.protocol = 'V1';
    incomingState.settings.language = 'zh_hk';

    const merged = mergeDeviceStateEvent({
      currentState,
      incomingState,
      changedKeys: ['status.unlocked'],
      source: 'initialize',
    });

    expect(merged.settings.language).toBe('zh_hk');
    expect(merged.status.unlocked).toBe(true);
  });

  it('syncs settings riding along a V1 settings write', () => {
    // Legacy V1 SDKs patch the cache optimistically after ApplySettings
    // ('settings-write') without a device read-back. The event still carries
    // the cache's full settings (last GetFeatures truth), so a device-side
    // language change known to the cache must reach the DB here as well.
    const currentState = createState({ revision: 1, updatedAt: 1 });
    currentState.settings.language = 'en';
    currentState.settings.autoLockDelayMs = 60_000;

    const incomingState = createState({ revision: 2, updatedAt: 2 });
    incomingState.protocol = 'V1';
    incomingState.settings.language = 'ja';
    incomingState.settings.autoLockDelayMs = 300_000;

    const merged = mergeDeviceStateEvent({
      currentState,
      incomingState,
      changedKeys: ['settings.autoLockDelayMs'],
      source: 'settings-write',
    });

    expect(merged.settings.autoLockDelayMs).toBe(300_000);
    expect(merged.settings.language).toBe('ja');
  });

  it.each([
    {
      mode: 'bootloader',
      changedKeys: ['settings.language'],
      source: 'device-info',
    },
    { mode: 'bootloader', changedKeys: ['settings'], source: 'initialize' },
    { mode: 'romloader', changedKeys: ['*'], source: 'initialize' },
  ] as const)(
    'preserves missing V1 loader settings for $mode / $changedKeys',
    ({ mode, changedKeys, source }) => {
      const currentState = createState();
      currentState.protocol = 'V1';
      currentState.settings.language = 'ja';
      currentState.settings.autoLockDelayMs = 60_000;
      currentState.settings.autoShutdownDelayMs = 120_000;
      currentState.settings.brightness = 50;
      currentState.settings.hapticFeedback = true;
      const incomingState = createState({ revision: 2, updatedAt: 2 });
      incomingState.protocol = 'V1';
      incomingState.status.mode = mode;
      incomingState.settings.brightness = 0;
      incomingState.settings.hapticFeedback = false;
      delete (incomingState.settings as Partial<typeof incomingState.settings>)
        .autoShutdownDelayMs;

      const merged = mergeDeviceStateEvent({
        currentState,
        incomingState,
        changedKeys: [
          ...changedKeys,
          'status.mode',
          'settings.autoLockDelayMs',
          'settings.autoShutdownDelayMs',
          'settings.brightness',
          'settings.hapticFeedback',
        ],
        source,
      });

      expect(merged.settings).toMatchObject({
        language: 'ja',
        autoLockDelayMs: 60_000,
        autoShutdownDelayMs: 120_000,
        brightness: 0,
        hapticFeedback: false,
      });
      expect(merged.status.mode).toBe(mode);
      expect(currentState.settings.brightness).toBe(50);
      expect(incomingState.settings.language).toBeNull();
    },
  );

  it.each(
    (['V1', 'V2'] as const).flatMap((protocol) =>
      (
        [
          {
            mode: 'bootloader',
            changedKeys: ['identity.serialNo', 'identity.bleName'],
          },
          { mode: 'bootloader', changedKeys: ['identity'] },
          { mode: 'romloader', changedKeys: ['*'] },
        ] as const
      ).map((entry) => ({ ...entry, protocol })),
    ),
  )(
    'preserves missing $protocol loader identity for $mode / $changedKeys',
    ({ protocol, mode, changedKeys }) => {
      const currentState = createState();
      currentState.protocol = protocol;
      currentState.identity.serialNo = 'CLASSIC_SERIAL';
      currentState.identity.bleName = 'K3022';
      const incomingState = createState({ revision: 2, updatedAt: 2 });
      incomingState.protocol = protocol;
      incomingState.status.mode = mode;
      incomingState.identity.deviceId = null;
      incomingState.identity.serialNo = '';
      incomingState.identity.bleName = null;

      const merged = mergeDeviceStateEvent({
        currentState,
        incomingState,
        changedKeys: [...changedKeys, 'status.mode'],
        source: 'initialize',
      });

      expect(merged.identity).toMatchObject({
        deviceId: currentState.identity.deviceId,
        serialNo: 'CLASSIC_SERIAL',
        bleName: 'K3022',
      });
      expect(merged.status.mode).toBe(mode);
      expect(incomingState.identity.serialNo).toBe('');
      expect(incomingState.identity.bleName).toBeNull();
    },
  );

  it.each([
    { protocol: 'V1', deviceId: 'OTHER_DEVICE_ID', serialNo: '' },
    { protocol: 'V2', deviceId: 'OTHER_DEVICE_ID', serialNo: '' },
    { protocol: 'V1', deviceId: null, serialNo: 'OTHER_SERIAL' },
    { protocol: 'V2', deviceId: null, serialNo: 'OTHER_SERIAL' },
  ] as const)(
    'does not preserve identity from a conflicting loader ($protocol / $deviceId / $serialNo)',
    ({ protocol, deviceId, serialNo }) => {
      const currentState = createState();
      currentState.protocol = protocol;
      const incomingState = createState({ revision: 2, updatedAt: 2 });
      incomingState.protocol = protocol;
      incomingState.status.mode = 'bootloader';
      incomingState.identity.deviceId = deviceId;
      incomingState.identity.serialNo = serialNo;
      incomingState.identity.bleName = null;

      const merged = mergeDeviceStateEvent({
        currentState,
        incomingState,
        changedKeys: ['identity', 'status.mode'],
        source: 'initialize',
      });

      expect(merged.identity.serialNo).toBe(serialNo);
      expect(merged.identity.bleName).toBeNull();
    },
  );

  it.each(
    (
      [
        { protocol: 'V1', deviceType: EDeviceType.Classic1s },
        { protocol: 'V1', deviceType: EDeviceType.Pro },
        { protocol: 'V2', deviceType: EDeviceType.Pro2 },
        { protocol: 'V2', deviceType: EDeviceType.Neo },
      ] as const
    ).flatMap((entry) =>
      [false, true].map((equalMetadata) => ({ ...entry, equalMetadata })),
    ),
  )(
    'recovers missing $deviceType identity from a firmware read-back (equal metadata: $equalMetadata)',
    ({ protocol, deviceType, equalMetadata }) => {
      const currentState = createState();
      currentState.protocol = protocol;
      currentState.identity.deviceType = deviceType;
      currentState.identity.serialNo = '';
      currentState.identity.bleName = null;
      currentState.settings.language = 'ja';
      const incomingState = createState({
        revision: equalMetadata ? 1 : 2,
        updatedAt: equalMetadata ? 1 : 2,
      });
      incomingState.protocol = protocol;
      incomingState.identity.deviceType = deviceType;
      incomingState.identity.serialNo = 'CLASSIC_SERIAL';
      incomingState.identity.bleName = 'K3022';
      incomingState.identity.label = 'Stale label';
      incomingState.settings.language = 'en';
      incomingState.status.unlocked = true;

      const merged = mergeDeviceStateEvent({
        currentState,
        incomingState,
        changedKeys: equalMetadata ? ['*'] : ['versions.firmware'],
        source: 'device-info',
      });

      expect(merged.identity.serialNo).toBe('CLASSIC_SERIAL');
      expect(merged.identity.bleName).toBe('K3022');
      expect(merged.identity.label).toBe(currentState.identity.label);
      expect(merged.settings.language).toBe('ja');
      expect(merged.status.unlocked).toBe(false);
      expect(currentState.identity.serialNo).toBe('');
      expect(currentState.identity.bleName).toBeNull();
      expect(projectLegacyDeviceFeaturesFromState(merged)).toMatchObject({
        onekey_serial_no: 'CLASSIC_SERIAL',
        onekey_ble_name: 'K3022',
      });
    },
  );

  it.each([
    { protocol: 'V1', incomingProtocol: 'V2', deviceId: 'PRO2_DEVICE_ID' },
    { protocol: 'V1', incomingProtocol: 'V1', deviceId: 'OTHER_DEVICE_ID' },
    { protocol: 'V2', incomingProtocol: 'V2', deviceId: 'OTHER_DEVICE_ID' },
    { protocol: 'V1', incomingProtocol: 'V1', deviceId: null },
    { protocol: 'V2', incomingProtocol: 'V2', deviceId: null },
  ] as const)(
    'does not recover identity without a matching device ($protocol / $incomingProtocol / $deviceId)',
    ({ protocol, incomingProtocol, deviceId }) => {
      const currentState = createState();
      currentState.protocol = protocol;
      currentState.identity.serialNo = '';
      currentState.identity.bleName = null;
      const incomingState = createState({ revision: 2, updatedAt: 2 });
      incomingState.protocol = incomingProtocol;
      incomingState.identity.deviceId = deviceId;

      const merged = mergeDeviceStateEvent({
        currentState,
        incomingState,
        changedKeys: ['versions.firmware'],
        source: 'device-info',
      });

      expect(merged.identity.serialNo).toBe('');
      expect(merged.identity.bleName).toBeNull();
    },
  );

  it.each([
    {
      protocol: 'V1',
      deviceId: null,
      serialNo: 'KNOWN_SERIAL',
      accepted: true,
    },
    {
      protocol: 'V2',
      deviceId: null,
      serialNo: 'KNOWN_SERIAL',
      accepted: true,
    },
    {
      protocol: 'V2',
      deviceId: null,
      serialNo: 'OTHER_SERIAL',
      accepted: false,
    },
    {
      protocol: 'V2',
      deviceId: 'OTHER_DEVICE_ID',
      serialNo: 'KNOWN_SERIAL',
      accepted: false,
    },
  ] as const)(
    'recovers only BLE name through a confirmed serial ($protocol / $deviceId / $serialNo)',
    ({ protocol, deviceId, serialNo, accepted }) => {
      const currentState = createState();
      currentState.protocol = protocol;
      currentState.identity.serialNo = 'KNOWN_SERIAL';
      currentState.identity.bleName = null;
      const incomingState = createState({ revision: 2, updatedAt: 2 });
      incomingState.protocol = protocol;
      incomingState.identity.deviceId = deviceId;
      incomingState.identity.serialNo = serialNo;

      const merged = mergeDeviceStateEvent({
        currentState,
        incomingState,
        changedKeys: ['versions.firmware'],
        source: 'device-info',
      });

      expect(merged.identity.serialNo).toBe('KNOWN_SERIAL');
      expect(merged.identity.bleName).toBe(
        accepted ? incomingState.identity.bleName : null,
      );
    },
  );

  it.each(['V1', 'V2'] as const)(
    'only repairs missing settings on normal V1 firmware read-back (%s)',
    (protocol) => {
      const currentState = createState();
      currentState.protocol = protocol;
      currentState.settings.language = 'ja';
      currentState.settings.autoShutdownDelayMs = 120_000;
      const incomingState = createState({ revision: 2, updatedAt: 2 });
      incomingState.protocol = protocol;
      incomingState.settings.language = 'en';
      incomingState.settings.autoLockDelayMs = 0;
      incomingState.settings.autoShutdownDelayMs = 300_000;
      incomingState.settings.hapticFeedback = false;

      const merged = mergeDeviceStateEvent({
        currentState,
        incomingState,
        changedKeys: ['versions.firmware'],
        source: 'device-info',
      });

      expect(merged.settings).toMatchObject({
        language: 'ja',
        autoLockDelayMs: protocol === 'V1' ? 0 : null,
        autoShutdownDelayMs: 120_000,
        hapticFeedback: protocol === 'V1' ? false : null,
        brightness: null,
      });
    },
  );

  it('only fills missing settings when equal metadata permits a V1 read-back', () => {
    const currentState = createState();
    currentState.protocol = 'V1';
    currentState.settings.autoLockDelayMs = 60_000;
    const incomingState = createState();
    incomingState.protocol = 'V1';
    incomingState.settings.language = 'ja';
    incomingState.settings.autoLockDelayMs = 300_000;
    incomingState.identity.label = 'Stale label';
    incomingState.status.unlocked = true;

    const merged = mergeDeviceStateEvent({
      currentState,
      incomingState,
      changedKeys: ['*'],
      source: 'device-info',
    });

    expect(merged.settings.language).toBe('ja');
    expect(merged.settings.autoLockDelayMs).toBe(60_000);
    expect(merged.identity.label).toBe(currentState.identity.label);
    expect(merged.identity.deviceId).toBe(currentState.identity.deviceId);
    expect(merged.status).toEqual(currentState.status);
  });

  it.each([
    { protocol: 'V1', mode: 'normal' },
    { protocol: 'V2', mode: 'bootloader' },
  ] as const)(
    'keeps existing null semantics for $protocol / $mode',
    ({ protocol, mode }) => {
      const currentState = createState();
      currentState.protocol = protocol;
      currentState.settings.language = 'ja';
      const incomingState = createState({ revision: 2, updatedAt: 2 });
      incomingState.protocol = protocol;
      incomingState.status.mode = mode;

      expect(
        mergeDeviceStateEvent({
          currentState,
          incomingState,
          changedKeys: ['settings.language'],
          source: 'initialize',
        }).settings.language,
      ).toBeNull();
    },
  );

  it('keeps sparse patch semantics for a V2 initialize event', () => {
    const currentState = createState({ revision: 1, updatedAt: 1 });
    currentState.settings.language = 'en';

    const incomingState = createState({ revision: 2, updatedAt: 2 });
    incomingState.settings.language = 'zh_hk';

    const merged = mergeDeviceStateEvent({
      currentState,
      incomingState,
      changedKeys: ['status.unlocked'],
      source: 'initialize',
    });

    expect(merged.settings.language).toBe('en');
  });

  it.each(['V1', 'V2'] as const)(
    'uses %s device-info versions as an authoritative snapshot',
    (protocol) => {
      const currentState = createState({ revision: 1, updatedAt: 1 });
      currentState.protocol = protocol;
      currentState.identity.firmwareType = EFirmwareType.Universal;
      currentState.versions.firmware = '4.16.1';
      currentState.versions.ble = '2.3.4';
      currentState.versions.bootloader = '2.8.2';
      currentState.securityElements = {
        se01: { type: 'old-type', state: 'old-state' },
      };
      currentState.verification = { firmwareHash: 'old-firmware-hash' };

      const incomingState = createState({ revision: 2, updatedAt: 2 });
      incomingState.protocol = protocol;
      incomingState.identity.firmwareType = EFirmwareType.BitcoinOnly;
      incomingState.versions.firmware = '4.21.0';
      incomingState.versions.ble = '2.3.7';
      incomingState.versions.bootloader = '2.8.4';
      incomingState.securityElements = {
        se01: { type: 'new-type', state: 'new-state' },
      };
      incomingState.verification = { firmwareHash: 'new-firmware-hash' };

      const merged = mergeDeviceStateEvent({
        currentState,
        incomingState,
        changedKeys:
          protocol === 'V1'
            ? ['status.unlocked']
            : [
                'status.unlocked',
                'versions.firmware',
                'versions.ble',
                'versions.bootloader',
              ],
        source: 'device-info',
      });

      expect(merged.versions).toEqual(incomingState.versions);
      expect(merged.identity.firmwareType).toBe(EFirmwareType.Universal);
      expect(merged.securityElements).toEqual(currentState.securityElements);
      expect(merged.verification).toEqual(currentState.verification);
    },
  );

  it('keeps sparse V2 device-info events from replacing unmarked versions', () => {
    const currentState = createState({ revision: 1, updatedAt: 1 });
    currentState.versions.firmware = '1.1.0';

    const incomingState = createState({ revision: 2, updatedAt: 2 });
    incomingState.versions.firmware = '1.2.0';

    const merged = mergeDeviceStateEvent({
      currentState,
      incomingState,
      changedKeys: ['status.unlocked'],
      source: 'device-info',
    });

    expect(merged.versions.firmware).toBe('1.1.0');
  });

  it('uses V1 initialize versions as authoritative without replacing other sections', () => {
    const currentState = createState({ revision: 1, updatedAt: 1 });
    currentState.protocol = 'V1';
    currentState.versions.firmware = '4.16.1';
    currentState.capabilities = ['Capability_Bitcoin'];

    const incomingState = createState({ revision: 2, updatedAt: 2 });
    incomingState.protocol = 'V1';
    incomingState.versions.firmware = '4.21.0';
    incomingState.capabilities = ['Capability_BLE'];

    const merged = mergeDeviceStateEvent({
      currentState,
      incomingState,
      changedKeys: ['status.unlocked'],
      source: 'initialize',
    });

    expect(merged.versions).toEqual(incomingState.versions);
    expect(merged.capabilities).toEqual(currentState.capabilities);
  });

  it('does not replace persisted V1 versions with an incomplete snapshot', () => {
    const currentState = createState({ revision: 1, updatedAt: 1 });
    currentState.protocol = 'V1';
    currentState.identity.firmwareType = EFirmwareType.BitcoinOnly;
    currentState.versions.firmware = '4.21.0';
    currentState.versions.ble = '2.3.7';
    currentState.versions.bootloader = '2.8.4';
    currentState.capabilities = ['Capability_Bitcoin'];

    const incomingState = createState({ revision: 2, updatedAt: 2 });
    incomingState.protocol = 'V1';
    incomingState.identity.firmwareType = EFirmwareType.Universal;
    incomingState.versions.firmware = '0.0.0';
    incomingState.versions.ble = null;
    incomingState.versions.bootloader = null;
    incomingState.capabilities = [];

    const merged = mergeDeviceStateEvent({
      currentState,
      incomingState,
      changedKeys: ['status.mode'],
      source: 'device-info',
    });

    expect(merged.versions).toEqual(currentState.versions);
    expect(merged.identity.firmwareType).toBe(EFirmwareType.BitcoinOnly);
    expect(merged.capabilities).toEqual(currentState.capabilities);
  });

  it('keeps sparse patch semantics for non-settings-read events', () => {
    const currentState = createState({ revision: 1, updatedAt: 1 });
    currentState.settings.brightness = 30;
    currentState.settings.autoLockDelayMs = 60_000;

    const incomingState = createState({ revision: 2, updatedAt: 2 });
    incomingState.settings.brightness = 70;
    incomingState.settings.autoLockDelayMs = 300_000;

    const merged = mergeDeviceStateEvent({
      currentState,
      incomingState,
      changedKeys: ['settings.brightness'],
      source: 'settings-write',
    });

    expect(merged.settings.brightness).toBe(70);
    expect(merged.settings.autoLockDelayMs).toBe(60_000);
  });

  it('merges state when structuredClone is unavailable on Hermes', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'structuredClone',
    );
    Object.defineProperty(globalThis, 'structuredClone', {
      configurable: true,
      value: undefined,
    });

    try {
      const merged = mergeDeviceStateEvent({
        currentState: createState(),
        incomingState: createState({
          revision: 2,
          updatedAt: 2,
          unlocked: true,
        }),
        changedKeys: ['status.unlocked'],
      });
      expect(merged.status.unlocked).toBe(true);
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'structuredClone', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'structuredClone');
      }
    }
  });
});
