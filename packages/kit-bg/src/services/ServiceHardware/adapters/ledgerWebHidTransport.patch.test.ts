import assert from 'node:assert';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import {
  DeviceModelId,
  DeviceNotRecognizedError,
  LEDGER_VENDOR_ID,
  NoAccessibleDeviceError,
  StaticDeviceModelDataSource,
  noopLoggerFactory,
} from '@ledgerhq/device-management-kit';
import { transformSync } from '@swc/core';
import { lastValueFrom, skip, toArray } from 'rxjs';

import type { TransportDiscoveredDevice } from '@ledgerhq/device-management-kit';
import type { WebHidTransport } from '@ledgerhq/device-transport-kit-web-hid';
import type { Subscription } from 'rxjs';

const models = new StaticDeviceModelDataSource();
const captureException = jest.fn();

function makeHidDevice(id?: DeviceModelId) {
  const model = id && models.getDeviceModel({ id });
  return {
    vendorId: LEDGER_VENDOR_ID,
    productId: model ? model.usbProductId << 8 : 0x42_42,
    productName: model?.productName ?? 'Unknown Ledger HID',
    open: jest.fn(async () => undefined),
    close: jest.fn(async () => undefined),
  };
}

type IMockHidDevice = ReturnType<typeof makeHidDevice>;
type ITestTransport = Pick<
  WebHidTransport,
  'listenToAvailableDevices' | 'startDiscovering' | 'connect' | 'destroy'
> & {
  updateTransportDiscoveredDevices: () => Promise<void>;
  mapHIDDeviceToTransportDiscoveredDevice: (
    device: IMockHidDevice,
  ) => TransportDiscoveredDevice;
};

// Jest skips this ESM-only package. Compile its local imports too so connect()
// runs the installed sender and state machine against the simulated HID.
function loadEsm(filename: string) {
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), {
    filename,
    jsc: { target: 'es2022' },
    module: { type: 'commonjs' },
  });
  const nodeRequire = createRequire(filename);
  const localRequire = (specifier: string): unknown => {
    if (specifier === '@sentry/minimal') {
      return { captureException };
    }
    if (specifier.startsWith('.')) {
      return loadEsm(path.resolve(path.dirname(filename), `${specifier}.js`));
    }
    return nodeRequire(specifier);
  };
  const moduleExports = {};
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
  const evaluate = new Function('require', 'exports', code) as (
    req: typeof localRequire,
    target: object,
  ) => void;
  evaluate(localRequire, moduleExports);
  return moduleExports;
}

const { WebHidTransport: Transport } = loadEsm(
  path.resolve(
    process.cwd(),
    'node_modules/@ledgerhq/device-transport-kit-web-hid/lib/esm/api/transport/WebHidTransport.js',
  ),
) as {
  WebHidTransport: new (
    ...args: ConstructorParameters<typeof WebHidTransport>
  ) => ITestTransport;
};

describe('@ledgerhq/device-transport-kit-web-hid patch', () => {
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'navigator',
  );
  const getDevices = jest.fn<Promise<IMockHidDevice[]>, []>();
  const requestDevice = jest.fn<
    Promise<IMockHidDevice[]>,
    [HIDDeviceRequestOptions]
  >();
  let hid: EventTarget;
  let transport: ITestTransport;
  let subscription: Subscription | undefined;
  let snapshots: TransportDiscoveredDevice[][];
  let refresh: jest.SpyInstance<Promise<void>, []>;

  beforeEach(() => {
    getDevices.mockReset().mockResolvedValue([]);
    requestDevice.mockReset().mockResolvedValue([]);
    captureException.mockClear();
    hid = Object.assign(new EventTarget(), { getDevices, requestDevice });
    Object.defineProperty(globalThis, 'navigator', {
      value: { hid },
      configurable: true,
    });
    transport = new Transport(models, noopLoggerFactory, jest.fn(), jest.fn());
    refresh = jest.spyOn(transport, 'updateTransportDiscoveredDevices');
    snapshots = [];
  });

  afterEach(() => {
    subscription?.unsubscribe();
    subscription = undefined;
    transport.destroy();
    if (navigatorDescriptor) {
      Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  // Await the actual refresh triggered by the subscription or HID event.
  function latestRefresh() {
    const result = refresh.mock.results.at(-1);
    assert(result?.type === 'return', 'Expected a WebHID refresh');
    return result.value;
  }

  function listen() {
    subscription = transport
      .listenToAvailableDevices()
      .pipe(skip(1))
      .subscribe((devices) => {
        snapshots.push(devices);
      });
    return latestRefresh();
  }

  function latestModels() {
    return snapshots.at(-1)?.map(({ deviceModel }) => deviceModel.id);
  }

  it.each(['enumeration', 'mapping'])(
    'publishes a pending unplug when a later %s fails',
    async (failure) => {
      const flex = makeHidDevice(DeviceModelId.FLEX);
      getDevices.mockResolvedValueOnce([flex]);
      await listen();
      expect(latestModels()).toEqual([DeviceModelId.FLEX]);

      const unplug = Promise.withResolvers<IMockHidDevice[]>();
      getDevices.mockReturnValueOnce(unplug.promise);
      const first = transport.updateTransportDiscoveredDevices();
      const error = new Error('refresh failed');
      if (failure === 'enumeration') {
        getDevices.mockRejectedValueOnce(error);
        await transport.updateTransportDiscoveredDevices();
      } else {
        getDevices.mockResolvedValueOnce([flex]);
        jest
          .spyOn(transport, 'mapHIDDeviceToTransportDiscoveredDevice')
          .mockImplementationOnce(() => {
            throw error;
          });
        await expect(transport.updateTransportDiscoveredDevices()).rejects.toBe(
          error,
        );
      }
      expect(latestModels()).toEqual([DeviceModelId.FLEX]);
      unplug.resolve([]);
      await first;
      expect(latestModels()).toEqual([]);
      expect(requestDevice).not.toHaveBeenCalled();
    },
  );

  it.each(['active', 'passive'])(
    'keeps the selected ID connectable when the %s refresh finishes first',
    async (order) => {
      const flex = makeHidDevice(DeviceModelId.FLEX);
      await listen();
      const active = Promise.withResolvers<IMockHidDevice[]>();
      const started = Promise.withResolvers<void>();
      const passive = Promise.withResolvers<IMockHidDevice[]>();
      requestDevice.mockResolvedValueOnce([flex]);
      getDevices
        .mockImplementationOnce(() => {
          started.resolve();
          return active.promise;
        })
        .mockReturnValueOnce(passive.promise);
      const selection = lastValueFrom(transport.startDiscovering());
      await started.promise;
      const pending = transport.updateTransportDiscoveredDevices();
      if (order === 'passive') {
        passive.resolve([flex]);
        await pending;
      }
      active.resolve([flex]);
      const { id } = await selection;
      const connection = await transport.connect({
        deviceId: id,
        onDisconnect: jest.fn(),
      });
      if (order === 'active') {
        passive.resolve([flex]);
        await pending;
      }
      expect(connection.isRight()).toBe(true);
      expect(flex.open).toHaveBeenCalledTimes(1);
      expect(
        snapshots.map((batch) => batch.map((device) => device.id)),
      ).toEqual(order === 'active' ? [[], [id], [id]] : [[], [id]]);
      expect(requestDevice).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['refresh', 'empty', 'destroy'])(
    'ignores a pending enumeration after %s',
    async (action) => {
      await listen();
      const pending = Promise.withResolvers<IMockHidDevice[]>();
      getDevices.mockReturnValueOnce(pending.promise);
      const first = transport.updateTransportDiscoveredDevices();
      if (action === 'destroy') {
        transport.destroy();
      } else {
        if (action === 'refresh') {
          getDevices.mockResolvedValueOnce([makeHidDevice(DeviceModelId.STAX)]);
        }
        await transport.updateTransportDiscoveredDevices();
      }
      const count = snapshots.length;
      const mapDevice = jest.spyOn(
        transport,
        'mapHIDDeviceToTransportDiscoveredDevice',
      );
      pending.resolve([makeHidDevice(), makeHidDevice(DeviceModelId.NANO_X)]);
      await first;
      expect(mapDevice).not.toHaveBeenCalled();
      expect(snapshots).toHaveLength(count);
      expect(latestModels()).toEqual(
        action === 'refresh' ? [DeviceModelId.STAX] : [],
      );
    },
  );

  it('skips unrecognized 0x2c97 HID devices during cold enumeration and connection events (Scenario A)', async () => {
    const unknown = makeHidDevice();
    const nanoX = makeHidDevice(DeviceModelId.NANO_X);
    const stax = makeHidDevice(DeviceModelId.STAX);
    getDevices
      .mockResolvedValueOnce([unknown, nanoX])
      .mockResolvedValueOnce([unknown, nanoX, stax])
      .mockResolvedValueOnce([unknown, stax]);
    await listen();
    expect(latestModels()).toEqual([DeviceModelId.NANO_X]);

    hid.dispatchEvent(Object.assign(new Event('connect'), { device: stax }));
    await latestRefresh();
    expect(latestModels()).toEqual([DeviceModelId.NANO_X, DeviceModelId.STAX]);

    hid.dispatchEvent(
      Object.assign(new Event('disconnect'), { device: nanoX }),
    );
    await latestRefresh();
    expect(latestModels()).toEqual([DeviceModelId.STAX]);
    expect(captureException).not.toHaveBeenCalled();
  });

  it.each(['recognized', 'unknown'])(
    'handles explicit selection of the %s HID from a mixed list',
    async (choice) => {
      await listen();
      const unknown = makeHidDevice();
      const nanoX = makeHidDevice(DeviceModelId.NANO_X);
      getDevices.mockResolvedValue(
        choice === 'recognized' ? [unknown, nanoX] : [nanoX, unknown],
      );
      requestDevice.mockResolvedValueOnce([
        choice === 'recognized' ? nanoX : unknown,
      ]);
      const selection = lastValueFrom(
        transport.startDiscovering().pipe(toArray()),
      );
      if (choice === 'recognized') {
        const discovered = await selection;
        expect(discovered).toHaveLength(1);
        expect(discovered[0].deviceModel.id).toBe(DeviceModelId.NANO_X);
        expect(discovered[0].id).toBe(snapshots.at(-1)?.[0].id);
      } else {
        await expect(selection).rejects.toBeInstanceOf(
          DeviceNotRecognizedError,
        );
      }
      expect(latestModels()).toEqual([DeviceModelId.NANO_X]);
      expect(captureException).not.toHaveBeenCalled();
    },
  );

  it('preserves NoAccessibleDeviceError when the user cancels requestDevice', async () => {
    await expect(
      lastValueFrom(transport.startDiscovering()),
    ).rejects.toBeInstanceOf(NoAccessibleDeviceError);
    expect(requestDevice).toHaveBeenCalledTimes(1);
    expect(requestDevice).toHaveBeenCalledWith({
      filters: [{ vendorId: LEDGER_VENDOR_ID }],
    });
  });
});
