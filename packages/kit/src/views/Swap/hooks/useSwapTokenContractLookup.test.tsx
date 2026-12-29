/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { useSwapTokenContractLookup } from './useSwapTokenContractLookup';

/*
yarn jest packages/kit/src/views/Swap/hooks/useSwapTokenContractLookup.test.tsx
*/

const mockToastError = jest.fn<void, [unknown]>();
const mockLookUpByContract = jest.fn<Promise<ISwapToken[]>, [unknown]>();

jest.mock('@onekeyhq/components', () => ({
  Toast: { error: (params: unknown) => mockToastError(params) },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      fetchSwapTokensByHex64Contract: (params: unknown) =>
        mockLookUpByContract(params),
    },
  },
}));

// secp256k1 private key 1: as text it has the form of an Aptos token contract.
const contract = `0x${'0'.repeat(63)}1`;
const otherContract = `0x${'0'.repeat(63)}2`;
const aptos = 'aptos--1';
const networks = [{ networkId: aptos, name: 'Aptos', logoURI: 'aptos-logo' }];
const knownTokenSources: ISwapToken[][] = [];
const token: ISwapToken = {
  networkId: aptos,
  contractAddress: contract,
  decimals: 6,
  symbol: 'FA',
  price: '1',
};

type IPendingLookup = {
  resolve: (tokens: ISwapToken[]) => void;
  reject: (error: Error) => void;
};

// Each lookup stays open until the test answers it.
function holdLookups() {
  const pending: IPendingLookup[] = [];
  mockLookUpByContract.mockImplementation(
    () =>
      new Promise<ISwapToken[]>((resolve, reject) => {
        pending.push({ resolve, reject });
      }),
  );
  return pending;
}

function renderLookup(
  keywords: string,
  isAnswerCurrent?: () => Promise<boolean>,
) {
  return renderHook(
    (props: { keywords: string }) =>
      useSwapTokenContractLookup({
        keywords: props.keywords,
        knownTokenSources,
        networks,
        isAnswerCurrent,
      }),
    { initialProps: { keywords } },
  );
}

async function settle(run?: () => void) {
  await act(async () => {
    run?.();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useSwapTokenContractLookup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLookUpByContract.mockReset();
  });

  it('offers the lookup again when its text was replaced and typed again', async () => {
    const pending = holdLookups();
    const { result, rerender } = renderLookup(contract);
    await settle(() => void result.current.lookUp(aptos));
    expect(result.current.suggestions).toEqual([
      expect.objectContaining({ networkId: aptos, isLookingUp: true }),
    ]);

    // The text changes while the lookup runs, and the lookup ends after that.
    rerender({ keywords: otherContract });
    expect(result.current.suggestions).toEqual([
      expect.objectContaining({ networkId: aptos, isLookingUp: false }),
    ]);
    await settle(() => pending[0].resolve([token]));
    expect(result.current.tokens).toEqual([]);

    rerender({ keywords: contract });
    expect(result.current.tokens).toEqual([]);
    expect(result.current.suggestions).toEqual([
      expect.objectContaining({ networkId: aptos, isLookingUp: false }),
    ]);

    // The row works: another tap looks the contract up.
    await settle(() => void result.current.lookUp(aptos));
    expect(mockLookUpByContract).toHaveBeenCalledTimes(2);
    await settle(() => pending[1].resolve([token]));
    expect(result.current.tokens).toEqual([
      { ...token, networkLogoURI: 'aptos-logo' },
    ]);
    expect(result.current.suggestions).toEqual([]);
  });

  it('shows the answer of the last request only', async () => {
    const pending = holdLookups();
    const { result, rerender } = renderLookup(contract);
    await settle(() => void result.current.lookUp(aptos));

    // The text comes back while the first lookup still runs.
    rerender({ keywords: otherContract });
    rerender({ keywords: contract });
    expect(result.current.suggestions).toEqual([
      expect.objectContaining({ networkId: aptos, isLookingUp: false }),
    ]);
    await settle(() => void result.current.lookUp(aptos));

    await settle(() => pending[0].resolve([{ ...token, symbol: 'FIRST' }]));
    expect(result.current.tokens).toEqual([]);
    expect(result.current.suggestions).toEqual([
      expect.objectContaining({ networkId: aptos, isLookingUp: true }),
    ]);

    await settle(() => pending[1].resolve([{ ...token, symbol: 'SECOND' }]));
    expect(result.current.tokens).toEqual([
      expect.objectContaining({ symbol: 'SECOND' }),
    ]);
  });

  it('reports a failed lookup only while its text is on screen', async () => {
    const pending = holdLookups();
    const { result, rerender } = renderLookup(contract);
    await settle(() => void result.current.lookUp(aptos));
    rerender({ keywords: otherContract });
    await settle(() => pending[0].reject(new OneKeyLocalError('failed')));
    expect(mockToastError).not.toHaveBeenCalled();

    await settle(() => void result.current.lookUp(aptos));
    await settle(() => pending[1].reject(new OneKeyLocalError('failed')));
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(result.current.suggestions).toEqual([
      expect.objectContaining({ networkId: aptos, isLookingUp: false }),
    ]);
  });

  it('reports nothing when the selector closed while the lookup ran', async () => {
    const pending = holdLookups();
    const { result, unmount } = renderLookup(contract);
    await settle(() => void result.current.lookUp(aptos));
    unmount();
    await settle(() => pending[0].reject(new OneKeyLocalError('failed')));
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('goes back to the suggestion when the answer belongs to another owner', async () => {
    const pending = holdLookups();
    const { result } = renderLookup(contract, () => Promise.resolve(false));
    await settle(() => void result.current.lookUp(aptos));
    await settle(() => pending[0].resolve([token]));

    expect(result.current.tokens).toEqual([]);
    expect(result.current.suggestions).toEqual([
      expect.objectContaining({ networkId: aptos, isLookingUp: false }),
    ]);
    expect(mockToastError).not.toHaveBeenCalled();
  });
});
