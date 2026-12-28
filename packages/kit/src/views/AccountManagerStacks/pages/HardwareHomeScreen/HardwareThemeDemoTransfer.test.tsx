/** @jest-environment jsdom */
// cspell:words readback Readback

import { EDeviceType, HardwareErrorCode } from '@onekeyfe/hd-shared';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import type { IDBDevice } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  OneKeyHardwareError,
  OneKeyLocalError,
  UserCancelFromOutside,
} from '@onekeyhq/shared/src/errors';
import { convertDeviceError } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { PRO2_THEME_HERO_ICON_SLOTS } from '@onekeyhq/shared/src/hardware/themeSdkTypes';
import { EAccountManagerStacksRoutes } from '@onekeyhq/shared/src/routes';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import {
  confirmDeviceThemeReadback,
  stagePendingDeviceTheme,
  useCurrentDeviceTheme,
} from './hardwareThemeDemo';
import HardwareThemeDemoModal from './HardwareThemeDemoModal';
import {
  buildThemeUploadParamsForPreset,
  colorThemeIds,
  featuredThemeIds,
  presetForGuid,
  themeGuidById,
  themeIds,
} from './hardwareThemeDemoPresets';
import HardwareThemeDemoError, {
  useThemeDemoTransfer,
} from './HardwareThemeDemoTransfer';

const mockDispatch = jest.fn<void, [unknown]>();
const mockSetDeviceTheme = jest.fn<
  Promise<{
    applied: boolean;
    readbackConfirmed: boolean;
    activeThemeGuid: string | null;
  }>,
  [unknown]
>();
const mockResetDeviceTheme = jest.fn<
  Promise<{
    applied: boolean;
    readbackConfirmed: boolean;
    activeThemeGuid: string | null;
  }>,
  [unknown]
>();
const mockReadBackDeviceTheme = jest.fn<
  Promise<{
    verified?: boolean;
    activeThemeGuid: string | null;
    unlocked?: boolean;
  }>,
  [unknown]
>();
const mockDeviceStageUserClose = jest.fn<Promise<void>, []>(
  async () => undefined,
);
const mockBuildCustomThemeIconBase64 = jest.fn<
  Promise<string>,
  [{ url: unknown }]
>(async ({ url }) => `base64:${String(url)}`);

let mockGlobalStage: {
  step?: string;
  payload?: {
    deviceProgress?: { progress: number; totalBytes?: number };
  };
} = { step: 'off' };

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Container = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  );
  return {
    Page: Object.assign(Container, {
      Header: () => null,
      Body: Container,
      Footer: ({
        onConfirm,
        confirmButtonProps,
      }: {
        onConfirm: () => void;
        confirmButtonProps: { disabled: boolean };
      }) => (
        <button
          type="button"
          disabled={confirmButtonProps.disabled}
          onClick={onConfirm}
        >
          Confirm
        </button>
      ),
    }),
    DeviceStage: () => null,
    useDeviceStageExitPolicy: () => ({}),
    useDeviceStageEscapeOwner: jest.fn(),
    useMedia: () => ({ gtMd: true }),
    usePageNavigation: () => ({ pop: jest.fn() }),
    Image: ({ accessibilityLabel }: { accessibilityLabel: string }) => (
      <span>{accessibilityLabel}</span>
    ),
    XStack: Container,
    YStack: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => React.createElement('div', { 'data-testid': testID }, children),
    SizableText: ({ children }: { children?: React.ReactNode }) =>
      React.createElement('span', null, children),
    usePreventRemove: jest.fn(),
  };
});

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock('./HardwareThemeDemoPicker', () => () => null);

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  dispatch: (action: unknown) => mockDispatch(action),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDeviceStageAtom: () => [mockGlobalStage, jest.fn()],
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHardware: {
      setDeviceTheme: (params: unknown) => mockSetDeviceTheme(params),
      resetDeviceTheme: (params: unknown) => mockResetDeviceTheme(params),
      readBackDeviceTheme: (params: unknown) => mockReadBackDeviceTheme(params),
    },
    serviceHardwareUI: {
      deviceStageUserClose: () => mockDeviceStageUserClose(),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/deviceHomeScreenUtils', () => ({
  __esModule: true,
  default: {
    buildCustomThemeIconBase64: (params: { url: unknown }) =>
      mockBuildCustomThemeIconBase64(params),
  },
}));

function expectedHeroIcons() {
  return Object.fromEntries(
    PRO2_THEME_HERO_ICON_SLOTS.map((slot) => [
      slot,
      expect.stringContaining('base64:'),
    ]),
  );
}

function buildRealDevice(suffix: string): IDBDevice {
  return {
    id: `db-${suffix}`,
    uuid: `uuid-${suffix}`,
    deviceId: `dev-${suffix}`,
    connectId: `conn-${suffix}`,
    deviceType: EDeviceType.Pro2,
    vendor: EHardwareVendor.onekey,
    name: 'OneKey Pro 2',
    features: '{}',
    settingsRaw: '{}',
    createdAt: 0,
    updatedAt: 0,
  } as IDBDevice;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('hardware theme packages', () => {
  it('keeps color swatches separate from featured previews', () => {
    expect(colorThemeIds).toEqual([
      'default',
      'orange',
      'green',
      'pink',
      'aqua',
      'lilac',
      'butter',
      'cherry',
    ]);
    expect(featuredThemeIds).toEqual([
      'softies',
      'noir',
      'studio',
      'kuro',
      'pitlane',
      'binance',
    ]);
    expect(new Set(Object.values(themeGuidById)).size).toBe(themeIds.length);
  });

  it.each(themeIds.filter((id) => id !== 'default'))(
    'ships every firmware slot for %s',
    async (id) => {
      mockBuildCustomThemeIconBase64.mockClear();
      const params = await buildThemeUploadParamsForPreset(id);
      expect(Object.keys(params.heroIcons ?? {})).toEqual(
        PRO2_THEME_HERO_ICON_SLOTS,
      );
      expect(mockBuildCustomThemeIconBase64).toHaveBeenCalledTimes(9);
      expect(params.heroIcons).toEqual(expectedHeroIcons());
      expect(params.portfolioGradient).toBe(id !== 'noir' && id !== 'studio');
      expect(presetForGuid(params.guid)).toBe(id);
    },
  );

  it('ignores a stale GUID when confirming an upgrade of the same preset', () => {
    const device = buildRealDevice('upgrade-readback');
    const oldGuid = 'b86cc246-33e2-4c55-a56a-daedf8f0354f';
    expect(presetForGuid(oldGuid)).toBe('orange');
    stagePendingDeviceTheme(device, 'orange');
    expect(
      confirmDeviceThemeReadback({ device, activeThemeGuid: oldGuid }).verified,
    ).toBe(false);
    expect(
      confirmDeviceThemeReadback({
        device,
        activeThemeGuid: themeGuidById.orange,
      }),
    ).toEqual({ verified: true, activeId: 'orange' });
  });
});

describe('HardwareThemeDemoError', () => {
  it('renders apply vs readback error copy', () => {
    const { rerender } = render(<HardwareThemeDemoError errorKind="apply" />);
    expect(screen.getByText('Could not apply theme')).toBeTruthy();

    rerender(<HardwareThemeDemoError errorKind="readback" />);
    expect(screen.getByText('Theme status unknown')).toBeTruthy();
    expect(
      screen.getByText('Reconnect your device to check which theme is active.'),
    ).toBeTruthy();

    rerender(<HardwareThemeDemoError errorKind="readback" isRealDevice />);
    expect(
      screen.getByText(
        'Select Retry to read the active theme from your device without uploading again.',
      ),
    ).toBeTruthy();
  });
});

describe('useThemeDemoTransfer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGlobalStage = { step: 'off' };
    globalThis.localStorage?.clear();
    if (typeof globalThis.TextEncoder === 'undefined') {
      globalThis.TextEncoder = class {
        encode(input: string) {
          return Uint8Array.from(Buffer.from(input, 'utf8'));
        }
      } as unknown as typeof TextEncoder;
    }
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('tracks simulator transfer flow through confirm, progress, restart, and readback', async () => {
    jest.useFakeTimers();
    const onConfirmed = jest.fn();
    const { result } = renderHook(() => useThemeDemoTransfer({ onConfirmed }));

    expect(result.current.stage).toBe('idle');

    act(() => {
      result.current.start('orange');
    });
    expect(result.current.stage).toBe('confirming');

    act(() => {
      result.current.confirm();
    });
    expect(result.current.stage).toBe('sending');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(12_000);
    });

    expect(result.current.stage).toBe('success');
    expect(onConfirmed).toHaveBeenCalledTimes(1);
    expect(
      globalThis.localStorage?.getItem(
        'onekey.demo.hardware-theme.pro2-theme-demo',
      ),
    ).toBe('orange');
  });

  it('returns simulator flow to idle on reject', () => {
    const { result } = renderHook(() => useThemeDemoTransfer());

    act(() => {
      result.current.start('orange');
    });
    expect(result.current.stage).toBe('confirming');

    act(() => {
      result.current.reject();
    });
    expect(result.current.stage).toBe('idle');
  });

  it('maps global DeviceStage progress and calls setDeviceTheme on real devices', async () => {
    const device = buildRealDevice('progress');
    const deferred = createDeferred<{
      applied: boolean;
      readbackConfirmed: boolean;
      activeThemeGuid: string | null;
    }>();
    mockSetDeviceTheme.mockReturnValueOnce(deferred.promise);
    const onConfirmed = jest.fn();

    const { result, rerender } = renderHook(() =>
      useThemeDemoTransfer({
        device,
        iconSize: { width: 255, height: 255, radius: 0 },
        onConfirmed,
      }),
    );

    await act(async () => {
      result.current.start('orange');
    });
    expect(result.current.stage).toBe('confirming');

    mockGlobalStage = {
      step: 'processing',
      payload: {
        deviceProgress: { progress: 64.4, totalBytes: 1024 },
      },
    };
    rerender();
    expect(result.current.stage).toBe('sending');
    expect(result.current.progress).toBe(64);

    mockGlobalStage = { step: 'processing' };
    rerender();
    expect(result.current.stage).toBe('saving');

    await act(async () => {
      deferred.resolve({
        applied: true,
        readbackConfirmed: true,
        activeThemeGuid: themeGuidById.orange,
      });
      await Promise.resolve();
    });

    expect(mockSetDeviceTheme).toHaveBeenCalledWith({
      dbDeviceId: device.id,
      themeParams: expect.objectContaining({
        guid: themeGuidById.orange,
        name: 'Horizon Orange',
        version: '1.1',
        portfolioGradient: true,
        heroIcons: expectedHeroIcons(),
      }),
    });
    expect(result.current.stage).toBe('success');
    expect(result.current.progress).toBe(100);
    expect(onConfirmed).toHaveBeenCalledTimes(1);
  });

  it('encodes featured hero icons via buildCustomThemeIconBase64', async () => {
    const device = buildRealDevice('softies');
    mockSetDeviceTheme.mockResolvedValueOnce({
      applied: true,
      readbackConfirmed: true,
      activeThemeGuid: themeGuidById.softies,
    });

    const { result } = renderHook(() =>
      useThemeDemoTransfer({
        device,
        iconSize: { width: 255, height: 255, radius: 0 },
      }),
    );

    await act(async () => {
      result.current.start('softies');
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockBuildCustomThemeIconBase64).toHaveBeenCalledTimes(9);
    expect(mockSetDeviceTheme).toHaveBeenCalledWith({
      dbDeviceId: device.id,
      themeParams: expect.objectContaining({
        guid: themeGuidById.softies,
        name: 'Softies',
        version: '1.1',
        heroIcons: expectedHeroIcons(),
      }),
    });
  });

  it('calls resetDeviceTheme when switching back to default', async () => {
    const device = buildRealDevice('reset');
    mockResetDeviceTheme.mockResolvedValueOnce({
      applied: true,
      readbackConfirmed: true,
      activeThemeGuid: null,
    });

    const { result } = renderHook(() => useThemeDemoTransfer({ device }));

    await act(async () => {
      result.current.start('default');
      await Promise.resolve();
    });

    expect(mockResetDeviceTheme).toHaveBeenCalledWith({
      dbDeviceId: device.id,
    });
    expect(mockSetDeviceTheme).not.toHaveBeenCalled();
    expect(result.current.stage).toBe('success');
  });

  it('reverts cleanly to idle and notifies onCancelled on hardware user cancellation', async () => {
    const device = buildRealDevice('cancel');
    const onCancelled = jest.fn();
    mockSetDeviceTheme.mockRejectedValueOnce(
      new OneKeyHardwareError({
        code: HardwareErrorCode.ActionCancelled,
        payload: {
          code: HardwareErrorCode.ActionCancelled,
          error: 'Cancelled on device',
        },
        message: 'Cancelled on device',
      }),
    );

    const { result } = renderHook(() =>
      useThemeDemoTransfer({ device, onCancelled }),
    );

    await act(async () => {
      result.current.start('orange');
      await Promise.resolve();
    });

    expect(result.current.stage).toBe('idle');
    expect(onCancelled).toHaveBeenCalledTimes(1);

    mockSetDeviceTheme.mockRejectedValueOnce(new UserCancelFromOutside());
    await act(async () => {
      result.current.start('orange');
      await Promise.resolve();
    });

    expect(result.current.stage).toBe('idle');
    expect(onCancelled).toHaveBeenCalledTimes(2);
  });

  it.each([
    HardwareErrorCode.DeviceInterruptedFromOutside,
    HardwareErrorCode.CallQueueActionCancelled,
  ])(
    'keeps an interrupted transfer visible and verifies before retrying (%s)',
    async (code) => {
      const device = buildRealDevice(`interrupted-${code}`);
      const onCancelled = jest.fn();
      mockSetDeviceTheme.mockRejectedValueOnce(
        convertDeviceError({ code, error: 'Interrupted' }),
      );
      const { result } = renderHook(() =>
        useThemeDemoTransfer({ device, onCancelled }),
      );
      await act(async () => {
        result.current.start('orange');
      });
      expect(result.current.stage).toBe('error');
      expect(result.current.errorKind).toBe('readback');
      expect(result.current.interrupted).toBe(true);
      expect(onCancelled).not.toHaveBeenCalled();
      mockReadBackDeviceTheme.mockResolvedValueOnce({
        verified: true,
        activeThemeGuid: themeGuidById.orange,
      });
      await act(async () => {
        result.current.retry();
      });
      expect(mockReadBackDeviceTheme).toHaveBeenCalledTimes(1);
      expect(mockSetDeviceTheme).toHaveBeenCalledTimes(1);
      expect(result.current.stage).toBe('success');
    },
  );

  it('honors the original device user cancel even if the wrapper code is shared', async () => {
    mockSetDeviceTheme.mockRejectedValueOnce(
      convertDeviceError({
        code: HardwareErrorCode.DeviceInterruptedFromUser,
        error: 'Cancelled',
      }),
    );
    const device = buildRealDevice('user-stop');
    const onCancelled = jest.fn();
    const { result } = renderHook(() =>
      useThemeDemoTransfer({ device, onCancelled }),
    );
    await act(async () => {
      result.current.start('orange');
    });
    expect(result.current.stage).toBe('idle');
    expect(onCancelled).toHaveBeenCalledTimes(1);
  });

  it('retries only readBackDeviceTheme on readback errors without re-uploading', async () => {
    const device = buildRealDevice('readback-retry');
    mockSetDeviceTheme.mockResolvedValueOnce({
      applied: true,
      readbackConfirmed: false,
      activeThemeGuid: null,
    });
    mockReadBackDeviceTheme
      .mockResolvedValueOnce({
        verified: false,
        activeThemeGuid: null,
      })
      .mockResolvedValueOnce({
        verified: true,
        activeThemeGuid: themeGuidById.green,
      })
      .mockResolvedValueOnce({
        verified: true,
        activeThemeGuid: themeGuidById.orange,
      });

    const { result } = renderHook(() => useThemeDemoTransfer({ device }));

    await act(async () => {
      result.current.start('orange');
      await Promise.resolve();
    });

    expect(result.current.stage).toBe('error');
    expect(result.current.errorKind).toBe('readback');
    expect(mockSetDeviceTheme).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });

    expect(result.current.stage).toBe('error');
    expect(result.current.errorKind).toBe('readback');
    expect(mockReadBackDeviceTheme).toHaveBeenCalledTimes(1);
    expect(mockSetDeviceTheme).toHaveBeenCalledTimes(1);

    // Mismatched theme GUID is rejected instead of falsely confirming.
    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });

    expect(result.current.stage).toBe('error');
    expect(result.current.errorKind).toBe('readback');
    expect(mockReadBackDeviceTheme).toHaveBeenCalledTimes(2);
    expect(mockSetDeviceTheme).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.retry();
      await Promise.resolve();
    });

    expect(mockReadBackDeviceTheme).toHaveBeenCalledWith({
      dbDeviceId: device.id,
      unlockOnLocked: true,
    });
    expect(mockReadBackDeviceTheme).toHaveBeenCalledTimes(3);
    expect(mockSetDeviceTheme).toHaveBeenCalledTimes(1);
    expect(result.current.stage).toBe('success');
  });

  it('does not contact hardware after cancellation during icon preparation', async () => {
    const device = buildRealDevice('cancel-preparing');
    const image = createDeferred<string>();
    mockBuildCustomThemeIconBase64.mockReturnValueOnce(image.promise);
    const { result } = renderHook(() => useThemeDemoTransfer({ device }));

    act(() => {
      result.current.start('softies');
      result.current.cancel();
    });
    await act(async () => {
      image.resolve('base64:icon');
      await image.promise;
    });

    expect(result.current.stage).toBe('idle');
    expect(mockSetDeviceTheme).not.toHaveBeenCalled();
    expect(mockDeviceStageUserClose).not.toHaveBeenCalled();
  });

  it('retries preparation directly when no device request was sent', async () => {
    const device = buildRealDevice('prepare-retry');
    mockBuildCustomThemeIconBase64.mockRejectedValueOnce(
      new OneKeyLocalError('missing image'),
    );
    mockSetDeviceTheme.mockResolvedValueOnce({
      applied: true,
      readbackConfirmed: true,
      activeThemeGuid: themeGuidById.softies,
    });
    const { result } = renderHook(() => useThemeDemoTransfer({ device }));
    await act(async () => {
      result.current.start('softies');
    });
    expect(result.current.errorKind).toBe('apply');
    expect(mockSetDeviceTheme).not.toHaveBeenCalled();
    await act(async () => {
      result.current.retry();
    });
    expect(mockReadBackDeviceTheme).not.toHaveBeenCalled();
    expect(mockSetDeviceTheme).toHaveBeenCalledTimes(1);
    expect(result.current.stage).toBe('success');
  });

  it('recovers a lost mutation response by checking the device without another upload', async () => {
    const device = buildRealDevice('lost-reply');
    mockSetDeviceTheme.mockRejectedValueOnce(
      new OneKeyLocalError('lost reply'),
    );
    mockReadBackDeviceTheme
      .mockResolvedValueOnce({ verified: false, activeThemeGuid: null })
      .mockResolvedValueOnce({
        verified: true,
        activeThemeGuid: themeGuidById.orange,
      });
    const { result } = renderHook(() => useThemeDemoTransfer({ device }));
    await act(async () => {
      result.current.start('orange');
    });
    expect(result.current.errorKind).toBe('readback');
    await act(async () => {
      result.current.retry();
    });
    expect(result.current.errorKind).toBe('readback');
    await act(async () => {
      result.current.retry();
    });
    expect(mockReadBackDeviceTheme).toHaveBeenCalledTimes(2);
    expect(mockSetDeviceTheme).toHaveBeenCalledTimes(1);
    expect(result.current.stage).toBe('success');
  });

  it('only retries a rejected upload after reading a different GUID and another explicit retry', async () => {
    const device = buildRealDevice('apply-retry');
    mockSetDeviceTheme
      .mockRejectedValueOnce(new OneKeyLocalError('transport failed'))
      .mockResolvedValueOnce({
        applied: true,
        readbackConfirmed: true,
        activeThemeGuid: themeGuidById.orange,
      });
    mockReadBackDeviceTheme.mockResolvedValueOnce({
      verified: true,
      activeThemeGuid: themeGuidById.green,
    });
    const { result } = renderHook(() => useThemeDemoTransfer({ device }));
    await act(async () => {
      result.current.start('orange');
    });
    expect(result.current.errorKind).toBe('readback');
    await act(async () => {
      result.current.retry();
    });
    expect(result.current.errorKind).toBe('apply');
    expect(mockSetDeviceTheme).toHaveBeenCalledTimes(1);
    await act(async () => {
      result.current.retry();
    });
    expect(mockSetDeviceTheme).toHaveBeenCalledTimes(2);
    expect(result.current.stage).toBe('success');
  });
});

describe('HardwareThemeDemoModal', () => {
  function renderDeviceTheme(guid: string | null) {
    const device = buildRealDevice(`modal-${guid ?? 'default'}`);
    confirmDeviceThemeReadback({ device, activeThemeGuid: guid });
    render(
      <HardwareThemeDemoModal
        route={{
          key: 'theme-test',
          name: EAccountManagerStacksRoutes.HardwareThemeDemoModal,
          params: { device },
        }}
      />,
    );
    return screen.getByRole('button', { name: 'Confirm' });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockGlobalStage = { step: 'off' };
  });

  it.each([null, themeGuidById.orange])(
    'disables confirmation of an already active package %s',
    (guid) => {
      expect(renderDeviceTheme(guid).hasAttribute('disabled')).toBe(true);
    },
  );

  it('checks a default snapshot once on open without unlocking or uploading', async () => {
    mockReadBackDeviceTheme.mockResolvedValueOnce({
      verified: true,
      activeThemeGuid: themeGuidById.orange,
    });
    const button = renderDeviceTheme(null);
    expect(
      await screen.findByText('Horizon Orange Portfolio preview'),
    ).toBeTruthy();
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(mockReadBackDeviceTheme).toHaveBeenCalledTimes(1);
    expect(mockReadBackDeviceTheme).toHaveBeenCalledWith({
      dbDeviceId: 'db-modal-default',
    });
    expect(mockSetDeviceTheme).not.toHaveBeenCalled();
    expect(mockResetDeviceTheme).not.toHaveBeenCalled();
  });

  it('allows an unknown active GUID to be reset to default', async () => {
    mockResetDeviceTheme.mockResolvedValueOnce({
      applied: true,
      readbackConfirmed: true,
      activeThemeGuid: null,
    });
    const button = renderDeviceTheme('2ce3b301-7001-4524-8bcd-5ae79c3de151');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(mockResetDeviceTheme).toHaveBeenCalledTimes(1);
    expect(mockSetDeviceTheme).not.toHaveBeenCalled();
  });

  it('keeps an interruption notice on the real device picker after the stage closes', async () => {
    mockSetDeviceTheme.mockRejectedValueOnce(
      convertDeviceError({
        code: HardwareErrorCode.DeviceInterruptedFromOutside,
        error: 'Interrupted',
      }),
    );
    const button = renderDeviceTheme('fe7d80f9-6d12-4b26-b714-3ce88490a4b2');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(
      screen.getByText('firmware_update.error_transfer_interrupted'),
    ).toBeTruthy();
    expect(button.hasAttribute('disabled')).toBe(false);
  });

  it('can upgrade a previous version of the selected preset', async () => {
    mockSetDeviceTheme.mockResolvedValueOnce({
      applied: true,
      readbackConfirmed: true,
      activeThemeGuid: themeGuidById.orange,
    });
    const button = renderDeviceTheme('b86cc246-33e2-4c55-a56a-daedf8f0354f');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(mockSetDeviceTheme).toHaveBeenCalledWith(
      expect.objectContaining({
        themeParams: expect.objectContaining({ guid: themeGuidById.orange }),
      }),
    );
    expect(mockResetDeviceTheme).not.toHaveBeenCalled();
  });
});

describe('useCurrentDeviceTheme', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    globalThis.localStorage?.clear();
  });

  it('does not start another theme read when a device object refreshes during upload', async () => {
    const device = buildRealDevice('features-refresh');
    const { rerender } = renderHook(
      (d: IDBDevice) => useCurrentDeviceTheme(d),
      {
        initialProps: device,
      },
    );
    act(() => {
      stagePendingDeviceTheme(device, 'orange');
    });
    await act(async () => {
      rerender({ ...device, updatedAt: device.updatedAt + 1 });
    });
    expect(mockReadBackDeviceTheme).not.toHaveBeenCalled();
  });

  it('can check again on the next mount after a busy channel skipped the passive read', async () => {
    const device = {
      ...buildRealDevice('busy'),
      deviceStateInfo: { settings: { themeGuid: themeGuidById.aqua } },
    } as unknown as IDBDevice;
    mockReadBackDeviceTheme
      .mockResolvedValueOnce({ verified: false, activeThemeGuid: null })
      .mockResolvedValueOnce({
        verified: true,
        activeThemeGuid: themeGuidById.orange,
      });
    const first = renderHook(() => useCurrentDeviceTheme(device));
    await act(async () => {
      await Promise.resolve();
    });
    expect(first.result.current.id).toBe('aqua');
    first.unmount();
    const second = renderHook(() => useCurrentDeviceTheme(device));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockReadBackDeviceTheme).toHaveBeenCalledTimes(2);
    expect(second.result.current.id).toBe('orange');
  });

  it('reconciles pending state on mount via readBackDeviceTheme', async () => {
    const device = buildRealDevice('mount-readback');
    stagePendingDeviceTheme(device, 'green');
    mockReadBackDeviceTheme.mockResolvedValueOnce({
      activeThemeGuid: themeGuidById.green,
    });

    const { result } = renderHook(() => useCurrentDeviceTheme(device));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockReadBackDeviceTheme).toHaveBeenCalledWith({
      dbDeviceId: device.id,
    });
    expect(result.current.id).toBe('green');
    expect(result.current.activeThemeGuid).toBe(themeGuidById.green);
  });

  it('resolves active preset from the live GUID on mount', async () => {
    const device = {
      ...buildRealDevice('shared-manifest-readback'),
      deviceStateInfo: {
        status: { unlocked: true },
        settings: { themeGuid: themeGuidById.softies },
      },
    } as unknown as IDBDevice;
    mockReadBackDeviceTheme.mockResolvedValueOnce({
      verified: true,
      activeThemeGuid: themeGuidById.softies,
      unlocked: true,
    });

    const { result } = renderHook(() => useCurrentDeviceTheme(device));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockReadBackDeviceTheme).toHaveBeenCalledWith({
      dbDeviceId: device.id,
    });
    expect(result.current.id).toBe('softies');
    expect(result.current.label).toBe('Softies');
    expect(result.current.activeThemeGuid).toBe(themeGuidById.softies);
  });

  it.each([
    ['settings.themeGuid', null],
    ['status.unlocked', ''],
  ] as const)(
    'keeps a verified theme during an incomplete refresh of %s',
    (key, themeGuid) => {
      const device = buildRealDevice(`partial-${key}`);
      confirmDeviceThemeReadback({
        device,
        activeThemeGuid: themeGuidById.orange,
      });
      const { result } = renderHook(() => useCurrentDeviceTheme(device));
      act(() => {
        appEventBus.emit(EAppEventBusNames.HardwareDeviceStateUpdate, {
          connectId: device.connectId,
          revision: 10,
          source: 'settings-write',
          changedKeys: [key],
          state: {
            revision: 10,
            identity: { serialNo: device.uuid, deviceId: device.deviceId },
            settings: { themeGuid },
          } as never,
        });
      });
      expect(result.current.id).toBe('orange');
    },
  );

  it('updates on HardwareDeviceStateUpdate and distinguishes unknown custom GUIDs', () => {
    const device = buildRealDevice('bus-sync');
    confirmDeviceThemeReadback({
      device,
      activeThemeGuid: themeGuidById.orange,
    });

    const { result } = renderHook(() => useCurrentDeviceTheme(device));
    expect(result.current.id).toBe('orange');
    expect(result.current.label).toBe('Horizon Orange');

    act(() => {
      appEventBus.emit(EAppEventBusNames.HardwareDeviceStateUpdate, {
        connectId: device.connectId,
        revision: 12,
        source: 'settings-read',
        changedKeys: ['settings'],
        state: {
          revision: 12,
          identity: { serialNo: device.uuid, deviceId: device.deviceId },
          settings: { themeGuid: '2ce3b301-7001-4524-8bcd-5ae79c3de151' },
        } as never,
      });
    });

    expect(result.current.label).toBe('Custom');

    act(() => {
      appEventBus.emit(EAppEventBusNames.HardwareDeviceStateUpdate, {
        connectId: device.connectId,
        revision: 13,
        source: 'settings-read',
        changedKeys: ['settings'],
        state: {
          revision: 13,
          identity: { serialNo: device.uuid, deviceId: device.deviceId },
          settings: { themeGuid: '' },
        } as never,
      });
    });

    expect(result.current.id).toBe('default');
    expect(result.current.activeThemeGuid).toBeNull();
  });
});
