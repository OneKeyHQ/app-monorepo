/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  EModalFirmwareUpdateRoutes,
  EModalRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import type { ICheckAllFirmwareReleaseResult } from '@onekeyhq/shared/types/device';

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockShouldUseV2 = jest.fn<Promise<boolean>, [unknown]>();
const mockStartV2 = jest.fn<
  Promise<{ backgroundTaskStarted: boolean }>,
  [unknown]
>();
const mockStartV1 = jest.fn<Promise<void>, [unknown]>();

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EFirmwareUpdateSteps: { updateStart: 'updateStart', error: 'error' },
  settingsPersistAtom: {
    get: jest.fn(async () => ({ hardwareTransportType: 'webusb' })),
  },
  useFirmwareUpdateStepInfoAtom: () => [undefined, jest.fn()],
  useFirmwareUpdateWorkflowRunningAtom: () => [false, jest.fn()],
}));
jest.mock('@onekeyhq/shared/src/utils/deviceUtils', () => ({
  __esModule: true,
  default: {
    shouldUseV2FirmwareUpdateFlow: (a: unknown) => mockShouldUseV2(a),
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    update: {
      firmware: {
        firmwareUpdateStarted: jest.fn(),
        firmwareUpdateResult: jest.fn(),
      },
    },
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceFirmwareUpdate: {
      startUpdateWorkflowV2: (a: unknown) => mockStartV2(a),
      startUpdateWorkflow: (a: unknown) => mockStartV1(a),
      getUpdateWorkflowTrackingInfo: jest.fn(async () => undefined),
    },
  },
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ navigate: mockNavigate, push: mockPush }),
}));

// eslint-disable-next-line import/first
import { useStartFirmwareUpdateWorkflow } from './useStartFirmwareUpdateWorkflow';

const mockResult = {
  deviceType: 'pro2',
  features: {},
} as unknown as ICheckAllFirmwareReleaseResult;

describe('useStartFirmwareUpdateWorkflow (OK-70376)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStartV2.mockResolvedValue({ backgroundTaskStarted: true });
    mockStartV1.mockResolvedValue(undefined);
  });

  it.each([
    [true, EModalFirmwareUpdateRoutes.InstallV2, mockStartV2],
    [false, EModalFirmwareUpdateRoutes.Install, mockStartV1],
  ])(
    'navigates explicitly to modal screen when isV2=%s',
    async (isV2, screen, starter) => {
      mockShouldUseV2.mockResolvedValue(isV2);
      const { result } = renderHook(() => useStartFirmwareUpdateWorkflow());
      await act(() =>
        result.current.start({
          result: mockResult,
          navigateToInstallPage: true,
        }),
      );
      expect(mockPush).not.toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Modal, {
        screen: EModalRoutes.FirmwareUpdateModal,
        params: { screen, params: { result: mockResult } },
      });
      expect(starter).toHaveBeenCalledTimes(1);
    },
  );

  it('skips navigation when navigateToInstallPage is false', async () => {
    mockShouldUseV2.mockResolvedValue(true);
    const { result } = renderHook(() => useStartFirmwareUpdateWorkflow());
    await act(() =>
      result.current.start({
        result: mockResult,
        navigateToInstallPage: false,
      }),
    );
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockStartV2).toHaveBeenCalledTimes(1);
  });
});
