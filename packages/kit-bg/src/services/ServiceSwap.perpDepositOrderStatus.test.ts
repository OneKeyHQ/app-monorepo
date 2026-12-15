import axios from 'axios';

import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import {
  type IPerpsDepositOrderAtom,
  perpsDepositOrderAtom,
} from '../states/jotai/atoms';
import { globalJotaiStorageReadyHandler } from '../states/jotai/jotaiStorage';

import ServiceSwap from './ServiceSwap';

describe('ServiceSwap.fetchPerpDepositOrderStatus', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;
  let initialState: Awaited<ReturnType<typeof perpsDepositOrderAtom.get>>;

  beforeAll(async () => {
    globalThis.$onekeyIsInBackground = true;
    globalJotaiStorageReadyHandler.resolveReady(true);
    initialState = await perpsDepositOrderAtom.get();
  });

  afterAll(async () => {
    await perpsDepositOrderAtom.set(initialState);
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
    jest.restoreAllMocks();
  });

  it('removes only the refunded order and shows a failure toast once', async () => {
    const client = axios.create();
    jest.spyOn(client, 'get').mockResolvedValue({
      data: { data: { state: 'refunded' } },
    });
    const showToast = jest.fn();
    const service = new ServiceSwap({
      backgroundApi: { serviceApp: { showToast } },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const order: IPerpsDepositOrderAtom = {
      fromTxId: '0x001',
      amount: '10',
      isArbUSDCOrder: false,
      status: ESwapTxHistoryStatus.PENDING,
      token: {
        networkId: 'evm--1',
        contractAddress: '',
        name: 'Ethereum',
        symbol: 'ETH',
        decimals: 18,
        networkLogoURI: '',
        isNative: true,
      },
    };
    const otherOrder = { ...order, fromTxId: '0x002' };
    await perpsDepositOrderAtom.set({ orders: [order, otherOrder] });

    await service.fetchPerpDepositOrderStatus({
      networkId: order.token.networkId,
      txId: order.fromTxId,
      isArbUSDCToken: false,
      receivingAddress: '0xrecipient',
    });

    expect((await perpsDepositOrderAtom.get()).orders).toEqual([otherOrder]);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'error' }),
    );
  });
});
