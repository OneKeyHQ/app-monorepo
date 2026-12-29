/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  EstimateNetworkFee,
  useShowStakeEstimateGasAlert,
  waitForStakeEstimateGasAlert,
} from './';

import { render, renderHook, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

const mockDialogShow = jest.fn<unknown, unknown[]>();
const mockShowError = jest.fn();
let mockIsDesktopDesign = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Dialog: { show: (...args: unknown[]) => mockDialogShow(...args) },
  Icon: ({ name }: { name: string }) => <span data-testid={name} />,
  NumberSizeableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  Skeleton: () => <span data-testid="fee-placeholder" />,
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  YStack: () => null,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: {
    showToastOfError: (...args: unknown[]) => {
      mockShowError(...args);
    },
  },
}));
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => mockIsDesktopDesign,
  useIsEarnWideDesktop: () =>
    mockIsDesktopDesign &&
    !globalThis.matchMedia?.('(max-width: 767px)')?.matches,
}));
jest.mock('../CalculationList', () => ({
  CalculationListItem: Object.assign(
    ({ children, onPress }: { children?: ReactNode; onPress?: () => void }) => (
      <div data-testid={onPress ? 'fee-row-pressable' : 'fee-row'}>
        {children}
      </div>
    ),
    {
      Label: ({ children }: { children?: ReactNode }) => (
        <span>{children}</span>
      ),
    },
  ),
}));

type IAlert = ReturnType<typeof useShowStakeEstimateGasAlert>;
type IAlertParams = Parameters<IAlert>[0];

function createAlert() {
  let params: IAlertParams | undefined;
  const instance = {
    close: jest.fn<Promise<void>, []>().mockResolvedValue(undefined),
    getForm: () => undefined,
    isExist: () => true,
  };
  const showAlert: IAlert = (value) => {
    params = value;
    return instance;
  };
  const getParams = () => {
    if (!params) throw new OneKeyLocalError('Notice was not shown');
    return params;
  };
  return { showAlert, instance, getParams };
}

describe('stake network fee warning', () => {
  beforeEach(() => jest.clearAllMocks());

  it('passes the optional close callback to the dialog', () => {
    const { result } = renderHook(() => useShowStakeEstimateGasAlert());
    const onClose = jest.fn();
    result.current({ estFiatValue: '1', onClose });
    expect(mockDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({ onClose }),
    );
  });

  it('accepts confirmation even when closing invokes onClose synchronously', async () => {
    const alert = createAlert();
    alert.instance.close.mockImplementation(async () => {
      alert.getParams().onClose?.();
    });
    const decision = waitForStakeEstimateGasAlert({
      showAlert: alert.showAlert,
      estFiatValue: '1',
      daysConsumed: '6 days',
    });
    const params = alert.getParams();
    expect(params).toMatchObject({ estFiatValue: '1', daysConsumed: '6 days' });
    await params.onConfirm?.({ ...alert.instance, preventClose: () => {} });
    await expect(decision).resolves.toBe(true);
    expect(alert.instance.close).toHaveBeenCalledTimes(1);
  });

  it.each(['onCancel', 'onClose'] as const)(
    'resolves false on %s',
    async (event) => {
      const alert = createAlert();
      const decision = waitForStakeEstimateGasAlert({
        showAlert: alert.showAlert,
        estFiatValue: '1',
      });
      alert.getParams()[event]?.();
      await expect(decision).resolves.toBe(false);
    },
  );

  it('does not show a warning for an already aborted task', async () => {
    const controller = new AbortController();
    controller.abort();
    const alert = createAlert();
    const showAlert = jest.fn(alert.showAlert);
    await expect(
      waitForStakeEstimateGasAlert({
        showAlert,
        estFiatValue: '1',
        signal: controller.signal,
      }),
    ).resolves.toBe(false);
    expect(showAlert).not.toHaveBeenCalled();
  });

  it('resolves false and closes the warning when the task aborts', async () => {
    const controller = new AbortController();
    const alert = createAlert();
    const decision = waitForStakeEstimateGasAlert({
      showAlert: alert.showAlert,
      estFiatValue: '1',
      signal: controller.signal,
    });
    controller.abort();
    await expect(decision).resolves.toBe(false);
    await Promise.resolve();
    expect(alert.instance.close).toHaveBeenCalledTimes(1);
    await alert.getParams().onConfirm?.({
      ...alert.instance,
      preventClose: () => {},
    });
    expect(alert.instance.close).toHaveBeenCalledTimes(1);
  });

  it('closes a warning when the task aborts during dialog creation', async () => {
    const controller = new AbortController();
    const alert = createAlert();
    const showAlert: IAlert = (params) => {
      const instance = alert.showAlert(params);
      controller.abort();
      return instance;
    };
    const decision = waitForStakeEstimateGasAlert({
      showAlert,
      estFiatValue: '1',
      signal: controller.signal,
    });
    await expect(decision).resolves.toBe(false);
    await Promise.resolve();
    expect(alert.instance.close).toHaveBeenCalledTimes(1);
  });

  it('returns false if the task aborts while a confirmed dialog is closing', async () => {
    const controller = new AbortController();
    const alert = createAlert();
    let finishClose = () => {};
    alert.instance.close.mockReturnValue(
      new Promise((resolve) => {
        finishClose = resolve;
      }),
    );
    const decision = waitForStakeEstimateGasAlert({
      showAlert: alert.showAlert,
      estFiatValue: '1',
      signal: controller.signal,
    });
    const confirmation = alert.getParams().onConfirm?.({
      ...alert.instance,
      preventClose: () => {},
    });
    controller.abort();
    await expect(decision).resolves.toBe(false);
    finishClose();
    await confirmation;
    expect(alert.instance.close).toHaveBeenCalledTimes(1);
  });
});

it('keeps a fee row placeholder visible while its current estimate is loading', () => {
  const view = render(<EstimateNetworkFee isVisible loading />);
  expect(screen.getAllByTestId('fee-placeholder')).toHaveLength(2);
  view.rerender(<EstimateNetworkFee isVisible={false} loading />);
  expect(screen.queryByTestId('fee-placeholder')).toBeNull();
});

describe('fee row value (WAYS-05, WAYS-08)', () => {
  beforeEach(() => {
    mockIsDesktopDesign = false;
  });

  it('keeps the phone design pressable to explain the fee', () => {
    render(
      <EstimateNetworkFee
        isVisible
        estimateFeeResp={{ feeFiatValue: '1.5' }}
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByText('1.5')).toBeTruthy();
    expect(screen.getByTestId('fee-row-pressable')).toBeTruthy();
    expect(screen.getByTestId('ChevronRightSmallOutline')).toBeTruthy();
  });

  it('shows the desktop fee as plain text on wide screens and keeps narrow web (< 768 px) pressable', () => {
    mockIsDesktopDesign = true;
    const view = render(
      <EstimateNetworkFee
        isVisible
        estimateFeeResp={{ feeFiatValue: '1.5' }}
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByText('1.5')).toBeTruthy();
    expect(screen.getByTestId('fee-row')).toBeTruthy();
    expect(screen.queryByTestId('ChevronRightSmallOutline')).toBeNull();
    view.unmount();

    const originalMatchMedia = globalThis.matchMedia;
    globalThis.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 767px)',
      media: query,
    }));
    try {
      render(
        <EstimateNetworkFee
          isVisible
          estimateFeeResp={{ feeFiatValue: '1.5' }}
          onPress={jest.fn()}
        />,
      );
      expect(screen.getByTestId('fee-row-pressable')).toBeTruthy();
      expect(screen.getByTestId('ChevronRightSmallOutline')).toBeTruthy();
    } finally {
      globalThis.matchMedia = originalMatchMedia;
    }
  });

  it('says the fee is sponsored, even a fee of 0', () => {
    render(
      <EstimateNetworkFee
        isVisible
        isSponsored
        estimateFeeResp={{ feeFiatValue: '0' }}
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByText('wallet_onekey_sponsored__title')).toBeTruthy();
    expect(screen.getByTestId('fee-row')).toBeTruthy();
  });

  it('lets a value stand in for the fee', () => {
    render(
      <EstimateNetworkFee
        isVisible
        estimateFeeResp={{ feeFiatValue: '1.5' }}
        value={<span>Not enough ETH</span>}
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByText('Not enough ETH')).toBeTruthy();
    expect(screen.queryByText('1.5')).toBeNull();
    expect(screen.getByTestId('fee-row')).toBeTruthy();
  });
});
