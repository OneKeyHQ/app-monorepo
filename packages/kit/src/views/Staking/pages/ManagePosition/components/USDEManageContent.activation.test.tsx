/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnManagePageResponse } from '@onekeyhq/shared/types/staking';

import { USDEManageContent } from './USDEManageContent';

const mockToastSuccess = jest.fn();
const mockActivate = jest.fn();
const mockShowKYC = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: {
    success: (...args: unknown[]) => {
      mockToastSuccess(...args);
    },
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock('../../../components/ProtocolDetails/showKYCDialog', () => ({
  showKYCDialog: (...args: unknown[]) => {
    mockShowKYC(...args);
  },
}));
jest.mock('../../../hooks/useEarnRegistrationTask', () => ({
  useEarnRegistrationTask: () => mockActivate,
}));
jest.mock('../../../hooks/useHandleSwap', () => ({
  useHandleSwap: () => ({ handleSwap: jest.fn() }),
}));
jest.mock('./SpecialManageContent', () => ({
  SpecialManageContent: ({
    buttonConfig,
  }: {
    buttonConfig: { buttons: { primary: { onPress: () => void } } };
  }) => (
    <button type="button" onClick={buttonConfig.buttons.primary.onPress}>
      activate
    </button>
  ),
}));

const managePageData = {
  activate: { text: { text: 'Activate' } },
} as IEarnManagePageResponse;

beforeEach(() => {
  jest.clearAllMocks();
  platformEnv.isNative = false;
});

it.each([
  { native: false, result: true, toast: undefined, expected: 'global.success' },
  {
    native: false,
    result: true,
    toast: { text: { text: 'Activated' } },
    expected: 'Activated',
  },
  { native: false, result: false, toast: undefined, expected: undefined },
  { native: true, result: true, toast: undefined, expected: 'global.success' },
  { native: true, result: false, toast: undefined, expected: undefined },
])(
  'preserves activation feedback for %j',
  async ({ native, result, toast, expected }) => {
    platformEnv.isNative = native;
    mockActivate.mockResolvedValue({ result, toast });
    const onActionSuccess = jest.fn();
    render(
      <USDEManageContent
        networkId="evm--1"
        symbol="USDe"
        provider="ethena"
        managePageData={managePageData}
        onActionSuccess={onActionSuccess}
      />,
    );
    fireEvent.click(screen.getByText('activate'));
    const dialog: { onConfirm: (checked: boolean[]) => Promise<void> } =
      mockShowKYC.mock.calls[0][0];
    await act(async () => dialog.onConfirm([true]));
    expect(onActionSuccess).toHaveBeenCalledTimes(1);
    if (expected)
      expect(mockToastSuccess).toHaveBeenCalledWith({ title: expected });
    else expect(mockToastSuccess).not.toHaveBeenCalled();
  },
);

it('does not show success when activation does not return a result', async () => {
  mockActivate.mockResolvedValue(undefined);
  const onActionSuccess = jest.fn();
  render(
    <USDEManageContent
      networkId="evm--1"
      symbol="USDe"
      provider="ethena"
      managePageData={managePageData}
      onActionSuccess={onActionSuccess}
    />,
  );
  fireEvent.click(screen.getByText('activate'));
  const dialog: { onConfirm: (checked: boolean[]) => Promise<void> } =
    mockShowKYC.mock.calls[0][0];
  await act(async () => dialog.onConfirm([true]));
  expect(onActionSuccess).not.toHaveBeenCalled();
  expect(mockToastSuccess).not.toHaveBeenCalled();
});
