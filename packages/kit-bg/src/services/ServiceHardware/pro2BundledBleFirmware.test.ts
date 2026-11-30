import {
  buildFindMyDevFirmwareHashes,
  buildPro2CoprocessorFirmwareUpdateParams,
  decodePro2BleFirmwareBase64,
  inspectPro2BleFirmwareBase64,
  pickFindMyDevDeviceSettings,
} from './pro2BundledBleFirmware';

function encodePackage(magic: string, packageType: string) {
  const bytes = Buffer.alloc(24);
  bytes.write(magic, 0, 'utf8');
  bytes.write(packageType, 8, 'utf8');
  bytes[16] = 24;
  bytes[17] = 0;
  bytes[18] = 1;
  return bytes.toString('base64');
}

describe('bundled Pro 2 Bluetooth firmware', () => {
  test('decodes a coprocessor package without extra buffer bytes', () => {
    const binary = decodePro2BleFirmwareBase64(encodePackage('OKPP', 'COPR'));

    expect(binary.byteLength).toBe(24);
    expect(new Uint8Array(binary).subarray(0, 4)).toEqual(
      Uint8Array.from(Buffer.from('OKPP')),
    );
  });

  test('reads the package version from the header', () => {
    expect(inspectPro2BleFirmwareBase64(encodePackage('OKPP', 'COPR'))).toEqual(
      { version: '1.0.24', byteLength: 24 },
    );
  });

  test('rejects a raw Bluetooth image', () => {
    expect(() =>
      decodePro2BleFirmwareBase64(encodePackage('5283', 'COPR')),
    ).toThrow('signed coprocessor package');
  });

  test('asks firmwareUpdateV4 to install only the coprocessor', () => {
    const binary = new ArrayBuffer(4);

    expect(buildPro2CoprocessorFirmwareUpdateParams(binary)).toEqual({
      platform: 'native',
      targetsToUpdate: ['coprocessor'],
      coprocessorBinary: binary,
    });
  });
});

describe('Find My dev device settings', () => {
  test('keeps only name, brightness, auto-lock and auto shutdown', () => {
    expect(
      pickFindMyDevDeviceSettings({
        label: 'Pro 2',
        brightness: 50,
        hapticFeedback: false,
        tapToWake: null,
        bleEnabled: false,
        language: 'en',
        autoLockDelayMs: 60_000,
        autoShutdownDelayMs: 600_000,
      }),
    ).toEqual({
      label: 'Pro 2',
      brightness: 50,
      autoLockDelayMs: 60_000,
      autoShutdownDelayMs: 600_000,
    });
  });
});

describe('Find My dev firmware hashes', () => {
  test('pairs hashes with build ids and versions, skipping empty parts', () => {
    expect(
      buildFindMyDevFirmwareHashes({
        verification: {
          bleHash: 'aa11',
          bleBuildId: 'b1',
          firmwareHash: 'ff22',
          boardHash: '',
        },
        versions: { ble: '1.0.24', firmware: '1.0.3', board: '1.0.0' },
      }),
    ).toEqual([
      {
        key: 'firmware',
        label: 'Firmware',
        version: '1.0.3',
        buildId: undefined,
        hash: 'ff22',
      },
      {
        key: 'ble',
        label: 'Bluetooth',
        version: '1.0.24',
        buildId: 'b1',
        hash: 'aa11',
      },
    ]);
    expect(buildFindMyDevFirmwareHashes({ verification: undefined })).toEqual(
      [],
    );
  });
});
