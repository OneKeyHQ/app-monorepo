import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { readEarnSwapBalance } from './earnRouterSwap';

const mockFetchTokenDetails = jest.fn<
  Promise<ISwapToken[] | undefined>,
  [unknown]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      fetchSwapTokenDetails: (params: unknown) => mockFetchTokenDetails(params),
    },
  },
}));

const token = {
  networkId: 'evm--42161',
  contractAddress: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  symbol: 'USDC',
  decimals: 6,
};
const account = {
  networkId: token.networkId,
  accountId: 'hd-1--evm',
  address: '0x1234567890123456789012345678901234567890',
};

it('keeps the balance unavailable on a failed read and reports only a local error code', async () => {
  const emit = jest
    .spyOn(defaultLogger.staking.page, '_emitLog')
    .mockImplementation(() => {});
  const consoleError = jest
    .spyOn(console, 'error')
    .mockImplementation(() => {});
  try {
    const error = Object.assign(new Error('synthetic private details'), {
      code: 'ERR_NETWORK',
      autoToast: true,
      response: { amount: '7', address: account.address },
    });
    mockFetchTokenDetails.mockRejectedValueOnce(error);
    await expect(
      readEarnSwapBalance({ token, account }),
    ).resolves.toBeUndefined();
    expect(consoleError).not.toHaveBeenCalled();
    expect(error.autoToast).toBe(false);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(mockFetchTokenDetails).toHaveBeenCalledWith(
      expect.objectContaining({ throwOnError: true }),
    );
    expect(emit).toHaveBeenCalledWith(
      'workflowDiagnostic',
      [
        {
          flow: 'funding',
          step: 'readEarnSwapBalance',
          reason: 'readFailed',
          networkId: token.networkId,
          errorName: 'Error',
          errorCode: 'ERR_NETWORK',
        },
      ],
      [{ type: 'local', level: 'warn' }],
    );
  } finally {
    consoleError.mockRestore();
    emit.mockRestore();
  }
});

it('preserves the distinction between no result, zero and a spendable balance', async () => {
  mockFetchTokenDetails
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ ...token, balanceParsed: '0' }])
    .mockResolvedValueOnce([{ ...token, balanceParsed: '1.234567' }]);
  await expect(
    readEarnSwapBalance({ token, account }),
  ).resolves.toBeUndefined();
  await expect(readEarnSwapBalance({ token, account })).resolves.toBe('0');
  await expect(readEarnSwapBalance({ token, account })).resolves.toBe(
    '1.234567',
  );
});
