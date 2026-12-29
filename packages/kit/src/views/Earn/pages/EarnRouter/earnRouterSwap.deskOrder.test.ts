import type {
  IFetchBuildTxResponse,
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { EarnSwapError, prepareEarnSwap } from './earnRouterSwap';

const mockFetchBuildTx = jest.fn<Promise<unknown>, [unknown]>();
const mockFetchAllowance = jest.fn<Promise<unknown>, [unknown]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      fetchBuildTx: (params: unknown) => mockFetchBuildTx(params),
      fetchApproveAllowanceForDisplay: (params: unknown) =>
        mockFetchAllowance(params),
      buildOkxSwapEncodedTx: jest.fn(),
      buildLMSwapEncodedTx: jest.fn(),
    },
    serviceStaking: { buildInternalDappTx: jest.fn() },
    serviceNetwork: { getAddressEncodingByAddress: jest.fn() },
  },
}));
jest.mock('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils', () => ({
  checkSwapLatestBalanceSufficient: jest.fn(),
}));
jest.mock('../../tasks/taskAccount', () => ({
  isTaskAccountAddress: () => true,
  isTaskAccountCurrent: async () => true,
  ...jest.requireActual<typeof import('../../tasks/taskAddress')>(
    '../../tasks/taskAddress',
  ),
}));
jest.mock('./earnFundingRegistry', () => ({
  getEarnFunding: jest.fn(),
  refreshEarnFunding: jest.fn(),
  releaseEarnFunding: jest.fn(),
  settleEarnFunding: jest.fn(),
}));

const fromToken: ISwapToken = {
  networkId: 'evm--42161',
  contractAddress: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  symbol: 'USDC',
  decimals: 6,
};
const toToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};
const account = {
  accountId: 'hd-1--evm',
  networkId: 'evm--42161',
  address: '0x92baa173828d55b2f1ed611352aa0627ab825178',
};
const toAccount = { ...account, networkId: 'evm--56' };
const quote = {
  info: { provider: 'SwapSwft', providerName: 'Swft' },
  fromTokenInfo: fromToken,
  toTokenInfo: toToken,
  fromAmount: '20',
  toAmount: '19.84',
} as unknown as IFetchQuoteResult;
const deskBuild = {
  result: {
    info: { provider: 'SwapSwft', providerName: 'Swft' },
    fromTokenInfo: fromToken,
    toTokenInfo: toToken,
    fromAmount: '20',
    toAmount: '19.84',
  },
  swftOrder: {
    platformAddr: '0xdesk000000000000000000000000000000000001',
    depositCoinAmt: '20',
    memo: undefined,
  },
  orderId: 'order-1',
} as unknown as IFetchBuildTxResponse;
const request = {
  quote,
  fromToken,
  toToken,
  amount: '20',
  account,
  toAccount,
};

beforeEach(() => {
  mockFetchBuildTx.mockReset().mockResolvedValue(deskBuild);
  mockFetchAllowance.mockReset();
});

// An order paid by a transfer to the provider's desk settles elsewhere,
// later, with nothing its own transaction can prove
describe('an order paid by a transfer to the provider', () => {
  it('is never taken for a deposit that goes on by itself', async () => {
    await expect(prepareEarnSwap(request)).rejects.toMatchObject({
      reason: 'unsupported',
    });
    await expect(prepareEarnSwap(request)).rejects.toBeInstanceOf(
      EarnSwapError,
    );
  });

  // A whole payment is followed through Swap's history and deposited on the
  // user's own press (12-11): it takes the order as Swap's page does
  it('is prepared as its one transfer for a whole payment, with nothing to approve', async () => {
    const prepared = await prepareEarnSwap({
      ...request,
      allowsDeskOrder: true,
    });
    expect(prepared.execution.encodedTx).toBeUndefined();
    expect(prepared.execution.transferInfo).toMatchObject({
      from: account.address,
      to: '0xdesk000000000000000000000000000000000001',
      amount: '20',
    });
    expect(prepared.execution.swapInfo.receivingAddress).toBe(
      toAccount.address,
    );
    expect(prepared.approvesInfo).toEqual([]);
    expect(mockFetchAllowance).not.toHaveBeenCalled();
    expect(prepared.payer).toEqual(account);
    expect(prepared.receiver).toEqual(toAccount);
  });

  it('is turned down when the build is of another provider than the quote', async () => {
    mockFetchBuildTx.mockResolvedValue({
      ...deskBuild,
      result: { ...deskBuild.result, info: { provider: 'Other' } },
    });
    await expect(
      prepareEarnSwap({ ...request, allowsDeskOrder: true }),
    ).rejects.toMatchObject({ reason: 'noRoute' });
  });
});

it.each([
  [
    'SwapSwft',
    { swftOrder: { platformAddr: 'test-desk', depositCoinAmt: '0.011' } },
  ],
  [
    'Changelly',
    {
      changellyOrder: {
        payinAddress: 'test-desk',
        amountExpectedFrom: '0.011',
      },
    },
  ],
  [
    'THORSwap',
    {
      thorSwapCallData: { vault: 'test-desk', amount: '1100000', memo: 'test' },
    },
  ],
])(
  'rejects %s when the BTC transfer exceeds the reviewed amount',
  async (provider, data) => {
    const coin = {
      networkId: 'btc--0',
      symbol: 'BTC',
      decimals: 8,
      isNative: true,
      contractAddress: '',
    };
    const payer = {
      ...account,
      networkId: coin.networkId,
      address: 'test-payer',
      accountId: 'test-btc',
    };
    const result = {
      ...quote,
      info: { provider, providerName: provider },
      fromTokenInfo: coin,
      fromAmount: '0.01',
    };
    mockFetchBuildTx.mockResolvedValue({ result, ...data, orderId: 'fixture' });
    await expect(
      prepareEarnSwap({
        ...request,
        amount: '0.01',
        quote: result,
        account: payer,
        fromToken: coin,
        allowsDeskOrder: true,
      }),
    ).rejects.toMatchObject({ reason: 'unsupported' });
  },
);

it('rejects a desk that changes the selected ERC20 into a native debit', async () => {
  mockFetchBuildTx.mockResolvedValue({
    ...deskBuild,
    result: {
      ...deskBuild.result,
      fromTokenInfo: { ...fromToken, isNative: true },
    },
  });
  await expect(
    prepareEarnSwap({ ...request, allowsDeskOrder: true }),
  ).rejects.toMatchObject({ reason: 'unsupported' });
});

it('uses the selected token metadata for a matching desk payment', async () => {
  mockFetchBuildTx.mockResolvedValue({
    ...deskBuild,
    result: {
      ...deskBuild.result,
      fromTokenInfo: {
        ...fromToken,
        symbol: 'OTHER',
        contractAddress: fromToken.contractAddress.toUpperCase(),
      },
    },
  });
  const prepared = await prepareEarnSwap({ ...request, allowsDeskOrder: true });
  expect(prepared.execution.transferInfo?.tokenInfo).toMatchObject({
    address: fromToken.contractAddress,
    symbol: fromToken.symbol,
    isNative: false,
  });
});

it.each([
  ['0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', true],
  [fromToken.contractAddress, false],
])(
  'validates the EVM desk contract for a native payment (%s)',
  async (contractAddress, valid) => {
    const native = {
      ...fromToken,
      contractAddress: '',
      isNative: true,
      decimals: 18,
      symbol: 'ETH',
    };
    mockFetchBuildTx.mockResolvedValue({
      ...deskBuild,
      result: {
        ...deskBuild.result,
        fromTokenInfo: { ...native, contractAddress },
      },
    });
    const result = prepareEarnSwap({
      ...request,
      fromToken: native,
      quote: { ...quote, fromTokenInfo: native },
      allowsDeskOrder: true,
    });
    if (!valid) {
      await expect(result).rejects.toMatchObject({ reason: 'unsupported' });
      return;
    }
    expect((await result).execution.transferInfo?.tokenInfo).toMatchObject({
      isNative: true,
      address: '',
    });
  },
);
