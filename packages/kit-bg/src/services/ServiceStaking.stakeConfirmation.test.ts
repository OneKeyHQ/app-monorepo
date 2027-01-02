import { ECheckAmountActionType } from '@onekeyhq/shared/types/staking';

import ServiceStaking from './ServiceStaking';

import type { AxiosInstance } from 'axios';

describe('ServiceStaking stake confirmation', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('preserves a successful empty confirmation for legacy protocols', async () => {
    const service = new ServiceStaking({ backgroundApi: {} });
    const get = jest.fn().mockResolvedValue({ data: { data: undefined } });
    jest
      .spyOn(service, 'getClient')
      .mockResolvedValue({ get } as unknown as AxiosInstance);

    await expect(
      service.getTransactionConfirmation({
        networkId: 'evm--1',
        provider: 'native',
        symbol: 'ETH',
        accountAddress: '0x1111111111111111111111111111111111111111',
        action: ECheckAmountActionType.STAKING,
        amount: '0.01',
      }),
    ).resolves.toBeUndefined();
  });

  it.each(['native', 'etherfi', 'pendle'])(
    'uses the existing %s confirmation contract without mutating the input',
    async (provider) => {
      const service = new ServiceStaking({ backgroundApi: {} });
      const confirmation = {
        title: { text: 'Est. annual rewards' },
        rewards: [{ title: { text: '0.0003 ETH' } }],
      };
      const get = jest.fn().mockResolvedValue({
        data: { data: confirmation },
      });
      jest
        .spyOn(service, 'getClient')
        .mockResolvedValue({ get } as unknown as AxiosInstance);
      const params = Object.freeze({
        provider,
        networkId: 'evm--1',
        symbol: 'ETH',
        accountAddress: '0x1111111111111111111111111111111111111111',
        action: ECheckAmountActionType.STAKING,
        amount: '0.0100',
      });

      await expect(service.getTransactionConfirmation(params)).resolves.toEqual(
        confirmation,
      );
      expect(get).toHaveBeenCalledWith('/earn/v1/transaction-confirmation', {
        params: { ...params, amount: '0.01' },
      });
      expect(params.amount).toBe('0.0100');
    },
  );

  it('clears autoToast on errors when disableAutoToast is true without sending it as a query param (OK-70841)', async () => {
    const service = new ServiceStaking({ backgroundApi: {} });
    const apiError = Object.assign(new Error('余额不足'), {
      code: 70_028,
      autoToast: true,
    });
    const get = jest.fn().mockRejectedValue(apiError);
    jest
      .spyOn(service, 'getClient')
      .mockResolvedValue({ get } as unknown as AxiosInstance);

    await expect(
      service.getTransactionConfirmation({
        provider: 'etherfi',
        networkId: 'evm--1',
        symbol: 'USDC',
        vault: '0xvault',
        accountAddress: '0x1111111111111111111111111111111111111111',
        action: ECheckAmountActionType.STAKING,
        amount: '1.25',
        disableAutoToast: true,
      }),
    ).rejects.toBe(apiError);
    expect(apiError.autoToast).toBe(false);
    expect(get).toHaveBeenCalledWith('/earn/v1/transaction-confirmation', {
      params: {
        provider: 'etherfi',
        networkId: 'evm--1',
        symbol: 'USDC',
        vault: '0xvault',
        accountAddress: '0x1111111111111111111111111111111111111111',
        action: ECheckAmountActionType.STAKING,
        amount: '1.25',
      },
    });
  });
});
