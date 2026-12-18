import {
  devSettingsPersistAtom,
  firmwareUpdateDevSettingsPersistAtom,
  getDevSettingsNewConfirmLayout,
  getDevSettingsPerpsLiquidationMapEnabled,
  getDevSettingsSkipInsufficientBalanceCheck,
  getDevSettingsSwapGasAccountApproveSequenceEnabled,
  getGatedFirmwareUpdateDevSetting,
} from './devSettings';

jest.mock('../utils', () => ({
  globalAtom: jest.fn(() => ({
    target: { get: jest.fn(), set: jest.fn() },
    use: jest.fn(),
  })),
  globalAtomComputed: jest.fn(() => ({ target: {}, use: jest.fn() })),
  globalAtomComputedRW: jest.fn(() => ({ target: {}, use: jest.fn() })),
}));

const mockedDevSettings = jest.mocked(devSettingsPersistAtom.get);
const mockedFirmwareDevSettings = jest.mocked(
  firmwareUpdateDevSettingsPersistAtom.get,
);

describe('getGatedFirmwareUpdateDevSetting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reads the value only while global developer mode is enabled', async () => {
    mockedDevSettings.mockResolvedValue({ enabled: true, settings: {} });
    mockedFirmwareDevSettings.mockResolvedValue({
      usePreReleaseConfig: true,
    } as never);

    await expect(
      getGatedFirmwareUpdateDevSetting('usePreReleaseConfig'),
    ).resolves.toBe(true);
  });

  it('never leaks a stale value once developer mode is off', async () => {
    // The persisted firmware settings may still hold `true` from an earlier
    // session; the global gate must win.
    mockedDevSettings.mockResolvedValue({ enabled: false, settings: {} });
    mockedFirmwareDevSettings.mockResolvedValue({
      usePreReleaseConfig: true,
    } as never);

    await expect(
      getGatedFirmwareUpdateDevSetting('usePreReleaseConfig'),
    ).resolves.toBeUndefined();
    expect(mockedFirmwareDevSettings).not.toHaveBeenCalled();
  });

  it('returns undefined for a disabled firmware setting under developer mode', async () => {
    mockedDevSettings.mockResolvedValue({ enabled: true, settings: {} });
    mockedFirmwareDevSettings.mockResolvedValue({
      usePreReleaseConfig: false,
    } as never);

    await expect(
      getGatedFirmwareUpdateDevSetting('usePreReleaseConfig'),
    ).resolves.toBe(false);
  });
});

describe('getDevSettingsNewConfirmLayout', () => {
  it('gives everyone the redesigned confirm page', () => {
    expect(getDevSettingsNewConfirmLayout({ enabled: false })).toBe(true);
    expect(
      getDevSettingsNewConfirmLayout({ enabled: false, settings: {} }),
    ).toBe(true);
    expect(
      getDevSettingsNewConfirmLayout({ enabled: true, settings: {} }),
    ).toBe(true);
  });

  it('goes back to the previous page only for a developer who asks for it', () => {
    expect(
      getDevSettingsNewConfirmLayout({
        enabled: true,
        settings: { legacyConfirmLayout: true },
      }),
    ).toBe(false);
    // A value left over from a session with dev mode on does not count once
    // dev mode is off.
    expect(
      getDevSettingsNewConfirmLayout({
        enabled: false,
        settings: { legacyConfirmLayout: true },
      }),
    ).toBe(true);
  });
});

describe('getDevSettingsSkipInsufficientBalanceCheck', () => {
  const settings = {
    alwaysSignOnlySendTx: true,
    skipInsufficientBalanceCheckWhenSignOnly: true,
  };

  it('skips the check when both settings are on under developer mode', () => {
    expect(
      getDevSettingsSkipInsufficientBalanceCheck({ enabled: true, settings }),
    ).toBe(true);
  });

  it('keeps the check when the tx would be broadcast', () => {
    expect(
      getDevSettingsSkipInsufficientBalanceCheck({
        enabled: true,
        settings: { ...settings, alwaysSignOnlySendTx: false },
      }),
    ).toBe(false);
  });

  it('keeps the check when the setting is off', () => {
    expect(
      getDevSettingsSkipInsufficientBalanceCheck({
        enabled: true,
        settings: { alwaysSignOnlySendTx: true },
      }),
    ).toBe(false);
  });

  it('keeps the check once developer mode is off', () => {
    expect(
      getDevSettingsSkipInsufficientBalanceCheck({ enabled: false, settings }),
    ).toBe(false);
  });
});

describe('getDevSettingsSwapGasAccountApproveSequenceEnabled (OK-68612)', () => {
  it('is on by default while developer mode is enabled', () => {
    expect(
      getDevSettingsSwapGasAccountApproveSequenceEnabled({ enabled: true }),
    ).toBe(true);
    expect(
      getDevSettingsSwapGasAccountApproveSequenceEnabled({
        enabled: true,
        settings: {},
      }),
    ).toBe(true);
  });

  it('can be turned off from the dev settings', () => {
    expect(
      getDevSettingsSwapGasAccountApproveSequenceEnabled({
        enabled: true,
        settings: { disableSwapGasAccountApproveSequence: true },
      }),
    ).toBe(false);
  });

  it('is never on outside developer mode', () => {
    expect(
      getDevSettingsSwapGasAccountApproveSequenceEnabled({
        enabled: false,
        settings: { disableSwapGasAccountApproveSequence: false },
      }),
    ).toBe(false);
  });
});

describe('getDevSettingsPerpsLiquidationMapEnabled (OK-67764)', () => {
  it('is off by default, also in developer mode', () => {
    expect(getDevSettingsPerpsLiquidationMapEnabled({ enabled: true })).toBe(
      false,
    );
    expect(
      getDevSettingsPerpsLiquidationMapEnabled({ enabled: true, settings: {} }),
    ).toBe(false);
  });

  it('is on once its switch is turned on in developer mode', () => {
    expect(
      getDevSettingsPerpsLiquidationMapEnabled({
        enabled: true,
        settings: { enablePerpsLiquidationMap: true },
      }),
    ).toBe(true);
  });

  it('is never on outside developer mode', () => {
    // The switch keeps its value while developer mode is off.
    expect(
      getDevSettingsPerpsLiquidationMapEnabled({
        enabled: false,
        settings: { enablePerpsLiquidationMap: true },
      }),
    ).toBe(false);
  });
});
