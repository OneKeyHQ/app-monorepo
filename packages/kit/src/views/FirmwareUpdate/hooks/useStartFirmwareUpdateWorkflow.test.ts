/**
 * @jest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';

import {
  EModalFirmwareUpdateRoutes,
  EModalRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import type { ICheckAllFirmwareReleaseResult } from '@onekeyhq/shared/types/device';

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockSetStepInfo = jest.fn();
const mockSetWorkflowIsRunning = jest.fn();
const mockShouldUseV2FirmwareUpdateFlow = jest.fn<
  Promise<boolean>,
  [unknown]
>();
const mockStartUpdateWorkflowV2 = jest.fn<
  Promise<{ backgroundTaskStarted: boolean }>,
  [unknown]
>();
const mockStartUpdateWorkflow = jest.fn<Promise<void>, [unknown]>();

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EFirmwareUpdateSteps: {
    updateStart: 'updateStart',
    error: 'error',
  },
  settingsPersistAtom: {
    get: jest.fn(async () => ({ hardwareTransportType: 'webusb' })),
  },
  useFirmwareUpdateStepInfoAtom: () => [undefined, mockSetStepInfo],
  useFirmwareUpdateWorkflowRunningAtom: () => [false, mockSetWorkflowIsRunning],
}));

jest.mock('@onekeyhq/shared/src/utils/deviceUtils', () => ({
  __esModule: true,
  default: {
    shouldUseV2FirmwareUpdateFlow: (args: unknown) =>
      mockShouldUseV2FirmwareUpdateFlow(args),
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
      startUpdateWorkflowV2: (args: unknown) => mockStartUpdateWorkflowV2(args),
      startUpdateWorkflow: (args: unknown) => mockStartUpdateWorkflow(args),
      getUpdateWorkflowTrackingInfo: jest.fn(async () => undefined),
    },
  },
}));

jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    navigate: mockNavigate,
    push: mockPush,
  }),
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
    mockStartUpdateWorkflowV2.mockResolvedValue({
      backgroundTaskStarted: true,
    });
    mockStartUpdateWorkflow.mockResolvedValue(undefined);
  });

  it('navigates via explicit modal route for V2 install from overlay portal', async () => {
    mockShouldUseV2FirmwareUpdateFlow.mockResolvedValue(true);
    const { result } = renderHook(() => useStartFirmwareUpdateWorkflow());

    await act(async () => {
      await result.current.start({
        result: mockResult,
        navigateToInstallPage: true,
      });
    });

    expect(mockPush).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Modal, {
      screen: EModalRoutes.FirmwareUpdateModal,
      params: {
        screen: EModalFirmwareUpdateRoutes.InstallV2,
        params: { result: mockResult },
      },
    });
    expect(mockStartUpdateWorkflowV2).toHaveBeenCalledTimes(1);
  });

  it('navigates via explicit modal route for V1 install from overlay portal', async () => {
    mockShouldUseV2FirmwareUpdateFlow.mockResolvedValue(false);
    const { result } = renderHook(() => useStartFirmwareUpdateWorkflow());

    await act(async () => {
      await result.current.start({
        result: mockResult,
        navigateToInstallPage: true,
      });
    });

    expect(mockPush).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Modal, {
      screen: EModalRoutes.FirmwareUpdateModal,
      params: {
        screen: EModalFirmwareUpdateRoutes.Install,
        params: { result: mockResult },
      },
    });
    expect(mockStartUpdateWorkflow).toHaveBeenCalledTimes(1);
  });

  it('does not navigate when navigateToInstallPage is false', async () => {
    mockShouldUseV2FirmwareUpdateFlow.mockResolvedValue(true);
    const { result } = renderHook(() => useStartFirmwareUpdateWorkflow());

    await act(async () => {
      await result.current.start({
        result: mockResult,
        navigateToInstallPage: false,
      });
    });

    expect(mockPush).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockStartUpdateWorkflowV2).toHaveBeenCalledTimes(1);
  });
});
