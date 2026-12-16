/** @jest-environment jsdom */

import { renderHook, waitFor } from '@testing-library/react';

import { useConfirmGlyph } from './useConfirmGlyph';

const mockState = {
  settings: { isBiologyAuthSwitchOn: true, protectCreateTransaction: false },
  password: { webAuthCredentialId: '' },
  isLocked: false,
  hasCachedPassword: false,
  isSupport: true,
  authTypes: [2],
};

jest.mock('expo-local-authentication', () => ({
  AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isExtension: false, isDesktopWin: false },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: {
      hasCachedPassword: async () => mockState.hasCachedPassword,
    },
  },
}));
jest.mock(
  '@onekeyhq/kit-bg/src/services/ServicePassword/biologyAuthUtils',
  () => ({
    biologyAuthUtils: {
      isSupportBiologyAuth: async () => mockState.isSupport,
      getBiologyAuthType: async () => mockState.authTypes,
    },
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [mockState.settings],
  usePasswordPersistAtom: () => [mockState.password],
  useAppIsLockedAtom: () => [mockState.isLocked],
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  // A plain async runner: the real hook's focus and polling are not under test.
  const { useEffect, useState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (
      run: () => Promise<unknown>,
      deps: unknown[],
      options: { initResult?: unknown },
    ) => {
      const [result, setResult] = useState(options.initResult);
      useEffect(() => {
        let isAlive = true;
        void run().then((value) => {
          if (isAlive) {
            setResult(value);
          }
        });
        return () => {
          isAlive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { result };
    },
  };
});

const SOFTWARE = "hd-1--m/44'/60'/0'/0/0";

function glyphOf(accountId = SOFTWARE, isEnabled = true) {
  return renderHook(() => useConfirmGlyph({ accountId, isEnabled }));
}

describe('useConfirmGlyph', () => {
  beforeEach(() => {
    mockState.settings = {
      isBiologyAuthSwitchOn: true,
      protectCreateTransaction: false,
    };
    mockState.password = { webAuthCredentialId: '' };
    mockState.isLocked = false;
    mockState.hasCachedPassword = false;
    mockState.isSupport = true;
    mockState.authTypes = [2];
  });

  it('shows the face when the password is not remembered and Face ID asks', async () => {
    const { result } = glyphOf();
    await waitFor(() => expect(result.current).toBe('FaceIdOutline'));
  });

  it('shows the finger when the device reads fingerprints', async () => {
    mockState.authTypes = [1];
    const { result } = glyphOf();
    await waitFor(() => expect(result.current).toBe('TouchIdOutline'));
  });

  it('shows nothing when the remembered password signs', async () => {
    mockState.hasCachedPassword = true;
    const { result } = glyphOf();
    await waitFor(() => expect(result.current).toBeUndefined());
  });

  it('shows the face when Protection asks every time, even with the password remembered', async () => {
    mockState.hasCachedPassword = true;
    mockState.settings = {
      isBiologyAuthSwitchOn: true,
      protectCreateTransaction: true,
    };
    const { result } = glyphOf();
    await waitFor(() => expect(result.current).toBe('FaceIdOutline'));
  });

  it('shows nothing when the password itself asks', async () => {
    mockState.settings = {
      isBiologyAuthSwitchOn: false,
      protectCreateTransaction: false,
    };
    const { result: off } = glyphOf();
    await waitFor(() => expect(off.current).toBeUndefined());
    mockState.settings = {
      isBiologyAuthSwitchOn: true,
      protectCreateTransaction: false,
    };
    mockState.isSupport = false;
    const { result: unsupported } = glyphOf();
    await waitFor(() => expect(unsupported.current).toBeUndefined());
  });

  it('shows the device for a hardware wallet, and nothing on the old layout', () => {
    expect(glyphOf("hw-abc--m/44'/60'/0'/0/0").result.current).toBe(
      'OnekeyDeviceCustom',
    );
    expect(glyphOf(SOFTWARE, false).result.current).toBeUndefined();
  });
});
