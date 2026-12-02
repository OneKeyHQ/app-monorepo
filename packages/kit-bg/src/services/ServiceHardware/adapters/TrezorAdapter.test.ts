import { EDeviceType } from '@onekeyfe/hd-shared';
import {
  DEVICE,
  EConnectorInteraction,
  HardwareErrorCode,
  UI_REQUEST,
  UI_RESPONSE,
} from '@onekeyfe/hwk-adapter-core';

import localDb from '@onekeyhq/kit-bg/src/dbs/local/localDb';
import type { IDBDevice } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EThirdPartyHardwareUiAction,
  type IThirdPartyHardwareUiState,
  thirdPartyHardwareUiStateAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { TrezorAdapter } from './TrezorAdapter';

import type { IHardwareWallet } from './types';

jest.mock('@onekeyhq/kit-bg/src/dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    getAllDevices: jest.fn(),
    getDevice: jest.fn(),
    getDeviceByQuery: jest.fn(),
    updateThirdPartyDeviceFeatures: jest.fn(),
    updateDeviceThpCredentials: jest.fn(),
    updateDeviceBleConnectIdAndCleanStaleAliases: jest.fn(),
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  // The real enum: its members are dashed wire strings
  // ('ui-event-ledger-searching'), and a hand-written stub keyed by member
  // name asserted values production never emits.
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms');
  jest
    .spyOn(actual.thirdPartyHardwareUiStateAtom, 'set')
    .mockResolvedValue(undefined);
  jest
    .spyOn(actual.thirdPartyBleBindingAtom, 'set')
    .mockResolvedValue(undefined);
  return actual;
});

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    hardware: {
      sdkLog: {
        log: jest.fn(),
        uiEvent: jest.fn(),
      },
    },
  },
}));

const mockedLocalDb = jest.mocked(localDb);
const mockedThirdPartyHardwareUiStateAtom = jest.mocked(
  thirdPartyHardwareUiStateAtom,
);
let currentUiState: IThirdPartyHardwareUiState | undefined;

describe('TrezorAdapter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    currentUiState = undefined;
    mockedThirdPartyHardwareUiStateAtom.set.mockImplementation(
      async (value) => {
        currentUiState =
          typeof value === 'function' ? value(currentUiState) : value;
      },
    );
    mockedLocalDb.getAllDevices.mockResolvedValue({ devices: [] });
    mockedLocalDb.getDevice.mockRejectedValue(new Error('not found'));
  });

  it('renders SDK-selected BLE candidates without running an App-side binding probe', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((name: string, listener: (event: unknown) => void) =>
        listeners.set(name, listener),
      ),
    } as unknown as IHardwareWallet;
    const adapter = new TrezorAdapter(hw);
    const uiEvent = jest.fn();
    adapter.onUiEvent(uiEvent);
    listeners.get(UI_REQUEST.REQUEST_SELECT_DEVICE)?.({
      payload: {
        devices: [
          { connectId: 'ble-candidate', connectionType: 'ble', model: 'T3W1' },
        ],
      },
    });
    expect(uiEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: EThirdPartyHardwareUiAction.requestDeviceSelection,
        payload: expect.objectContaining({
          vendor: 'trezor',
          deviceSearchTargets: [
            expect.objectContaining({ searchTargetId: 'ble-candidate' }),
          ],
        }),
      }),
    );
    expect(mockedLocalDb.getDeviceByQuery.mock.calls).toHaveLength(0);
  });

  /** Drive every listener the adapter registered for one SDK event. */
  function createBindingHw() {
    const listeners: [string, (event: unknown) => void][] = [];
    const hw = {
      on: jest.fn((name: string, listener: (event: unknown) => void) => {
        listeners.push([name, listener]);
      }),
      uiResponse: jest.fn(),
      cancel: jest.fn(),
    };
    const emit = (name: string, payload: unknown) => {
      listeners
        .filter(([registered]) => registered === name)
        .forEach(([, listener]) => listener({ type: name, payload }));
    };
    return {
      hw: hw as unknown as IHardwareWallet,
      emit,
      uiResponse: hw.uiResponse,
    };
  }

  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

  async function requestBinding({
    emit,
    identityVendor = 'trezor',
    selectionRequestId = 'request-1',
    extra,
  }: {
    emit: (name: string, payload: unknown) => void;
    identityVendor?: string;
    selectionRequestId?: string;
    extra?: Record<string, string>;
  }) {
    emit(UI_REQUEST.REQUEST_SELECT_DEVICE, {
      requestId: 'request-1',
      bindingSessionId: 'session-1',
      scanning: true,
      context: { kind: 'bind-connection', transport: 'ble' },
      devices: [],
    });
    await flush();
    emit(UI_REQUEST.DEVICE_BINDING_STATUS, {
      selectionRequestId: 'request-1',
      status: 'verifying',
    });
    await flush();
    emit(UI_REQUEST.REQUEST_SAVE_DEVICE_BINDING, {
      requestId: 'save-1',
      selectionRequestId,
      connection: { transport: 'ble', connectId: 'new-ble' },
      identity: {
        vendor: identityVendor,
        type: 'deviceId',
        value: 'expected-device',
      },
      extra,
    });
    await flush();
  }

  it.each([
    'missing-extra',
    'missing-request',
    'wrong-record',
    'wrong-identity',
    'wrong-vendor',
  ])('does not persist an unqualified binding (%s)', async (scenario) => {
    const { hw, emit, uiResponse } = createBindingHw();
    const adapter = new TrezorAdapter(hw);
    jest.spyOn(adapter, 'flushThpCredentials').mockResolvedValue(undefined);
    mockedLocalDb.getDevice.mockResolvedValue({
      id: scenario === 'wrong-record' ? 'another-record' : 'db-device',
      vendor: scenario === 'wrong-vendor' ? 'ledger' : 'trezor',
      deviceId:
        scenario === 'wrong-identity' ? 'another-device' : 'expected-device',
    } as IDBDevice);

    await requestBinding({
      emit,
      identityVendor: scenario === 'wrong-vendor' ? 'ledger' : 'trezor',
      selectionRequestId:
        scenario === 'missing-request' ? 'another-request' : 'request-1',
      extra:
        scenario === 'missing-extra' ? undefined : { dbDeviceId: 'db-device' },
    });

    expect(
      mockedLocalDb.updateDeviceBleConnectIdAndCleanStaleAliases.mock.calls,
    ).toHaveLength(0);
    expect(mockedLocalDb.getDeviceByQuery.mock.calls).toHaveLength(0);
    if (scenario === 'missing-extra' || scenario === 'missing-request')
      expect(mockedLocalDb.getDevice.mock.calls).toHaveLength(0);
    // Only a failed identity check means the user is holding another device;
    // everything else here is the request no longer being ours to answer.
    expect(uiResponse).toHaveBeenCalledWith({
      type: UI_RESPONSE.RECEIVE_SAVE_DEVICE_BINDING,
      payload: {
        requestId: 'save-1',
        saved: false,
        reason: scenario === 'wrong-identity' ? 'mismatch' : 'skipped',
      },
    });
  });

  it('persists a verified binding and acknowledges it to the SDK', async () => {
    const { hw, emit, uiResponse } = createBindingHw();
    const adapter = new TrezorAdapter(hw);
    const flushThp = jest
      .spyOn(adapter, 'flushThpCredentials')
      .mockResolvedValue(undefined);
    mockedLocalDb.getDevice.mockResolvedValue({
      id: 'db-device',
      vendor: 'trezor',
      deviceId: 'expected-device',
    } as IDBDevice);
    mockedLocalDb.updateDeviceBleConnectIdAndCleanStaleAliases.mockResolvedValue(
      { cleanedRecordIds: [] },
    );

    await requestBinding({ emit, extra: { dbDeviceId: 'db-device' } });

    expect(
      mockedLocalDb.updateDeviceBleConnectIdAndCleanStaleAliases.mock.calls,
    ).toEqual([
      [
        expect.objectContaining({
          dbDeviceId: 'db-device',
          bleConnectId: 'new-ble',
          verifiedDeviceId: 'expected-device',
        }),
      ],
    ]);
    expect(flushThp).toHaveBeenCalledWith('expected-device', {
      connectId: 'new-ble',
    });
    expect(uiResponse).toHaveBeenCalledWith({
      type: UI_RESPONSE.RECEIVE_SAVE_DEVICE_BINDING,
      payload: { requestId: 'save-1', saved: true },
    });
  });

  it('only clears Trezor UI for the interaction that currently owns it', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
    };
    const adapter = new TrezorAdapter(hw as never) as unknown as {
      activeOperationId?: string;
    };
    adapter.activeOperationId = 'hwk-trezor-current';

    listeners.get('operation-ended')?.({
      payload: { operationId: 'hwk-trezor-stale' },
    });
    expect(mockedThirdPartyHardwareUiStateAtom.set).not.toHaveBeenCalled();

    listeners.get('operation-ended')?.({
      payload: { operationId: 'hwk-trezor-current' },
    });
    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith(
      expect.any(Function),
    );
  });

  it('shows a reconnect request when Trezor asks for device connection', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      uiResponse: jest.fn(),
    };

    const adapter = new TrezorAdapter(hw as never);
    expect(adapter.vendor).toBe('trezor');
    expect(adapter.supportsAllNetworkGetAddress).toBe(true);
    listeners.get(UI_REQUEST.REQUEST_DEVICE_CONNECT)?.({
      payload: {
        vendor: 'trezor',
        reason: 'device-not-found',
        message: 'Please connect and unlock your Trezor device',
      },
    });

    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith(
      expect.objectContaining({
        action: EThirdPartyHardwareUiAction.requestDeviceNotFound,
        vendor: 'trezor',
        payload: expect.objectContaining({
          reason: 'device-not-found',
          message: 'Please connect and unlock your Trezor device',
        }),
      }),
    );
    expect(hw.uiResponse).not.toHaveBeenCalled();
  });

  it('surfaces the THP pairing dialog while identifying a BLE candidate', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      uiResponse: jest.fn(),
      cancel: jest.fn(),
    };

    const adapter = new TrezorAdapter(hw as never);
    expect(adapter.vendor).toBe('trezor');
    listeners.get(UI_REQUEST.REQUEST_TREZOR_THP_PAIRING)?.({
      payload: { connectId: 'BLE_X' },
    });

    // A device whose THP credential was invalidated asks to pair exactly like
    // an unknown one, so cancelling here rejected the user's OWN device and
    // deadlocked the rebind. Identity is settled by the post-handshake
    // device_id comparison, which needs this dialog to complete.
    expect(hw.cancel).not.toHaveBeenCalled();
    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith(
      expect.objectContaining({
        action: EThirdPartyHardwareUiAction.requestTrezorThpPairing,
      }),
    );
  });

  it('cleans up registry-owned SDK event subscription on reset', async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const disposeSdkEvents = jest.fn();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      uiResponse: jest.fn(),
      dispose: jest.fn(),
    };

    const adapter = new TrezorAdapter(hw as never, disposeSdkEvents);
    await adapter.reset();

    expect(disposeSdkEvents).toHaveBeenCalledTimes(1);
    expect(hw.dispose).toHaveBeenCalledTimes(1);
  });

  it('updates Trezor features when the SDK emits features', async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      uiResponse: jest.fn(),
    };
    const features = {
      vendor: 'trezor.io',
      device_id: 'TREZOR-FEATURES-DEVICE-ID',
      model: 'Safe 7',
      internal_model: 'T3W1',
    };
    const adapter = new TrezorAdapter(hw as never);
    expect(adapter.vendor).toBe('trezor');

    listeners.get('features')?.({
      device: {
        connectId: 'A37803C61D8DCB1542D7AEE7',
        deviceId: 'TREZOR-FEATURES-DEVICE-ID',
        features,
      },
    });
    await Promise.resolve();

    expect(
      mockedLocalDb.updateThirdPartyDeviceFeatures.mock.calls,
    ).toContainEqual([
      {
        vendor: 'trezor',
        features,
      },
    ]);
  });

  it('keeps explicit empty-passphrase requests on the auto-empty path', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      uiResponse: jest.fn(),
    };
    const adapter = new TrezorAdapter(hw as never);
    expect(adapter.vendor).toBe('trezor');

    listeners.get(UI_REQUEST.REQUEST_PASSPHRASE)?.({
      payload: {
        connectId: 'TREZOR-USB',
        useEmptyPassphrase: true,
      },
    });

    expect(hw.uiResponse).toHaveBeenCalledWith({
      type: UI_RESPONSE.RECEIVE_PASSPHRASE,
      payload: { value: '' },
    });
    expect(mockedThirdPartyHardwareUiStateAtom.set).not.toHaveBeenCalledWith(
      expect.objectContaining({
        action: EThirdPartyHardwareUiAction.requestTrezorPassphrase,
      }),
    );
  });

  it('routes passphrase requests to UI unless useEmptyPassphrase is explicit', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      uiResponse: jest.fn(),
    };
    const adapter = new TrezorAdapter(hw as never);
    expect(adapter.vendor).toBe('trezor');

    listeners.get(UI_REQUEST.REQUEST_PASSPHRASE)?.({
      payload: {
        connectId: 'TREZOR-USB',
      },
    });

    expect(hw.uiResponse).not.toHaveBeenCalledWith({
      type: UI_RESPONSE.RECEIVE_PASSPHRASE,
      payload: { value: '' },
    });
    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith({
      action: EThirdPartyHardwareUiAction.requestTrezorPassphrase,
      uiRequestId: expect.any(String),
      vendor: 'trezor',
      payload: {
        connectId: 'TREZOR-USB',
      },
    });
  });

  it('passes passphraseState from passphrase requests to Trezor passphrase UI', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      uiResponse: jest.fn(),
    };
    const adapter = new TrezorAdapter(hw as never);
    expect(adapter.vendor).toBe('trezor');

    listeners.get(UI_REQUEST.REQUEST_PASSPHRASE)?.({
      payload: {
        connectId: 'TREZOR-USB',
        passphraseState: 'PASSPHRASE_STATE',
      },
    });

    expect(hw.uiResponse).not.toHaveBeenCalledWith({
      type: UI_RESPONSE.RECEIVE_PASSPHRASE,
      payload: { value: '' },
    });
    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith({
      action: EThirdPartyHardwareUiAction.requestTrezorPassphrase,
      uiRequestId: expect.any(String),
      vendor: 'trezor',
      payload: {
        connectId: 'TREZOR-USB',
        passphraseState: 'PASSPHRASE_STATE',
      },
    });
  });

  it('maps generic Trezor confirm-on-device ui-events to the confirm toast', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      uiResponse: jest.fn(),
    };

    const adapter = new TrezorAdapter(hw as never);
    expect(adapter.vendor).toBe('trezor');
    mockedThirdPartyHardwareUiStateAtom.set.mockClear();

    listeners.get('ui-event')?.({
      type: EConnectorInteraction.ConfirmOnDevice,
    });

    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith({
      action: EThirdPartyHardwareUiAction.confirmOnDevice,
      uiRequestId: expect.any(String),
      vendor: 'trezor',
    });
  });

  it('promotes post-connect device info into connectDevice payload', async () => {
    const features = {
      device_id: 'DEVICE-1',
      vendor: 'trezor',
      internal_model: 'T3W1',
      model: 'Safe 7',
    };
    const hw = {
      on: jest.fn(),
      connectDevice: jest.fn().mockResolvedValue({
        success: true,
        payload: { sessionId: 'session-1' },
      }),
      getDeviceInfo: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          connectId: 'USB-1',
          deviceId: 'DEVICE-1',
          model: 'Safe 7',
          modelName: 'Trezor Safe 7',
          label: 'Trezor Safe 7',
          firmwareVersion: '2.8.0',
          raw: {
            features,
          },
        },
      }),
    };
    const adapter = new TrezorAdapter(hw as never);

    const result = await adapter.connectDevice('USB-1');

    expect(result).toMatchObject({
      success: true,
      payload: {
        connectId: 'USB-1',
        deviceId: 'DEVICE-1',
        model: 'T3W1',
        modelName: 'Trezor Safe 7',
        label: 'Trezor Safe 7',
        firmwareVersion: '2.8.0',
        features,
      },
    });
  });

  it('does not expose Trezor transport id as connected firmware deviceId', async () => {
    const hw = {
      on: jest.fn(),
      connectDevice: jest.fn().mockResolvedValue({
        success: true,
        payload: { sessionId: 'session-1' },
      }),
      getDeviceInfo: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          connectId: 'A37803C61D8DCB1542D7AEE7',
          deviceId: 'A37803C61D8DCB1542D7AEE7',
          model: 'T3W1',
          modelName: 'Trezor Safe 7',
          raw: {
            features: {
              vendor: 'trezor',
              internal_model: 'T3W1',
            },
          },
        },
      }),
    };
    const adapter = new TrezorAdapter(hw as never);

    const result = await adapter.connectDevice('A37803C61D8DCB1542D7AEE7');

    expect(result).toMatchObject({
      success: true,
      payload: {
        connectId: 'A37803C61D8DCB1542D7AEE7',
        deviceId: '',
      },
    });
  });

  it('buffers THP credentials from SDK event by firmware device id', async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const features = {
      device_id: 'TREZOR-FEATURES-DEVICE-ID',
      vendor: 'trezor',
      internal_model: 'T3W1',
    };
    const credentials = [{ credential: 'credential-1' }];
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      connectDevice: jest.fn().mockResolvedValue({
        success: true,
        payload: { sessionId: 'session-1' },
      }),
      getDeviceInfo: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          connectId: 'BLE-EPHEMERAL-CONNECT-ID',
          deviceId: 'TREZOR-FEATURES-DEVICE-ID',
          model: 'T3W1',
          modelName: 'Trezor Safe 7',
          raw: { features },
        },
      }),
    };
    mockedLocalDb.getDeviceByQuery.mockResolvedValue({
      id: 'db-device-1',
      name: 'Trezor Safe 7',
      features: '{}',
      connectId: 'BLE-EPHEMERAL-CONNECT-ID',
      uuid: 'device-uuid-1',
      deviceId: 'TREZOR-FEATURES-DEVICE-ID',
      deviceType: EDeviceType.Unknown,
      settingsRaw: '{}',
      createdAt: 0,
      updatedAt: 0,
    } satisfies IDBDevice);
    const adapter = new TrezorAdapter(hw as never);

    await adapter.connectDevice('BLE-EPHEMERAL-CONNECT-ID');
    listeners.get(DEVICE.TREZOR_THP_CREDENTIALS_CHANGED)?.({
      payload: {
        connectId: 'BLE-EPHEMERAL-CONNECT-ID',
        deviceId: 'TREZOR-FEATURES-DEVICE-ID',
        credentials,
      },
    });
    await adapter.flushThpCredentials('TREZOR-FEATURES-DEVICE-ID');

    expect(mockedLocalDb.getDeviceByQuery.mock.calls).toContainEqual([
      {
        featuresDeviceId: 'TREZOR-FEATURES-DEVICE-ID',
        vendor: 'trezor',
      },
    ]);
    expect(mockedLocalDb.updateDeviceThpCredentials.mock.calls).toContainEqual([
      {
        dbDeviceId: 'db-device-1',
        credentials,
      },
    ]);
  });

  it('clears persisted THP credentials the device rejected', async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
    };
    mockedLocalDb.getDeviceByQuery.mockResolvedValue({
      id: 'db-device-1',
      name: 'Trezor Safe 7',
      features: '{}',
      connectId: 'TREZOR-FEATURES-DEVICE-ID',
      uuid: '',
      deviceId: 'TREZOR-FEATURES-DEVICE-ID',
      deviceType: EDeviceType.Unknown,
      settingsRaw: '{"thpCredentials":[{"credential":"stale"}]}',
      createdAt: 0,
      updatedAt: 0,
    } satisfies IDBDevice);
    const adapter = new TrezorAdapter(hw as never);

    listeners.get(DEVICE.TREZOR_THP_CREDENTIALS_CHANGED)?.({
      payload: {
        connectId: 'TREZOR-FEATURES-DEVICE-ID',
        deviceId: 'TREZOR-FEATURES-DEVICE-ID',
        credentials: [],
      },
    });
    await adapter.flushThpCredentials('TREZOR-FEATURES-DEVICE-ID');

    expect(mockedLocalDb.updateDeviceThpCredentials.mock.calls).toContainEqual([
      { dbDeviceId: 'db-device-1', credentials: [] },
    ]);
  });

  it('persists THP credentials by connectId when SDK event deviceId is the scan id', async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const credentials = [{ credential: 'credential-1' }];
    let dbRecordExists = false;
    const dbDevice = {
      id: 'db-device-1',
      name: 'Trezor Safe 7',
      features: '{"vendor":"trezor"}',
      connectId: 'A37803C61D8DCB1542D7AEE7',
      uuid: '',
      deviceId: 'A37803C61D8DCB1542D7AEE7',
      deviceType: EDeviceType.Unknown,
      settingsRaw:
        '{"inputPinOnSoftware":false,"vendor":"trezor","vendorModel":"Safe 7","vendorModelName":"Safe 7"}',
      createdAt: 0,
      updatedAt: 0,
      usbConnectId: 'A37803C61D8DCB1542D7AEE7',
    } satisfies IDBDevice;
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
    };
    mockedLocalDb.getDeviceByQuery.mockImplementation(async (query) => {
      if (
        dbRecordExists &&
        'connectId' in query &&
        query.connectId === 'A37803C61D8DCB1542D7AEE7'
      ) {
        return dbDevice;
      }
      return undefined;
    });
    const adapter = new TrezorAdapter(hw as never);

    listeners.get(DEVICE.TREZOR_THP_CREDENTIALS_CHANGED)?.({
      payload: {
        connectId: 'A37803C61D8DCB1542D7AEE7',
        deviceId: 'A37803C61D8DCB1542D7AEE7',
        credentials,
      },
    });
    await Promise.resolve();
    expect(mockedLocalDb.updateDeviceThpCredentials.mock.calls).toHaveLength(0);

    dbRecordExists = true;
    await adapter.flushThpCredentials('TREZOR-FEATURES-DEVICE-ID', {
      connectId: 'A37803C61D8DCB1542D7AEE7',
    });

    expect(mockedLocalDb.getDeviceByQuery.mock.calls).toContainEqual([
      {
        featuresDeviceId: 'TREZOR-FEATURES-DEVICE-ID',
        vendor: 'trezor',
      },
    ]);
    expect(mockedLocalDb.getDeviceByQuery.mock.calls).toContainEqual([
      {
        connectId: 'A37803C61D8DCB1542D7AEE7',
        vendor: 'trezor',
      },
    ]);
    expect(mockedLocalDb.updateDeviceThpCredentials.mock.calls).toContainEqual([
      {
        dbDeviceId: 'db-device-1',
        credentials,
      },
    ]);
  });

  it('maps THP credentials buffered by connectId to the post-features device id', async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const credentials = [{ credential: 'credential-1' }];
    let dbRecordExists = false;
    const features = {
      device_id: 'TREZOR-FEATURES-DEVICE-ID',
      vendor: 'trezor',
      internal_model: 'T3W1',
    };
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      connectDevice: jest.fn().mockResolvedValue({
        success: true,
        payload: { sessionId: 'session-1' },
      }),
      getDeviceInfo: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          connectId: 'A37803C61D8DCB1542D7AEE7',
          deviceId: 'A37803C61D8DCB1542D7AEE7',
          model: 'T3W1',
          modelName: 'Trezor Safe 7',
          raw: { features },
        },
      }),
    };
    mockedLocalDb.getDeviceByQuery.mockImplementation(async (query) => {
      if (
        dbRecordExists &&
        'featuresDeviceId' in query &&
        query.featuresDeviceId === 'TREZOR-FEATURES-DEVICE-ID'
      ) {
        return {
          id: 'db-device-1',
          name: 'Trezor Safe 7',
          features: JSON.stringify(features),
          connectId: 'A37803C61D8DCB1542D7AEE7',
          uuid: '',
          deviceId: 'TREZOR-FEATURES-DEVICE-ID',
          deviceType: EDeviceType.Unknown,
          settingsRaw: '{}',
          createdAt: 0,
          updatedAt: 0,
          usbConnectId: 'A37803C61D8DCB1542D7AEE7',
        } satisfies IDBDevice;
      }
      return undefined;
    });
    const adapter = new TrezorAdapter(hw as never);

    listeners.get(DEVICE.TREZOR_THP_CREDENTIALS_CHANGED)?.({
      payload: {
        connectId: 'A37803C61D8DCB1542D7AEE7',
        deviceId: 'A37803C61D8DCB1542D7AEE7',
        credentials,
      },
    });
    await adapter.connectDevice('A37803C61D8DCB1542D7AEE7');
    dbRecordExists = true;
    await adapter.flushThpCredentials('TREZOR-FEATURES-DEVICE-ID');

    expect(mockedLocalDb.getDeviceByQuery.mock.calls).toContainEqual([
      {
        featuresDeviceId: 'TREZOR-FEATURES-DEVICE-ID',
        vendor: 'trezor',
      },
    ]);
    expect(mockedLocalDb.updateDeviceThpCredentials.mock.calls).toContainEqual([
      {
        dbDeviceId: 'db-device-1',
        credentials,
      },
    ]);
  });

  it('resets Trezor adapter state when search requests resetSession', async () => {
    const hw = {
      on: jest.fn(),
      searchDevices: jest.fn().mockResolvedValue([]),
      resetState: jest.fn(),
    };
    const adapter = new TrezorAdapter(hw as never);

    await adapter.searchDevices({ resetSession: true });

    expect(hw.resetState).toHaveBeenCalledTimes(1);
    expect(hw.searchDevices).toHaveBeenCalledWith({ resetSession: true });
  });

  it('passes waitForAllTransports to the HWK Trezor search call', async () => {
    const hw = {
      on: jest.fn(),
      searchDevices: jest.fn().mockResolvedValue([]),
    };
    const adapter = new TrezorAdapter(hw as never);

    await adapter.searchDevices({ waitForAllTransports: true });

    expect(hw.searchDevices).toHaveBeenCalledWith({
      waitForAllTransports: true,
    });
  });

  it('does not show global searching UI while Trezor searchDevices is pending', async () => {
    let resolveSearch: (devices: unknown[]) => void = () => undefined;
    const searchPromise = new Promise<unknown[]>((resolve) => {
      resolveSearch = resolve;
    });
    const hw = {
      on: jest.fn(),
      searchDevices: jest.fn().mockReturnValue(searchPromise),
    };
    const adapter = new TrezorAdapter(hw as never);

    const promise = adapter.searchDevices();

    expect(mockedThirdPartyHardwareUiStateAtom.set).not.toHaveBeenCalled();

    resolveSearch([]);
    await promise;

    expect(mockedThirdPartyHardwareUiStateAtom.set).not.toHaveBeenCalled();
  });

  it('filters Trezor searchDevices by requested transport type', async () => {
    const hw = {
      on: jest.fn(),
      searchDevices: jest.fn().mockResolvedValue([
        { connectId: 'usb-1', connectionType: 'usb' },
        { connectId: 'ble-1', connectionType: 'ble' },
      ]),
    };
    const adapter = new TrezorAdapter(hw as never);

    const devices = await adapter.searchDevices({ transportType: 'ble' });

    expect(devices).toEqual([{ connectId: 'ble-1', connectionType: 'ble' }]);
  });

  it('returns search targets through the filtered Trezor discovery path', async () => {
    const hw = {
      on: jest.fn(),
      searchDeviceTargets: jest.fn().mockResolvedValue([
        {
          searchTargetId: 'BLE-1',
          searchTargetReusePolicy: 'current-discovery',
          vendor: 'trezor',
          connectionType: 'ble',
          kind: 'physical',
          model: 'T3W1',
        },
      ]),
    };
    const adapter = new TrezorAdapter(hw as never);

    await expect(
      adapter.searchDeviceTargets({ transportType: 'ble' }),
    ).resolves.toEqual([
      expect.objectContaining({
        searchTargetId: 'BLE-1',
        searchTargetReusePolicy: 'current-discovery',
        vendor: 'trezor',
        connectionType: 'ble',
        kind: 'physical',
      }),
    ]);
    expect(hw.searchDeviceTargets).toHaveBeenCalledWith({
      transportType: 'ble',
    });
  });

  it('connects through the Trezor path and returns an interaction id', async () => {
    const features = { device_id: 'TREZOR-DEVICE-ID' };
    const hw = {
      on: jest.fn(),
      connectDevice: jest.fn().mockResolvedValue({
        success: true,
        payload: 'hwk-trezor-interaction',
      }),
      getDeviceInfo: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          connectId: 'USB-1',
          deviceId: 'USB-1',
          connectionType: 'usb',
          model: 'T3W1',
          firmwareVersion: '2.8.0',
          raw: { features },
        },
      }),
    };
    const adapter = new TrezorAdapter(hw as never);

    await expect(adapter.connectDevice('USB-1')).resolves.toEqual({
      success: true,
      payload: {
        operationId: 'hwk-trezor-interaction',
        connectId: 'USB-1',
        deviceId: 'TREZOR-DEVICE-ID',
        connectionType: 'usb',
        model: 'T3W1',
        modelName: undefined,
        label: undefined,
        firmwareVersion: '2.8.0',
        features,
        raw: { features },
      },
    });
    expect(hw.connectDevice).toHaveBeenCalledWith('USB-1');
    expect(hw.getDeviceInfo).toHaveBeenCalledWith('hwk-trezor-interaction', '');
  });

  it('shows connecting UI while Trezor connectDevice is pending', async () => {
    let resolveConnect: (result: unknown) => void = () => undefined;
    const connectPromise = new Promise<unknown>((resolve) => {
      resolveConnect = resolve;
    });
    const hw = {
      on: jest.fn(),
      connectDevice: jest.fn().mockReturnValue(connectPromise),
    };
    const adapter = new TrezorAdapter(hw as never);

    const promise = adapter.connectDevice('USB-1');

    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith({
      action: EThirdPartyHardwareUiAction.connecting,
      uiRequestId: expect.any(String),
      vendor: 'trezor',
    });

    resolveConnect({
      success: false,
      payload: { code: 10_100, error: 'Device not found' },
    });
    await promise;

    expect(currentUiState).toBeUndefined();
  });

  it('shows processing UI while direct Trezor SDK calls are pending', async () => {
    let resolveMethod: (result: unknown) => void = () => undefined;
    const methodPromise = new Promise<unknown>((resolve) => {
      resolveMethod = resolve;
    });
    const hw = {
      on: jest.fn(),
      evmGetAddress: jest.fn().mockReturnValue(methodPromise),
    };
    const adapter = new TrezorAdapter(hw as never);
    mockedThirdPartyHardwareUiStateAtom.set.mockClear();

    const promise = adapter.hw.evmGetAddress('USB-1', 'DEVICE-1', {
      path: "m/44'/60'/0'/0/0",
      showOnDevice: false,
    });

    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith({
      action: EThirdPartyHardwareUiAction.processing,
      uiRequestId: expect.any(String),
      vendor: 'trezor',
    });

    resolveMethod({
      success: true,
      payload: {
        address: '0x1',
      },
    });
    await promise;

    expect(currentUiState).toBeUndefined();
  });

  it('restores processing after a Trezor confirm-on-device interaction completes while the SDK call is still pending', async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    let resolveMethod: (result: unknown) => void = () => undefined;
    const methodPromise = new Promise<unknown>((resolve) => {
      resolveMethod = resolve;
    });
    const hw = {
      on: jest.fn((eventName: string, listener: (event: unknown) => void) => {
        listeners.set(eventName, listener);
      }),
      evmGetAddress: jest.fn().mockReturnValue(methodPromise),
    };
    const adapter = new TrezorAdapter(hw as never);
    mockedThirdPartyHardwareUiStateAtom.set.mockClear();

    const promise = adapter.hw.evmGetAddress('USB-1', 'DEVICE-1', {
      path: "m/44'/60'/0'/0/0",
      showOnDevice: true,
    });

    listeners.get('ui-event')?.({
      type: EConnectorInteraction.ConfirmOnDevice,
    });
    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenLastCalledWith({
      action: EThirdPartyHardwareUiAction.confirmOnDevice,
      uiRequestId: expect.any(String),
      vendor: 'trezor',
    });

    const confirmationRequestId = currentUiState?.uiRequestId;
    listeners.get('ui-event')?.({
      type: EConnectorInteraction.InteractionComplete,
    });
    expect(currentUiState?.uiRequestId).not.toBe(confirmationRequestId);
    expect(currentUiState).toEqual({
      action: EThirdPartyHardwareUiAction.processing,
      uiRequestId: expect.any(String),
      vendor: 'trezor',
    });

    resolveMethod({
      success: true,
      payload: {
        address: '0x1',
      },
    });
    await promise;

    expect(currentUiState).toBeUndefined();
  });

  it.each([
    {
      methodName: 'deviceSettings',
      call: (adapter: TrezorAdapter) =>
        adapter.deviceSettings('USB-1', { label: 'New label' }),
    },
    {
      methodName: 'setBrightness',
      call: (adapter: TrezorAdapter) =>
        adapter.setBrightness('USB-1', { value: 75 }),
    },
    {
      methodName: 'changePin',
      call: (adapter: TrezorAdapter) =>
        adapter.changePin('USB-1', { remove: false }),
    },
    {
      methodName: 'wipeDevice',
      call: (adapter: TrezorAdapter) => adapter.wipeDevice('USB-1'),
    },
  ] as const)(
    'shows processing UI while Trezor $methodName is pending',
    async ({ methodName, call }) => {
      let resolveMethod: (result: unknown) => void = () => undefined;
      const methodPromise = new Promise<unknown>((resolve) => {
        resolveMethod = resolve;
      });
      const hw = {
        on: jest.fn(),
        [methodName]: jest.fn().mockReturnValue(methodPromise),
      };
      const adapter = new TrezorAdapter(hw as never);

      const promise = call(adapter);

      expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith({
        action: EThirdPartyHardwareUiAction.processing,
        uiRequestId: expect.any(String),
        vendor: 'trezor',
      });

      resolveMethod({
        success: true,
        payload: {},
      });
      await promise;

      expect(currentUiState).toBeUndefined();
    },
  );
});

describe('TrezorAdapter connectDevice zombie-link teardown', () => {
  // A dead link left behind gets reused by the next attempt, which then talks
  // into it and reports "Malformed protocol format" until the app restarts.
  // Every non-success exit must release it, not just an unsuccessful Response.
  const bleBridge = { disconnect: jest.fn() };

  beforeEach(() => {
    bleBridge.disconnect.mockReset().mockResolvedValue(undefined);
    (
      globalThis as {
        window?: { desktopApi?: { thirdPartyBle?: unknown } };
      }
    ).window = { desktopApi: { thirdPartyBle: bleBridge } };
  });

  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('releases the link when connectDevice returns a failure', async () => {
    const hw = {
      on: jest.fn(),
      connectDevice: jest
        .fn()
        .mockResolvedValue({ success: false, payload: { code: 10_309 } }),
    };
    const adapter = new TrezorAdapter(hw as never);

    await adapter.connectDevice('BLE-1');

    expect(bleBridge.disconnect).toHaveBeenCalledWith('BLE-1');
  });

  it('releases the link when connectDevice throws', async () => {
    const hw = {
      on: jest.fn(),
      connectDevice: jest.fn().mockRejectedValue(new Error('boom')),
    };
    const adapter = new TrezorAdapter(hw as never);

    await expect(adapter.connectDevice('BLE-2')).rejects.toThrow('boom');

    expect(bleBridge.disconnect).toHaveBeenCalledWith('BLE-2');
  });

  it('releases the link when getDeviceInfo fails after the link came up', async () => {
    const hw = {
      on: jest.fn(),
      connectDevice: jest.fn().mockResolvedValue({
        success: true,
        payload: 'hwk-trezor-interaction',
      }),
      getDeviceInfo: jest
        .fn()
        .mockResolvedValue({ success: false, payload: { code: 10_000 } }),
      releaseOperation: jest.fn().mockResolvedValue(undefined),
    };
    const adapter = new TrezorAdapter(hw as never);

    await adapter.connectDevice('BLE-3');

    expect(hw.releaseOperation).toHaveBeenCalledWith('hwk-trezor-interaction');
    expect(bleBridge.disconnect).toHaveBeenCalledWith('BLE-3');
  });

  it('keeps the link on a successful connect', async () => {
    const hw = {
      on: jest.fn(),
      connectDevice: jest
        .fn()
        .mockResolvedValue({ success: true, payload: { sessionId: 's' } }),
      getDeviceInfo: jest.fn().mockResolvedValue({
        success: true,
        payload: {
          connectId: 'BLE-4',
          deviceId: 'DEVICE-4',
          raw: { features: { device_id: 'DEVICE-4' } },
        },
      }),
    };
    const adapter = new TrezorAdapter(hw as never);

    await adapter.connectDevice('BLE-4');

    expect(bleBridge.disconnect).not.toHaveBeenCalled();
  });
});
describe('TrezorAdapter USB DeviceNotFound retry and unlock prompt recovery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('retries silently twice before prompting when a replugged Trezor enumerates late', async () => {
    const evmGetAddress = jest
      .fn()
      .mockResolvedValueOnce({
        success: false,
        payload: { code: HardwareErrorCode.DeviceNotFound, error: 'not found' },
      })
      .mockResolvedValueOnce({
        success: false,
        payload: { code: HardwareErrorCode.DeviceNotFound, error: 'not found' },
      })
      .mockResolvedValueOnce({
        success: true,
        payload: { address: '0xrecovered' },
      });
    const hw = {
      on: jest.fn(),
      uiResponse: jest.fn(),
      cancel: jest.fn(),
      evmGetAddress,
    };
    const adapter = new TrezorAdapter(hw as never);

    const promise = adapter.hw.evmGetAddress('usb-1', 'trezor-dev-1', {
      path: "m/44'/60'/0'/0/0",
    });

    await jest.advanceTimersByTimeAsync(1600);
    await expect(promise).resolves.toEqual({
      success: true,
      payload: { address: '0xrecovered' },
    });
    expect(evmGetAddress).toHaveBeenCalledTimes(3);
    expect(mockedThirdPartyHardwareUiStateAtom.set).not.toHaveBeenCalledWith(
      expect.objectContaining({
        action: EThirdPartyHardwareUiAction.requestDeviceNotFound,
      }),
    );
  });

  it('prompts connect-and-unlock after scan retries and succeeds once user unlocks and confirms', async () => {
    const deviceNotFound = {
      success: false,
      payload: { code: HardwareErrorCode.DeviceNotFound, error: 'not found' },
    };
    const evmGetAddress = jest
      .fn()
      .mockResolvedValueOnce(deviceNotFound)
      .mockResolvedValueOnce(deviceNotFound)
      .mockResolvedValueOnce(deviceNotFound)
      .mockResolvedValueOnce({
        success: true,
        payload: { address: '0xunlocked' },
      });
    const hw = {
      on: jest.fn(),
      uiResponse: jest.fn(),
      cancel: jest.fn(),
      evmGetAddress,
    };
    const adapter = new TrezorAdapter(hw as never);

    const promise = adapter.hw.evmGetAddress('usb-1', 'trezor-dev-1', {
      path: "m/44'/60'/0'/0/0",
    });

    await jest.advanceTimersByTimeAsync(1600);
    expect(evmGetAddress).toHaveBeenCalledTimes(3);
    expect(mockedThirdPartyHardwareUiStateAtom.set).toHaveBeenCalledWith(
      expect.objectContaining({
        action: EThirdPartyHardwareUiAction.requestDeviceNotFound,
        vendor: 'trezor',
        payload: expect.objectContaining({ reason: 'device-not-found' }),
      }),
    );

    adapter.uiResponse({
      type: UI_RESPONSE.RECEIVE_DEVICE_CONNECT,
      payload: { confirmed: true },
    });
    await expect(promise).resolves.toEqual({
      success: true,
      payload: { address: '0xunlocked' },
    });
    expect(evmGetAddress).toHaveBeenCalledTimes(4);
    expect(hw.uiResponse).not.toHaveBeenCalled();
  });

  it('returns UserAborted when the user dismisses the unlock prompt or cancels during retry', async () => {
    const deviceNotFound = {
      success: false,
      payload: { code: HardwareErrorCode.DeviceNotFound, error: 'not found' },
    };
    const evmGetAddress = jest.fn().mockResolvedValue(deviceNotFound);
    const hw = {
      on: jest.fn(),
      uiResponse: jest.fn(),
      cancel: jest.fn(),
      evmGetAddress,
    };
    const adapter = new TrezorAdapter(hw as never);

    const promptPromise = adapter.hw.evmGetAddress('usb-1', 'trezor-dev-1', {
      path: "m/44'/60'/0'/0/0",
    });
    await jest.advanceTimersByTimeAsync(1600);
    adapter.uiResponse({
      type: UI_RESPONSE.RECEIVE_DEVICE_CONNECT,
      payload: { confirmed: false },
    });
    await expect(promptPromise).resolves.toMatchObject({
      success: false,
      payload: { code: HardwareErrorCode.UserAborted },
    });

    const delayPromise = adapter.hw.evmGetAddress('usb-1', 'trezor-dev-1', {
      path: "m/44'/60'/0'/0/0",
    });
    await jest.advanceTimersByTimeAsync(100);
    adapter.cancel();
    await expect(delayPromise).resolves.toMatchObject({
      success: false,
      payload: { code: HardwareErrorCode.UserAborted },
    });
  });
});
