/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import type { ISwapEntryNetworks } from '@onekeyhq/kit/src/hooks/useSwapEntryNetworks';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ARC_NETWORK_ID } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';

import { useTokenDetailsSwapEntry } from './useTokenDetailsSwapEntry';

const mockToast = jest.fn<void, [{ title: string }]>();
let mockEntryNetworks: ISwapEntryNetworks;
let mockEntryOptions: { fetchWhenMissing?: boolean } | undefined;

jest.mock('react-intl', () => {
  const intl = {
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values ? `${id}:${JSON.stringify(values)}` : id,
  };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => ({
  Toast: {
    message: (props: { title: string }) => {
      mockToast(props);
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useSwapEntryNetworks', () => ({
  useSwapEntryNetworks: (options?: { fetchWhenMissing?: boolean }) => {
    mockEntryOptions = options;
    return mockEntryNetworks;
  },
}));

const ethereum: ISwapNetwork = {
  networkId: 'evm--1',
  name: 'Ethereum',
  symbol: 'ETH',
  logoURI: '',
  supportSingleSwap: true,
};
const arc: ISwapNetwork = {
  networkId: ARC_NETWORK_ID,
  name: 'Arc',
  symbol: 'USDC',
  logoURI: '',
  supportSingleSwap: true,
};
const algo = {
  networkId: 'algo--4160',
  contractAddress: '',
  isNative: true,
  networkName: 'Algorand',
};
const eth = { networkId: 'evm--1', contractAddress: '', isNative: true };
const networkReason = `${ETranslations.swap_network_not_supported__msg}:${JSON.stringify(
  { network: 'Algorand' },
)}`;

function setEntryNetworks(
  swapNetworks?: ISwapNetwork[],
  refreshed: ISwapNetwork[] | undefined = swapNetworks,
) {
  mockEntryNetworks = {
    swapNetworks,
    refreshSwapNetworks: jest.fn(async () => refreshed),
  };
}

describe('useTokenDetailsSwapEntry', () => {
  beforeEach(() => {
    mockToast.mockClear();
  });

  it('reads the cached catalog without fetching one for the page', () => {
    setEntryNetworks([ethereum]);
    renderHook(() => useTokenDetailsSwapEntry({ candidates: [eth] }));

    expect(mockEntryOptions).toEqual({ fetchWhenMissing: false });
  });

  it('names the network Swap does not support and says so on press', async () => {
    setEntryNetworks([ethereum]);
    const candidates = [algo];
    const openSwap = jest.fn();
    const { result } = renderHook(() =>
      useTokenDetailsSwapEntry({ candidates }),
    );

    expect(result.current.swapCandidate).toBeUndefined();
    expect(result.current.swapUnavailableReason).toBe(networkReason);
    // The cached catalog is rechecked so a newly added network recovers.
    expect(mockEntryNetworks.refreshSwapNetworks).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.pressSwap(openSwap);
    });
    expect(mockToast).toHaveBeenCalledWith({ title: networkReason });
    expect(openSwap).not.toHaveBeenCalled();
    expect(mockEntryNetworks.refreshSwapNetworks).toHaveBeenCalledTimes(1);
  });

  it('opens Swap with the first member network that can trade', async () => {
    setEntryNetworks([ethereum]);
    const candidates = [{ ...algo, networkName: undefined }, eth];
    const openSwap = jest.fn();
    const { result } = renderHook(() =>
      useTokenDetailsSwapEntry({ candidates }),
    );

    expect(result.current.swapCandidate).toBe(candidates[1]);
    expect(result.current.swapUnavailableReason).toBeUndefined();
    await act(async () => {
      await result.current.pressSwap(openSwap);
    });
    expect(openSwap).toHaveBeenCalledWith(candidates[1]);
    // Only the recheck of the member the catalog rules out; none on press.
    expect(mockEntryNetworks.refreshSwapNetworks).toHaveBeenCalledTimes(1);
  });

  it('explains a token Swap cannot trade on a supported network', () => {
    setEntryNetworks([ethereum, arc]);
    const candidates = [
      {
        networkId: ARC_NETWORK_ID,
        contractAddress: '',
        isNative: true,
        networkName: 'Arc',
      },
    ];
    const { result } = renderHook(() =>
      useTokenDetailsSwapEntry({ candidates }),
    );

    expect(result.current.swapUnavailableReason).toBe(
      ETranslations.swap_token_not_supported__msg,
    );
    expect(mockEntryNetworks.refreshSwapNetworks).not.toHaveBeenCalled();
  });

  it('rules out a network its vault settings disable, whatever the catalog says', () => {
    setEntryNetworks([
      ethereum,
      { ...ethereum, networkId: 'algo--4160', name: 'Algorand' },
    ]);
    const candidates = [{ ...algo, networkUnsupported: true }];
    const { result } = renderHook(() =>
      useTokenDetailsSwapEntry({ candidates }),
    );

    expect(result.current.swapUnavailableReason).toBe(networkReason);
  });

  it('checks the network on press while there is no cached catalog', async () => {
    setEntryNetworks(undefined, [ethereum]);
    const candidates = [algo];
    const openSwap = jest.fn();
    const { result } = renderHook(() =>
      useTokenDetailsSwapEntry({ candidates }),
    );

    expect(result.current.swapCandidate).toBe(algo);
    expect(result.current.swapUnavailableReason).toBeUndefined();
    await act(async () => {
      await result.current.pressSwap(openSwap);
    });
    expect(mockEntryNetworks.refreshSwapNetworks).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith({ title: networkReason });
    expect(openSwap).not.toHaveBeenCalled();
  });

  it('drops a pending press once the page is out of view', async () => {
    let finishCheck: (networks: ISwapNetwork[]) => void = () => {};
    mockEntryNetworks = {
      swapNetworks: undefined,
      refreshSwapNetworks: jest.fn(
        () =>
          new Promise<ISwapNetwork[]>((resolve) => {
            finishCheck = resolve;
          }),
      ),
    };
    const candidates = [eth];
    const openSwap = jest.fn();
    const { result, rerender } = renderHook(
      ({ isActive }: { isActive: boolean }) =>
        useTokenDetailsSwapEntry({ candidates, isActive }),
      { initialProps: { isActive: true } },
    );

    const pressed = result.current.pressSwap(openSwap);
    // Another pager tab takes over while the check is pending.
    rerender({ isActive: false });
    await act(async () => {
      finishCheck([ethereum]);
      await pressed;
    });
    expect(mockEntryNetworks.refreshSwapNetworks).toHaveBeenCalledTimes(1);
    expect(openSwap).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('leaves the decision to Swap when the press-time check fails', async () => {
    setEntryNetworks(undefined, undefined);
    const candidates = [algo];
    const openSwap = jest.fn();
    const { result } = renderHook(() =>
      useTokenDetailsSwapEntry({ candidates }),
    );

    await act(async () => {
      await result.current.pressSwap(openSwap);
    });
    expect(mockToast).not.toHaveBeenCalled();
    expect(openSwap).toHaveBeenCalledWith(algo);
  });

  it('gives no reason while the token has no member yet', () => {
    setEntryNetworks([ethereum]);
    const candidates: (typeof algo)[] = [];
    const { result } = renderHook(() =>
      useTokenDetailsSwapEntry({ candidates }),
    );

    expect(result.current.swapCandidate).toBeUndefined();
    expect(result.current.swapUnavailableReason).toBeUndefined();
  });
});
