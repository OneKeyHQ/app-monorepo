import type { IEncodedTx } from '@onekeyhq/core/src/types';
import type { ITransferInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  buildNativeTokenFromGasInfo,
  checkSwapBalanceSufficientFromAmount,
  checkSwapLatestBalanceSufficient,
  getSwapEncodedTxSize,
  getSwapQuoteBalanceRequirements,
  getSwapRequiredNativeBalanceAmount,
  getSwapTokenBalanceContractAddress,
  validateSwapBtcOutputs,
} from './swapBalanceUtils';

type IFetchSwapTokenDetailsParams = {
  networkId: string;
  contractAddress: string;
  accountAddress?: string;
  accountId?: string;
  accountNetworkId?: string;
  currency?: string;
  throwOnError?: boolean;
};

type IGetNativeTokenAddressParams = {
  networkId: string;
};

const mockFetchSwapTokenDetails: jest.MockedFunction<
  (params: IFetchSwapTokenDetailsParams) => Promise<Partial<ISwapToken>[]>
> = jest.fn();
const mockGetNativeTokenAddress: jest.MockedFunction<
  (params: IGetNativeTokenAddressParams) => Promise<string>
> = jest.fn();

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: {
      getNativeTokenAddress: (params: IGetNativeTokenAddressParams) =>
        mockGetNativeTokenAddress(params),
    },
    serviceSwap: {
      fetchSwapTokenDetails: (params: IFetchSwapTokenDetailsParams) =>
        mockFetchSwapTokenDetails(params),
    },
  },
}));

const ethToken = {
  networkId: 'evm--1',
  contractAddress: '',
  symbol: 'ETH',
  decimals: 18,
  isNative: true,
} as ISwapToken;

const usdcToken = {
  networkId: 'evm--1',
  contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  symbol: 'USDC',
  decimals: 6,
} as ISwapToken;

const xmrToken: ISwapToken = {
  networkId: 'xmr--0',
  contractAddress: '',
  symbol: 'XMR',
  decimals: 12,
  isNative: true,
};

const evmGasInfo = {
  common: {
    feeDecimals: 9,
    feeSymbol: 'Gwei',
    nativeDecimals: 18,
    nativeSymbol: 'ETH',
  },
  gas: {
    gasLimit: '21000',
    gasPrice: '1',
  },
};

const btcToken = {
  networkId: 'btc--0',
  contractAddress: '',
  symbol: 'BTC',
  decimals: 8,
  isNative: true,
} as ISwapToken;

const btcGasInfo = {
  common: {
    feeDecimals: 0,
    feeSymbol: 'sat/vB',
    nativeDecimals: 8,
    nativeSymbol: 'BTC',
  },
  feeUTXO: {
    feeRate: '1',
  },
};

const aptosNativeAddress = '0x1::aptos_coin::AptosCoin';

const aptosToken = {
  networkId: 'aptos--1',
  contractAddress: '',
  symbol: 'APT',
  decimals: 8,
  isNative: true,
} as ISwapToken;

describe('getSwapTokenBalanceContractAddress', () => {
  beforeEach(() => {
    mockGetNativeTokenAddress.mockReset();
  });

  it.each([usdcToken, { ...aptosToken, contractAddress: aptosNativeAddress }])(
    'preserves an explicit $symbol address',
    async (token) => {
      await expect(getSwapTokenBalanceContractAddress(token)).resolves.toBe(
        token.contractAddress,
      );
      expect(mockGetNativeTokenAddress).not.toHaveBeenCalled();
    },
  );

  it.each(['evm--1', 'sol--101'])(
    'preserves the empty native address supported by %s',
    async (networkId) => {
      mockGetNativeTokenAddress.mockResolvedValue('');
      await expect(
        getSwapTokenBalanceContractAddress({ ...ethToken, networkId }),
      ).resolves.toBe('');
    },
  );

  it('falls back without failing the balance request when lookup is unavailable', async () => {
    mockGetNativeTokenAddress.mockRejectedValue(new Error('unavailable'));
    await expect(getSwapTokenBalanceContractAddress(aptosToken)).resolves.toBe(
      '',
    );
  });
});

describe('checkSwapLatestBalanceSufficient', () => {
  beforeEach(() => {
    mockFetchSwapTokenDetails.mockReset();
    mockGetNativeTokenAddress.mockReset();
  });

  it('returns insufficient when the latest token balance is lower than amount', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([{ balanceParsed: '0.08' }]);

    await expect(
      checkSwapLatestBalanceSufficient({
        token: ethToken,
        amount: '0.1',
        accountId: 'account-id',
        accountAddress: '0xabc',
      }),
    ).resolves.toEqual({
      isSufficient: false,
      balance: '0.08',
      requiredAmount: '0.1',
      tokenSymbol: 'ETH',
    });
  });

  it('does not block when balance cannot be fetched', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);

    await expect(
      checkSwapLatestBalanceSufficient({
        token: ethToken,
        amount: '0.1',
        accountId: 'account-id',
        accountAddress: '0xabc',
      }),
    ).resolves.toEqual({ isSufficient: true });
  });

  it('blocks XMR when local spendable balance is unavailable', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([xmrToken]);

    await expect(
      checkSwapLatestBalanceSufficient({
        token: xmrToken,
        amount: '0.1',
        accountId: 'xmr-account',
        accountAddress: 'XmrAddress',
      }),
    ).rejects.toThrow('XMR spendable balance is unavailable');
  });

  it('uses verified zero XMR balance and does not route it to another network', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([
      { ...xmrToken, balanceParsed: '0' },
    ]);
    const account = {
      accountId: 'xmr-account',
      accountAddress: 'XmrAddress',
      accountNetworkId: 'xmr--0',
    };

    await expect(
      checkSwapLatestBalanceSufficient({
        ...account,
        token: xmrToken,
        amount: '0.1',
      }),
    ).resolves.toEqual({
      isSufficient: false,
      balance: '0',
      requiredAmount: '0.1',
      tokenSymbol: 'XMR',
    });
    await expect(
      checkSwapLatestBalanceSufficient({
        ...account,
        token: ethToken,
        amount: '0.1',
      }),
    ).rejects.toThrow('XMR spendable balance is unavailable');
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(1);
  });

  it('preserves the original request error when a fresh balance is required', async () => {
    const error = {
      className: 'OneKeyServerApiError',
      message: 'Balance API unavailable',
    };
    mockFetchSwapTokenDetails.mockRejectedValueOnce(error);
    await expect(
      checkSwapLatestBalanceSufficient({
        token: ethToken,
        amount: '0.1',
        accountAddress: '0xabc',
        throwOnError: true,
      }),
    ).rejects.toBe(error);
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
      expect.objectContaining({ throwOnError: true }),
    );
  });

  it('keeps the existing permissive default on request errors', async () => {
    mockFetchSwapTokenDetails.mockRejectedValueOnce(
      new Error('Request failed'),
    );
    const log = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      await expect(
        checkSwapLatestBalanceSufficient({
          token: ethToken,
          amount: '0.1',
          accountAddress: '0xabc',
        }),
      ).resolves.toEqual({ isSufficient: true });
    } finally {
      log.mockRestore();
    }
  });

  it('still fetches balance when sponsored gas requires no self-paid amount', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([{ balanceParsed: '0.08' }]);

    await expect(
      checkSwapLatestBalanceSufficient({
        token: ethToken,
        amount: '0',
        accountId: 'account-id',
        accountAddress: '0xabc',
      }),
    ).resolves.toEqual({
      isSufficient: true,
      balance: '0.08',
      tokenSymbol: 'ETH',
    });
  });

  it('uses canonical native token address when native token address is empty', async () => {
    mockGetNativeTokenAddress.mockResolvedValue(aptosNativeAddress);
    mockFetchSwapTokenDetails.mockResolvedValue([{ balanceParsed: '6.6044' }]);

    await expect(
      checkSwapLatestBalanceSufficient({
        token: aptosToken,
        amount: '0.0225',
        accountId: 'account-id',
        accountAddress: '0xabc',
      }),
    ).resolves.toEqual({
      isSufficient: true,
      balance: '6.6044',
      tokenSymbol: 'APT',
    });
    expect(mockGetNativeTokenAddress).toHaveBeenCalledWith({
      networkId: 'aptos--1',
    });
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith({
      networkId: 'aptos--1',
      contractAddress: aptosNativeAddress,
      accountAddress: '0xabc',
      accountId: 'account-id',
      currency: 'usd',
    });
  });
});

describe('getSwapQuoteBalanceRequirements', () => {
  it('combines source amount with repeated fees for the same token', () => {
    const usdcFeeToken = { ...usdcToken, price: '1' };
    const ethFeeToken = { ...ethToken, price: '1000' };
    expect(
      getSwapQuoteBalanceRequirements({
        fromToken: usdcToken,
        fromAmount: '10',
        otherFeeInfos: [
          {
            token: {
              ...usdcFeeToken,
              contractAddress: usdcToken.contractAddress.toUpperCase(),
            },
            amount: '0.2',
          },
          { token: usdcFeeToken, amount: '0.3' },
          { token: ethFeeToken, amount: '0.01' },
        ],
      }),
    ).toEqual([
      { token: usdcToken, amount: '10.5', reserveAmount: '0.5' },
      { token: ethFeeToken, amount: '0.01', reserveAmount: '0.01' },
    ]);
  });

  it('uses the frozen quote amount and keeps different-chain fees separate', () => {
    const otherChainEth = {
      ...ethToken,
      networkId: 'evm--56',
      price: '1000',
    };
    expect(
      getSwapQuoteBalanceRequirements({
        fromToken: ethToken,
        fromAmount: '0.1',
        otherFeeInfos: [{ token: otherChainEth, amount: '0.02' }],
      }),
    ).toEqual([
      { token: ethToken, amount: '0.1' },
      { token: otherChainEth, amount: '0.02', reserveAmount: '0.02' },
    ]);
  });
});

describe('buildNativeTokenFromGasInfo', () => {
  it('builds the native token from gas info for a token swap', () => {
    expect(
      buildNativeTokenFromGasInfo({
        gasInfo: evmGasInfo,
        networkId: 'evm--1',
        fromToken: usdcToken,
      }),
    ).toEqual(ethToken);
  });
});

describe('getSwapRequiredNativeBalanceAmount', () => {
  const solToken = {
    ...ethToken,
    networkId: 'sol--101',
    symbol: 'SOL',
    decimals: 9,
    price: '100',
  };
  const solGasInfo = {
    common: {
      baseFee: '0.00002112',
      feeDecimals: 9,
      feeSymbol: 'SOL',
      nativeDecimals: 9,
      nativeSymbol: 'SOL',
    },
    feeSol: { computeUnitPrice: '0' },
  };
  const solanaRent = '0.00148844';

  it('reserves ATA rent in addition to fees against the available balance', () => {
    const requirement = getSwapRequiredNativeBalanceAmount({
      gasInfos: [{ gasInfo: solGasInfo }],
      networkId: solToken.networkId,
      solanaRent,
    });
    expect(requirement).toMatchObject({
      amount: '0.00150956',
      reserveAmount: '0.00150956',
      includesFromAmount: false,
    });
    expect(
      checkSwapBalanceSufficientFromAmount({
        balance: '0.00113528',
        amount: requirement?.amount ?? '',
        tokenSymbol: 'SOL',
      }).isSufficient,
    ).toBe(false);
    expect(
      checkSwapBalanceSufficientFromAmount({
        balance: '0.00150956',
        amount: requirement?.amount ?? '',
        tokenSymbol: 'SOL',
      }).isSufficient,
    ).toBe(true);
  });

  it('retains rent when only the network fee is sponsored', () => {
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [{ gasInfo: { ...solGasInfo, payer: 'megafuel' } }],
        networkId: solToken.networkId,
        solanaRent,
      })?.amount,
    ).toBe('0.00148844');
  });

  it('counts rent once alongside multiple fees, provider cost and native principal', () => {
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [{ gasInfo: solGasInfo }, { gasInfo: solGasInfo }],
        networkId: solToken.networkId,
        fromToken: solToken,
        fromAmount: '1',
        otherFeeInfos: [{ token: solToken, amount: '0.01' }],
        solanaRent,
      })?.amount,
    ).toBe('1.01153068');
  });

  it('does not reserve ATA rent when no account creation is required', () => {
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [{ gasInfo: solGasInfo }],
        networkId: solToken.networkId,
      })?.amount,
    ).toBe('0.00002112');
  });

  it('returns the required native gas amount for non-native swaps', () => {
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [{ gasInfo: evmGasInfo }],
        networkId: 'evm--1',
        fromToken: usdcToken,
        fromAmount: '12',
      }),
    ).toEqual({
      token: {
        networkId: 'evm--1',
        contractAddress: '',
        isNative: true,
        symbol: 'ETH',
        decimals: 18,
      },
      amount: '0.000021',
      reserveAmount: '0.000021',
      includesFromAmount: false,
    });
  });

  it('excludes Gas Account sponsored gas from the requirement', () => {
    // Non-native swap fully sponsored by Gas Account: no native is needed.
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [
          {
            gasInfo: {
              ...evmGasInfo,
              gasAccountEligible: true,
              payer: 'gasAccount',
              gasAccountQuote: {
                quoteId: 'quote-id',
                maxFee: '1',
                expiresAt: String(Date.now() + 60_000),
              },
            },
          },
        ],
        networkId: 'evm--1',
        fromToken: usdcToken,
        fromAmount: '12',
      }),
    ).toBeUndefined();
  });

  it('requires no native balance for a sponsored approve + swap sequence (OK-68612)', () => {
    const sponsoredApprove = {
      ...evmGasInfo,
      gasAccountEligible: true,
      payer: 'gasAccount' as const,
      gasAccountQuote: {
        quoteId: 'quote-id',
        maxFee: '1',
        expiresAt: String(Date.now() + 60_000),
        sequenceId: 'sequence-id',
        sequenceLegCount: 2,
      },
    };
    // The swap leg comes back as `payer: 'user'`; the one funding covers it.
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [
          { gasInfo: sponsoredApprove },
          {
            gasInfo: {
              ...evmGasInfo,
              payer: 'user',
              gasAccountSequenceFunded: true,
            },
          },
        ],
        networkId: 'evm--42161',
        fromToken: usdcToken,
        fromAmount: '12',
      }),
    ).toBeUndefined();
    // Without the mark the swap leg's fee stays the user's to cover.
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [
          { gasInfo: sponsoredApprove },
          { gasInfo: { ...evmGasInfo, payer: 'user' } },
        ],
        networkId: 'evm--42161',
        fromToken: usdcToken,
        fromAmount: '12',
      })?.amount,
    ).toBe('0.000021');
  });

  it('excludes sponsored (megafuelEligible) gas from the requirement', () => {
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [
          {
            gasInfo: {
              ...evmGasInfo,
              megafuelEligible: { sponsorable: true, sponsorName: 'OneKey' },
            },
          },
        ],
        networkId: 'evm--56',
        fromToken: usdcToken,
        fromAmount: '12',
      }),
    ).toBeUndefined();
  });

  it('still requires the native sending amount even when gas is sponsored', () => {
    // Gas is sponsored, but the native token being swapped is still required.
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [
          {
            gasInfo: {
              ...evmGasInfo,
              gasAccountEligible: true,
              payer: 'gasAccount',
              gasAccountQuote: {
                quoteId: 'quote-id',
                maxFee: '1',
                expiresAt: String(Date.now() + 60_000),
              },
            },
          },
        ],
        networkId: 'evm--1',
        fromToken: ethToken,
        fromAmount: '0.1',
      }),
    ).toEqual({
      token: ethToken,
      amount: '0.1',
      reserveAmount: '0',
      includesFromAmount: true,
    });
  });

  it('adds the sending amount when the from token is native', () => {
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [{ gasInfo: evmGasInfo }],
        networkId: 'evm--1',
        fromToken: ethToken,
        fromAmount: '0.1',
      }),
    ).toEqual({
      token: ethToken,
      amount: '0.100021',
      reserveAmount: '0.000021',
      includesFromAmount: true,
    });
  });

  it('adds UTXO fee-rate reserve using transaction size for native BTC swaps', () => {
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [{ gasInfo: btcGasInfo, txSize: 220 }],
        networkId: 'btc--0',
        fromToken: btcToken,
        fromAmount: '0.0018',
      }),
    ).toEqual({
      token: btcToken,
      amount: '0.0018022',
      reserveAmount: '0.0000022',
      includesFromAmount: true,
    });
  });

  it('adds native other fees to the same native balance requirement', () => {
    expect(
      getSwapRequiredNativeBalanceAmount({
        gasInfos: [{ gasInfo: evmGasInfo }],
        networkId: 'evm--1',
        fromToken: ethToken,
        fromAmount: '0.1',
        otherFeeInfos: [
          {
            token: {
              networkId: 'evm--1',
              contractAddress: '',
              symbol: 'ETH',
              price: '3000',
              decimals: 18,
              isNative: true,
            },
            amount: '0.02',
          },
          {
            token: {
              networkId: 'evm--1',
              contractAddress: usdcToken.contractAddress,
              symbol: 'USDC',
              price: '1',
              decimals: 6,
            },
            amount: '5',
          },
        ],
      }),
    ).toEqual({
      token: ethToken,
      amount: '0.120021',
      reserveAmount: '0.020021',
      includesFromAmount: true,
    });
  });
});

describe('getSwapEncodedTxSize', () => {
  it('reads rebuilt UTXO txSize from encodedTx only when valid', () => {
    expect(getSwapEncodedTxSize({ txSize: 220 } as IEncodedTx)).toBe(220);
    expect(getSwapEncodedTxSize({ txSize: 0 } as IEncodedTx)).toBeUndefined();
    expect(getSwapEncodedTxSize({ txSize: -1 } as IEncodedTx)).toBeUndefined();
    expect(getSwapEncodedTxSize('raw-tx' as IEncodedTx)).toBeUndefined();
  });
});

describe('validateSwapBtcOutputs', () => {
  const btcTransferInfo = {
    from: 'bc1from',
    to: 'bc1provider',
    amount: '0.00179536',
    tokenInfo: {
      networkId: 'btc--0',
      address: '',
      symbol: 'BTC',
      decimals: 8,
      isNative: true,
    },
  } as ITransferInfo;

  it('blocks UTXO swap transactions when the provider payment output is missing', () => {
    expect(
      validateSwapBtcOutputs({
        networkId: 'btc--0',
        encodedTx: {
          outputs: [
            {
              address: 'bc1change',
              value: '1000',
            },
          ],
        } as IEncodedTx,
        transferInfo: btcTransferInfo,
      }),
    ).toEqual({
      type: 'payment_output_missing',
      expectedAmount: '0.00179536',
      actualAmount: '0',
      expectedAmountBase: '179536',
      actualAmountBase: '0',
    });
  });

  it('blocks UTXO swap transactions when SendMax reduces the provider output', () => {
    expect(
      validateSwapBtcOutputs({
        networkId: 'btc--0',
        encodedTx: {
          outputs: [
            {
              address: 'bc1provider',
              value: '179316',
            },
          ],
        } as IEncodedTx,
        transferInfo: btcTransferInfo,
      }),
    ).toEqual({
      type: 'payment_output_less_than_order_amount',
      expectedAmount: '0.00179536',
      actualAmount: '0.00179316',
      expectedAmountBase: '179536',
      actualAmountBase: '179316',
    });
  });

  it('allows UTXO swap transactions when the provider output matches the order amount', () => {
    expect(
      validateSwapBtcOutputs({
        networkId: 'btc--0',
        encodedTx: {
          outputs: [
            {
              address: 'bc1provider',
              value: '179536',
            },
            {
              address: 'bc1change',
              value: '1000',
            },
          ],
        } as IEncodedTx,
        transferInfo: btcTransferInfo,
      }),
    ).toBeUndefined();
  });

  it('blocks BTC swap transactions when required OP_RETURN output is missing', () => {
    expect(
      validateSwapBtcOutputs({
        networkId: 'btc--0',
        encodedTx: {
          outputs: [
            {
              address: 'bc1provider',
              value: '179536',
            },
          ],
        } as IEncodedTx,
        transferInfo: {
          ...btcTransferInfo,
          opReturn: '=:BNB.BNB:bnb1recipient',
        } as ITransferInfo,
      }),
    ).toEqual({
      type: 'op_return_missing',
      expectedOpReturn: '=:BNB.BNB:bnb1recipient',
    });
  });

  it('allows BTC swap transactions when required OP_RETURN output exists', () => {
    expect(
      validateSwapBtcOutputs({
        networkId: 'btc--0',
        encodedTx: {
          outputs: [
            {
              address: 'bc1provider',
              value: '179536',
            },
            {
              address: '',
              value: '0',
              payload: {
                opReturn: '=:BNB.BNB:bnb1recipient',
              },
            },
          ],
        } as IEncodedTx,
        transferInfo: {
          ...btcTransferInfo,
          opReturn: '=:BNB.BNB:bnb1recipient',
        } as ITransferInfo,
      }),
    ).toBeUndefined();
  });

  it('skips exact-output validation for non-BTC networks', () => {
    expect(
      validateSwapBtcOutputs({
        networkId: 'ada--0',
        encodedTx: {
          outputs: [
            {
              address: 'bc1provider',
              amount: '179536',
            },
          ],
        } as IEncodedTx,
        transferInfo: btcTransferInfo,
      }),
    ).toBeUndefined();
  });
});
