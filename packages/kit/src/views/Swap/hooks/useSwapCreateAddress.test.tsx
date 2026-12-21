/** @jest-environment jsdom */

import type { SetStateAction } from 'react';

import { act, renderHook } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  ESwapDirectionType,
  type ISwapCreateAddressAction,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapCreateAddressPress } from './useSwapCreateAddress';

interface IManualCreating {
  key?: string;
  isLoading: boolean;
}

let mockManualCreating: IManualCreating = { isLoading: false };
const mockSetManualCreating = (updater: SetStateAction<IManualCreating>) => {
  mockManualCreating =
    typeof updater === 'function' ? updater(mockManualCreating) : updater;
};
const mockCreateAddress = jest.fn();
const mockToastSuccess = jest.fn<void, [{ title: string }]>();
const mockToastError = jest.fn<void, [{ title: string }]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: {
    success: (params: { title: string }) => {
      mockToastSuccess(params);
    },
    error: (params: { title: string }) => {
      mockToastError(params);
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useAccountManualCreatingAtom: () => [
    mockManualCreating,
    mockSetManualCreating,
  ],
}));
jest.mock(
  '../../../components/AccountSelector/hooks/useAccountSelectorCreateAddress',
  () => ({
    useAccountSelectorCreateAddress: () => ({
      createAddress: mockCreateAddress,
    }),
  }),
);

function buildAction(networkId: string): ISwapCreateAddressAction {
  return {
    directionType: ESwapDirectionType.TO,
    key: `${networkId}-default-hd-1-hd-1--0`,
    num: 0,
    networkName: networkId,
    account: {
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      deriveType: 'default',
      networkId,
    },
  };
}

const btcAction = buildAction('btc--0');
const solAction = buildAction('sol--101');
const createdResult = {
  walletId: 'hd-1',
  indexedAccountId: 'hd-1--0',
  accounts: [{ id: 'created' }],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockManualCreating = { isLoading: false };
});

describe('useSwapCreateAddressPress', () => {
  it('creates the address without selecting it and keeps its key afterwards', async () => {
    mockCreateAddress.mockResolvedValue(createdResult);
    const { result } = renderHook(() => useSwapCreateAddressPress(btcAction));

    await act(async () => {
      await result.current();
    });

    expect(mockCreateAddress).toHaveBeenCalledWith({
      num: 0,
      account: btcAction.account,
      selectAfterCreate: false,
    });
    expect(mockToastSuccess).toHaveBeenCalledWith({
      title: ETranslations.swap_page_toast_address_generated,
    });
    expect(mockManualCreating).toEqual({
      key: btcAction.key,
      isLoading: false,
    });
  });

  it('marks the address as being created while the creation runs', async () => {
    let finish: (value: typeof createdResult) => void = () => {};
    mockCreateAddress.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = renderHook(() => useSwapCreateAddressPress(btcAction));

    let pressed: Promise<void> = Promise.resolve();
    act(() => {
      pressed = result.current();
    });
    expect(mockManualCreating).toEqual({ key: btcAction.key, isLoading: true });

    await act(async () => {
      finish(createdResult);
      await pressed;
    });
    expect(mockManualCreating.isLoading).toBe(false);
  });

  it.each([
    ['nothing', undefined],
    ['no account', { ...createdResult, accounts: [] }],
  ])(
    'keeps the button for a retry when the creation returns %s',
    async (_name, value) => {
      // A dismissed password prompt, for one: no account, and no error either.
      mockCreateAddress.mockResolvedValue(value);
      const { result } = renderHook(() => useSwapCreateAddressPress(btcAction));

      await act(async () => {
        await result.current();
      });

      expect(mockToastSuccess).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
      expect(mockManualCreating).toEqual({ key: undefined, isLoading: false });
    },
  );

  it('reports a failed creation and keeps the button for a retry', async () => {
    mockCreateAddress.mockRejectedValue(new Error('failed'));
    const { result } = renderHook(() => useSwapCreateAddressPress(btcAction));

    await act(async () => {
      await result.current();
    });

    expect(mockToastError).toHaveBeenCalledWith({
      title: ETranslations.swap_page_toast_address_generated_fail,
    });
    expect(mockManualCreating).toEqual({ key: undefined, isLoading: false });
  });

  it('leaves the state to a creation started meanwhile for another address', async () => {
    // The user switched the token to another network and pressed again while
    // the first creation was still running.
    let finishBtc: (value: typeof createdResult) => void = () => {};
    mockCreateAddress.mockReturnValueOnce(
      new Promise((resolve) => {
        finishBtc = resolve;
      }),
    );
    mockCreateAddress.mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = renderHook(
      ({ action }: { action: ISwapCreateAddressAction }) =>
        useSwapCreateAddressPress(action),
      { initialProps: { action: btcAction } },
    );

    let btcPressed: Promise<void> = Promise.resolve();
    act(() => {
      btcPressed = result.current();
    });
    rerender({ action: solAction });
    act(() => {
      void result.current();
    });
    expect(mockManualCreating).toEqual({ key: solAction.key, isLoading: true });

    await act(async () => {
      finishBtc(createdResult);
      await btcPressed;
    });

    expect(mockManualCreating).toEqual({ key: solAction.key, isLoading: true });
  });

  it('does nothing without an address to create', async () => {
    const { result } = renderHook(() => useSwapCreateAddressPress(undefined));

    await act(async () => {
      await result.current();
    });

    expect(mockCreateAddress).not.toHaveBeenCalled();
    expect(mockManualCreating).toEqual({ isLoading: false });
  });
});
