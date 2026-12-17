import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import { SEND_TX_SERVER_ERROR_CODES } from '@onekeyhq/shared/src/engine/engineConsts';
import { JsonRPCResponseError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { GAS_ACCOUNT_SUBMIT_REJECTED_CODES } from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import { convertDecodedTxActionsToSignatureConfirmTxDisplayComponents } from '@onekeyhq/shared/src/utils/txActionUtils';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import {
  EParseTxComponentType,
  EParseTxType,
} from '@onekeyhq/shared/types/signatureConfirm';
import { EReplaceTxType } from '@onekeyhq/shared/types/tx';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

import { ESignedTxBroadcastStatus, type IApproveInfo } from '../../types';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

// eslint-disable-next-line import/first
import EvmVault from './Vault';

// Instantiating the full vault requires a backgroundApi context; the
// buildUnsignedTx nonce-chaining path only touches networkId, so a bare
// prototype instance is enough.
const buildVault = () => {
  const vault = Object.create(EvmVault.prototype) as EvmVault;
  vault.networkId = 'evm--8453';
  return vault;
};

const baseEncodedTx: IEncodedTxEvm = {
  from: '0x1111111111111111111111111111111111111111',
  to: '0x2222222222222222222222222222222222222222',
  value: '0x0',
  data: '0x',
};

describe('EIP-7702 revocation', () => {
  const delegateAddress = baseEncodedTx.to;
  const title = 'Revoke delegation';
  const encodedTx: IEncodedTxEvm = {
    ...baseEncodedTx,
    to: baseEncodedTx.from,
    nonce: 17,
    txType: 4,
    chainId: '8453',
    authorizationList: [
      {
        chainId: '8453',
        nonce: '0x12',
        address: '0x0000000000000000000000000000000000000000',
      },
    ],
  };
  const unsignedTx = {
    encodedTx,
    revokeDelegation: { delegateAddress, title },
  };
  const rates = {
    baseFeePerGas: '20',
    maxPriorityFeePerGas: '2',
    maxFeePerGas: '40',
  };

  it('persists the review label and revocation type in local history', async () => {
    const vault = buildVault();
    jest
      .spyOn(vault, 'getAccountAddress')
      .mockResolvedValue(baseEncodedTx.from);
    const decoded = await vault.buildDecodedTx({ unsignedTx });
    expect(decoded).toMatchObject({
      owner: baseEncodedTx.from,
      to: baseEncodedTx.from,
      nonce: 17,
      txParseType: EParseTxType.RevokeDelegation,
      actions: [{ unknownAction: { to: delegateAddress, label: title } }],
    });
  });

  it.each([
    ['8453', '46000', '36800', '45999', '36800'],
    ['42161', '46273', '37027', '45999', '36800'],
    ['11155111', '19816', '19816', '19815', '15853'],
  ])(
    'checks the gas floors and keeps the self-paid quote on chain %s',
    async (chainId, gasLimit, gasLimitForDisplay, belowMinimum, displayMin) => {
      const vault = buildVault();
      vault.networkId = `evm--${chainId}`;
      const estimateFeeByApi = jest.fn();
      Object.assign(vault, {
        backgroundApi: {
          serviceNetwork: { isCustomNetwork: async () => false },
        },
        estimateFeeByApi,
      });
      const params = {
        networkId: vault.networkId,
        accountId: 'test',
        accountAddress: baseEncodedTx.from,
        encodedTx: {
          ...encodedTx,
          chainId,
          authorizationList: [{ ...encodedTx.authorizationList![0], chainId }],
        },
        gasAccountEnabled: true,
      };
      const fee = { ...rates, gasLimit, gasLimitForDisplay };
      const lowestPreview = { ...fee, gasLimitForDisplay: displayMin };
      // Each rejected tier breaks exactly one floor so neither check can mask
      // a regression in the other.
      for (const invalidFee of [
        { ...fee, gasLimit: belowMinimum, gasLimitForDisplay: belowMinimum },
        { ...fee, gasLimitForDisplay: String(Number(displayMin) - 1) },
      ]) {
        estimateFeeByApi.mockResolvedValueOnce({
          data: { data: { gasEIP1559: [fee, invalidFee] } },
        });
        await expect(vault.estimateFee(params)).rejects.toThrow('Fee estimate');
      }
      estimateFeeByApi.mockResolvedValueOnce({
        data: { data: { gasEIP1559: [lowestPreview] } },
      });
      await expect(vault.estimateFee(params)).resolves.toMatchObject({
        data: { data: { gasEIP1559: [lowestPreview] } },
      });
      estimateFeeByApi.mockResolvedValueOnce({
        data: {
          data: {
            gasEIP1559: [fee],
            payer: 'gasAccount',
            gasAccountEligible: true,
            gasAccountQuote: { quoteId: 'unused' },
          },
        },
      });
      await expect(vault.estimateFee(params)).resolves.toMatchObject({
        data: {
          data: {
            gasEIP1559: [fee],
            payer: 'user',
            gasAccountEligible: false,
            gasAccountQuote: undefined,
          },
        },
      });
      expect(estimateFeeByApi).toHaveBeenCalledWith({
        ...params,
        gasAccountEnabled: false,
      });
    },
  );

  it('uses refunded gas for the mainnet self-revoke preview and the full limit for the balance check and signature', async () => {
    const vault = buildVault();
    vault.networkId = presetNetworksMap.eth.id;
    const mainnetTx = {
      ...encodedTx,
      chainId: '1',
      authorizationList: [{ ...encodedTx.authorizationList![0], chainId: '1' }],
    };
    const feeQuote = {
      ...rates,
      gasLimit: '46000',
      gasLimitForDisplay: '36800',
    };
    const fees = [feeQuote, { ...feeQuote, maxFeePerGas: '45' }];
    const estimateFeeByApi = jest.fn().mockResolvedValue({
      data: { data: { gasEIP1559: fees } },
    });
    Object.assign(vault, {
      backgroundApi: { serviceNetwork: { isCustomNetwork: async () => false } },
      estimateFeeByApi,
    });
    const params = {
      networkId: vault.networkId,
      accountId: 'test',
      accountAddress: mainnetTx.from,
      ...(await vault.buildEstimateFeeParams({ encodedTx: mainnetTx })),
    };
    const {
      data: { data: quote },
    } = await vault.estimateFee(params);
    expect(estimateFeeByApi).toHaveBeenCalledWith({
      ...params,
      encodedTx: { ...mainnetTx, type: '0x4' },
      gasAccountEnabled: false,
    });
    expect(quote.payer).toBe('user');
    expect(quote.gasEIP1559).toEqual(fees);
    const feeInfo = {
      common: {
        nativeSymbol: 'ETH',
        feeSymbol: 'Gwei',
        feeDecimals: 9,
        nativeDecimals: 18,
      },
      gasEIP1559: quote.gasEIP1559![0],
    };
    const fee = calculateFeeForSend({ feeInfo, nativeTokenPrice: 0 });
    expect(fee.totalNativeMinForDisplay).toBe('0.0008096');
    expect(fee.totalNative).toBe('0.00184');
    expect(
      await vault._attachFeeInfoToEncodedTx({ encodedTx: mainnetTx, feeInfo }),
    ).toMatchObject({
      gasLimit: '0xb3b0',
    });

    for (const invalidFee of [
      { gasLimit: '46000' },
      { ...feeQuote, maxFeePerGas: '1' },
    ]) {
      estimateFeeByApi.mockResolvedValueOnce({
        data: { data: { gasEIP1559: [feeQuote, invalidFee] } },
      });
      await expect(vault.estimateFee(params)).rejects.toThrow(
        'Invalid EIP-1559 fee rates',
      );
    }

    for (const gasEIP1559 of [
      [],
      [rates],
      [{ ...feeQuote, gasLimit: '28798', gasLimitForDisplay: '28798' }],
      [{ ...feeQuote, gasLimitForDisplay: '28798' }],
      [{ ...feeQuote, gasLimitForDisplay: '46001' }],
    ]) {
      estimateFeeByApi.mockResolvedValueOnce({
        data: { data: { gasEIP1559 } },
      });
      await expect(vault.estimateFee(params)).rejects.toThrow('Fee estimate');
    }

    const call = { ...mainnetTx, data: '0x01' };
    estimateFeeByApi.mockResolvedValueOnce({
      data: { data: { gasEIP1559: [rates] } },
    });
    await expect(
      vault.estimateFee({ ...params, encodedTx: call }),
    ).rejects.toThrow('Fee estimate');
    expect(estimateFeeByApi).toHaveBeenLastCalledWith({
      ...params,
      encodedTx: call,
      gasAccountEnabled: false,
    });
  });

  it('preserves authorization for both review and fee estimation', async () => {
    const vault = buildVault();
    const expected = { encodedTx: { ...encodedTx, type: '0x4' } };
    await expect(
      vault.buildParseTransactionParams({ encodedTx }),
    ).resolves.toEqual(expected);
    await expect(vault.buildEstimateFeeParams({ encodedTx })).resolves.toEqual(
      expected,
    );
    await expect(
      vault.updateUnsignedTx({ unsignedTx, nonceInfo: { nonce: 18 } }),
    ).rejects.toThrow('nonce');
  });
});

describe('EvmVault Swap approval confirmation', () => {
  const owner = '0x1111111111111111111111111111111111111111';
  const spender = '0x3333333333333333333333333333333333333333';
  const token = {
    address: baseEncodedTx.to,
    name: 'Test token',
    symbol: 'TEST',
    networkId: presetNetworksMap.base.id,
    decimals: 2,
    isNative: false,
  };
  const quoteApproval: IApproveInfo = {
    owner,
    spender,
    amount: '2',
    tokenInfo: { ...token, balanceMultiplier: '2' },
  };

  it.each<{
    label: string;
    isInternalSwap: boolean;
    overrides: Partial<typeof quoteApproval>;
    expected: string;
  }>([
    {
      label: 'matching Swap',
      isInternalSwap: true,
      overrides: {},
      expected: '4',
    },
    {
      label: 'Wallet fallback for a matching Swap without a multiplier',
      isInternalSwap: true,
      overrides: { tokenInfo: token },
      expected: '6',
    },
    {
      label: 'matching identity multiplier with Wallet editing disabled',
      isInternalSwap: true,
      overrides: { tokenInfo: { ...token, balanceMultiplier: '1' } },
      expected: '2.0',
    },
    {
      label: 'different owner',
      isInternalSwap: true,
      overrides: { owner: spender },
      expected: '6',
    },
    {
      label: 'different spender',
      isInternalSwap: true,
      overrides: { spender: owner },
      expected: '6',
    },
    {
      label: 'different network',
      isInternalSwap: true,
      overrides: {
        tokenInfo: { ...token, networkId: 'evm--1', balanceMultiplier: '2' },
      },
      expected: '6',
    },
    {
      label: 'different token',
      isInternalSwap: true,
      overrides: {
        tokenInfo: { ...token, address: spender, balanceMultiplier: '2' },
      },
      expected: '6',
    },
    {
      label: 'external approval',
      isInternalSwap: false,
      overrides: {},
      expected: '6',
    },
  ])(
    'displays decoded calldata with the $label multiplier',
    async ({ isInternalSwap, overrides, expected }) => {
      const vault = buildVault();
      jest.spyOn(vault, 'getNetwork').mockResolvedValue(presetNetworksMap.base);
      jest.spyOn(vault, 'getAccountAddress').mockResolvedValue(owner);
      Object.defineProperty(vault, 'backgroundApi', {
        value: {
          serviceToken: {
            getToken: jest
              .fn()
              .mockResolvedValue({ ...token, balanceMultiplier: '3' }),
          },
        },
      });
      const encodedTx = await vault.buildEncodedTx({
        approveInfo: quoteApproval,
      });
      const decoded = await vault.buildDecodedTx({
        unsignedTx: {
          encodedTx,
          isInternalSwap,
          approveInfo: { ...quoteApproval, ...overrides },
        },
      });
      expect(decoded.actions[0]?.tokenApprove?.amount).toBe(expected);
      const components =
        convertDecodedTxActionsToSignatureConfirmTxDisplayComponents({
          decodedTx: decoded,
          unsignedTx: { encodedTx },
        });
      expect(components).toContainEqual(
        expect.objectContaining({
          type: EParseTxComponentType.Approve,
          amountParsed: expected,
          isEditable: false,
        }),
      );
      expect(decoded.encodedTx).toEqual(encodedTx);
      const decoder = new ethers.utils.Interface([
        'function approve(address spender, uint256 value)',
      ]);
      expect(
        decoder.decodeFunctionData('approve', encodedTx.data ?? '0x')[1],
      ).toEqual(ethers.BigNumber.from(200));
    },
  );
});

describe('EvmVault.getTokenApproveBalanceOnChain', () => {
  const owner = '0x1111111111111111111111111111111111111111';
  const spender = '0x3333333333333333333333333333333333333333';
  const token = {
    address: baseEncodedTx.to,
    name: 'Test token',
    symbol: 'TEST',
    networkId: presetNetworksMap.base.id,
    decimals: 2,
    isNative: false,
  };
  const setup = (chainResult: string) => {
    const vault = buildVault();
    jest.spyOn(vault, 'getNetwork').mockResolvedValue(presetNetworksMap.base);
    jest.spyOn(vault, 'getAccountAddress').mockResolvedValue(owner);
    const sendProxyRequest = jest.fn().mockResolvedValue([chainResult]);
    const isCustomNetwork = jest.fn().mockResolvedValue(false);
    Object.defineProperty(vault, 'backgroundApi', {
      value: {
        serviceToken: { getToken: jest.fn().mockResolvedValue(token) },
        serviceAccountProfile: { sendProxyRequest },
        serviceNetwork: { isCustomNetwork },
      },
    });
    const approval = () =>
      vault.buildEncodedTx({
        approveInfo: { owner, spender, amount: '2', tokenInfo: token },
      });
    return { vault, sendProxyRequest, isCustomNetwork, approval };
  };

  it('reads the token contract’s balanceOf for the signer, in the allowance’s units', async () => {
    // 500 raw at 2 decimals
    const { vault, sendProxyRequest, approval } = setup('0x01f4');
    const encodedTx = await approval();
    await expect(
      vault.getTokenApproveBalanceOnChain({ encodedTx }),
    ).resolves.toBe('5');
    expect(sendProxyRequest.mock.calls).toEqual([
      [
        {
          isJsonRpc: true,
          networkId: vault.networkId,
          body: [
            {
              route: 'rpc',
              params: {
                method: 'eth_call',
                params: [
                  {
                    to: token.address,
                    data: `0x70a08231${owner.slice(2).padStart(64, '0')}`,
                  },
                  'latest',
                ],
              },
            },
          ],
        },
      ],
    ]);
  });

  it('reads nothing on a network the user added, whose own RPC is the only source', async () => {
    const { vault, sendProxyRequest, isCustomNetwork, approval } =
      setup('0x01f4');
    isCustomNetwork.mockResolvedValue(true);
    const getRpcClient = jest.spyOn(vault, 'getRpcClient');
    const encodedTx = await approval();
    await expect(
      vault.getTokenApproveBalanceOnChain({ encodedTx }),
    ).resolves.toBeUndefined();
    expect(getRpcClient).not.toHaveBeenCalled();
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  it('reads nothing for a request another account signs', async () => {
    const { vault, sendProxyRequest, approval } = setup('0x01f4');
    const encodedTx = { ...(await approval()), from: spender };
    await expect(
      vault.getTokenApproveBalanceOnChain({ encodedTx }),
    ).resolves.toBeUndefined();
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  it('reads nothing for a transaction that isn’t an approval', async () => {
    const { vault, sendProxyRequest } = setup('0x01f4');
    await expect(
      vault.getTokenApproveBalanceOnChain({ encodedTx: { ...baseEncodedTx } }),
    ).resolves.toBeUndefined();
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  it('gives nothing back when the chain returns no balance', async () => {
    const { vault, approval } = setup('0x');
    const encodedTx = await approval();
    await expect(
      vault.getTokenApproveBalanceOnChain({ encodedTx }),
    ).resolves.toBeUndefined();
  });
});

describe('EvmVault.buildUnsignedTx nonce chaining', () => {
  it('assigns nonce prevNonce + 1 when prevNonce is 0', async () => {
    const vault = buildVault();
    const unsignedTx = await vault.buildUnsignedTx({
      encodedTx: { ...baseEncodedTx },
      prevNonce: 0,
    });
    expect(unsignedTx.nonce).toBe(1);
    expect((unsignedTx.encodedTx as IEncodedTxEvm).nonce).toBe(1);
  });

  it('assigns nonce prevNonce + 1 when prevNonce is positive', async () => {
    const vault = buildVault();
    const unsignedTx = await vault.buildUnsignedTx({
      encodedTx: { ...baseEncodedTx },
      prevNonce: 5,
    });
    expect(unsignedTx.nonce).toBe(6);
    expect((unsignedTx.encodedTx as IEncodedTxEvm).nonce).toBe(6);
  });

  it('leaves nonce unset when prevNonce is not provided', async () => {
    const vault = buildVault();
    const unsignedTx = await vault.buildUnsignedTx({
      encodedTx: { ...baseEncodedTx },
    });
    expect(unsignedTx.nonce).toBeUndefined();
    expect((unsignedTx.encodedTx as IEncodedTxEvm).nonce).toBeUndefined();
  });
});

// OK-67090: a retry whose earlier broadcast has no verdict may sign again
// only when the chain cannot execute both txs.
describe('EvmVault.isUnsignedTxConflictingWithSignedTx', () => {
  const wallet = ethers.Wallet.createRandom();
  const other = ethers.Wallet.createRandom();

  const signRawTx = (
    signer: typeof wallet,
    tx: { nonce: number; type?: number },
  ) =>
    signer.signTransaction({
      to: baseEncodedTx.to,
      value: 0,
      gasLimit: 21_000,
      chainId: 8453,
      nonce: tx.nonce,
      ...(tx.type === 2
        ? { type: 2, maxFeePerGas: 2, maxPriorityFeePerGas: 1 }
        : { gasPrice: 1 }),
    });

  const check = async (
    rawTx: string,
    encodedTx: Partial<IEncodedTxEvm>,
    nonce?: number,
  ) =>
    buildVault().isUnsignedTxConflictingWithSignedTx({
      unsignedTx: {
        nonce,
        encodedTx: { ...baseEncodedTx, from: wallet.address, ...encodedTx },
      } as IUnsignedTxPro,
      signedTx: { txid: '', rawTx, encodedTx: null },
    });

  it('holds for the same sender and nonce', async () => {
    const rawTx = await signRawTx(wallet, { nonce: 5 });
    await expect(check(rawTx, { nonce: 5 })).resolves.toBe(true);
    // a hex nonce and a lower-cased sender are the same tx slot
    await expect(
      check(rawTx, { nonce: '0x5', from: wallet.address.toLowerCase() }),
    ).resolves.toBe(true);
    // the tx-level nonce is used when the encoded tx carries none
    await expect(check(rawTx, {}, 5)).resolves.toBe(true);
  });

  it('holds for an EIP-1559 payload on the same nonce', async () => {
    const rawTx = await signRawTx(wallet, { nonce: 5, type: 2 });
    await expect(check(rawTx, { nonce: 5 })).resolves.toBe(true);
  });

  it('does not hold for a tx rebuilt on the next nonce', async () => {
    const rawTx = await signRawTx(wallet, { nonce: 5 });
    await expect(check(rawTx, { nonce: 6 })).resolves.toBe(false);
  });

  it('does not hold for another sender on the same nonce', async () => {
    const rawTx = await signRawTx(other, { nonce: 5 });
    await expect(check(rawTx, { nonce: 5 })).resolves.toBe(false);
  });

  it('does not hold when either side cannot be read', async () => {
    const rawTx = await signRawTx(wallet, { nonce: 5 });
    await expect(check('0xnot-a-tx', { nonce: 5 })).resolves.toBe(false);
    await expect(check(rawTx, {})).resolves.toBe(false);
  });
});

describe('EvmVault.checkSignedTxBroadcastStatus', () => {
  const txid = `0x${'ab'.repeat(32)}`;
  const buildVaultWithHistory = (txDetails: unknown) => {
    const fetchHistoryTxDetails = jest.fn(async () => txDetails);
    const vault = buildVault();
    Object.assign(vault, {
      accountId: 'hd-1--0',
      backgroundApi: { serviceHistory: { fetchHistoryTxDetails } },
    });
    return { vault, fetchHistoryTxDetails };
  };
  const check = (vault: EvmVault, signedTxid = txid) =>
    vault.checkSignedTxBroadcastStatus({
      signedTx: { txid: signedTxid, rawTx: '0x', encodedTx: null },
      attemptedAt: 0,
    });

  it('reports a tx the chain can show as broadcast', async () => {
    const { vault, fetchHistoryTxDetails } = buildVaultWithHistory({
      data: {
        tx: txid.toUpperCase().replace('0X', '0x'),
        status: EOnChainHistoryTxStatus.Success,
      },
    });

    await expect(check(vault)).resolves.toBe(
      ESignedTxBroadcastStatus.Broadcast,
    );
    expect(fetchHistoryTxDetails).toHaveBeenCalledWith({
      accountId: 'hd-1--0',
      networkId: 'evm--8453',
      txid,
    });
  });

  it('gives no verdict for a tx the lookup cannot find', async () => {
    // the lookup failed or the tx is in flight: never "not broadcast"
    const { vault } = buildVaultWithHistory(null);
    await expect(check(vault)).resolves.toBe(ESignedTxBroadcastStatus.Unknown);
  });

  it('reports a tx that executed with an error as broadcast', async () => {
    // it consumed its nonce all the same
    const { vault } = buildVaultWithHistory({
      data: { tx: txid, status: EOnChainHistoryTxStatus.Failed },
    });
    await expect(check(vault)).resolves.toBe(
      ESignedTxBroadcastStatus.Broadcast,
    );
  });

  // A custom network answers a lookup that found nothing with a pending
  // placeholder that echoes the requested id. Read as proof, it would replay
  // a tx that never left as sent.
  it('gives no verdict for a pending answer that only echoes the tx id', async () => {
    const { vault } = buildVaultWithHistory({
      data: { tx: txid, status: EOnChainHistoryTxStatus.Pending },
    });
    await expect(check(vault)).resolves.toBe(ESignedTxBroadcastStatus.Unknown);
  });

  it('gives no verdict for an answer without an execution status', async () => {
    const { vault } = buildVaultWithHistory({ data: { tx: txid } });
    await expect(check(vault)).resolves.toBe(ESignedTxBroadcastStatus.Unknown);
  });

  it('gives no verdict when the lookup answers about another tx', async () => {
    const { vault } = buildVaultWithHistory({
      data: {
        tx: `0x${'cd'.repeat(32)}`,
        status: EOnChainHistoryTxStatus.Success,
      },
    });
    await expect(check(vault)).resolves.toBe(ESignedTxBroadcastStatus.Unknown);
  });

  it('gives no verdict without a tx id to look up', async () => {
    const { vault, fetchHistoryTxDetails } = buildVaultWithHistory(null);
    await expect(check(vault, '')).resolves.toBe(
      ESignedTxBroadcastStatus.Unknown,
    );
    expect(fetchHistoryTxDetails).not.toHaveBeenCalled();
  });

  it('skips the lookup for a payload the node already accepted', async () => {
    // such a tx is replayed either way; a batch of them must not cost one
    // request each
    const { vault, fetchHistoryTxDetails } = buildVaultWithHistory({
      data: { tx: txid, status: EOnChainHistoryTxStatus.Success },
    });
    await expect(
      vault.checkSignedTxBroadcastStatus({
        signedTx: { txid, rawTx: '0x', encodedTx: null },
        attemptedAt: 0,
        isAcceptedByNode: true,
      }),
    ).resolves.toBe(ESignedTxBroadcastStatus.Unknown);
    expect(fetchHistoryTxDetails).not.toHaveBeenCalled();
  });
});

describe('EvmVault.isSignedTxRejectedByBroadcast', () => {
  const buildVaultWithCustomRpc = (
    customRpcInfo: { rpc: string; enabled: boolean } | undefined,
  ) => {
    const vault = buildVault();
    Object.assign(vault, {
      backgroundApi: {
        serviceCustomRpc: {
          getCustomRpcForNetwork: jest.fn(async () => customRpcInfo),
        },
        serviceSend: {
          isReplaceTxNonceAlreadyUsedRpcError: (error: Error) =>
            error.message.includes('nonce too low'),
        },
      },
    });
    return vault;
  };
  const serverError = (code: number) => ({
    className: EOneKeyErrorClassNames.OneKeyServerApiError,
    code,
  });

  it('holds for an explicit rejection reported by the server broadcast', async () => {
    const vault = buildVaultWithCustomRpc(undefined);
    await expect(
      vault.isSignedTxRejectedByBroadcast(
        serverError(SEND_TX_SERVER_ERROR_CODES.NONCE_ALREADY_USED),
      ),
    ).resolves.toBe(true);
  });

  it('does not hold for a server error that is not an evaluation of the tx', async () => {
    const vault = buildVaultWithCustomRpc(undefined);
    await expect(
      vault.isSignedTxRejectedByBroadcast(serverError(50_000)),
    ).resolves.toBe(false);
    await expect(
      vault.isSignedTxRejectedByBroadcast(
        new Error('timeout of 10000ms exceeded'),
      ),
    ).resolves.toBe(false);
  });

  // The custom RPC node took the tx before the server was told about it, so
  // a server error there says nothing about the broadcast.
  it('does not hold for a server error when a custom RPC did the broadcast', async () => {
    const vault = buildVaultWithCustomRpc({
      rpc: 'https://rpc.example.test',
      enabled: true,
    });
    await expect(
      vault.isSignedTxRejectedByBroadcast(
        serverError(SEND_TX_SERVER_ERROR_CODES.NONCE_ALREADY_USED),
      ),
    ).resolves.toBe(false);
  });

  // "Use the OneKey RPC this once" on the confirm page: the server did the
  // broadcast although a custom RPC is still enabled, so its rejection is
  // an evaluation of the tx.
  it('holds for a server error when this send was routed to the default RPC', async () => {
    const vault = buildVaultWithCustomRpc({
      rpc: 'https://rpc.example.test',
      enabled: true,
    });
    await expect(
      vault.isSignedTxRejectedByBroadcast(
        serverError(SEND_TX_SERVER_ERROR_CODES.NONCE_ALREADY_USED),
        { useDefaultRpc: true },
      ),
    ).resolves.toBe(true);
    await expect(
      vault.isSignedTxRejectedByBroadcast(serverError(50_000), {
        useDefaultRpc: true,
      }),
    ).resolves.toBe(false);
  });

  it("holds for the custom RPC node's own nonce rejection only", async () => {
    const vault = buildVaultWithCustomRpc({
      rpc: 'https://rpc.example.test',
      enabled: true,
    });
    await expect(
      vault.isSignedTxRejectedByBroadcast(
        new JsonRPCResponseError('nonce too low'),
      ),
    ).resolves.toBe(true);
    await expect(
      vault.isSignedTxRejectedByBroadcast(
        new JsonRPCResponseError('already known'),
      ),
    ).resolves.toBe(false);
  });

  // A sponsor quote is bound to one nonce. A send the backend refused at
  // admission (40209: the nonce no longer matches the quote) was never
  // executed, so the tx the user corrected on the confirm page may be signed
  // instead of the refused payload being sent again.
  it.each(GAS_ACCOUNT_SUBMIT_REJECTED_CODES)(
    'holds for a sponsored send refused at admission (%s)',
    async (code) => {
      const vault = buildVaultWithCustomRpc(undefined);
      await expect(
        vault.isSignedTxRejectedByBroadcast(serverError(code)),
      ).resolves.toBe(true);
    },
  );

  // Execute and transport failures: the tx may already be on chain.
  it.each([40_203, 90_200, 90_205, 90_219, 400])(
    'does not hold for a sponsored send whose result is unknown (%s)',
    async (code) => {
      const vault = buildVaultWithCustomRpc(undefined);
      await expect(
        vault.isSignedTxRejectedByBroadcast(serverError(code)),
      ).resolves.toBe(false);
    },
  );

  it('does not hold for an admission refusal when a custom RPC did the broadcast', async () => {
    const vault = buildVaultWithCustomRpc({
      rpc: 'https://rpc.example.test',
      enabled: true,
    });
    await expect(
      vault.isSignedTxRejectedByBroadcast(serverError(40_209)),
    ).resolves.toBe(false);
  });
});

// A native transfer is estimated with a placeholder value so that a max send,
// whose value plus fee exceeds the balance, can still be simulated.
describe('EvmVault native transfer fee estimate value', () => {
  const estimateValue = async (
    encodedTx: IEncodedTxEvm,
    networkId?: string,
  ) => {
    const vault = buildVault();
    if (networkId) {
      vault.networkId = networkId;
    }
    const result = await vault.buildEstimateFeeParams({ encodedTx });
    return result.encodedTx?.value;
  };

  // A zero-value call reverts on a deposit forwarder that sweeps its balance
  // (OK-68414) and is priced lower than a value transfer on some chains.
  it.each(['0x1', '0x1bc16d674ec80000', '1000000000000000000'])(
    'estimates a transfer of %s with one wei instead of zero',
    async (value) => {
      expect(await estimateValue({ ...baseEncodedTx, value })).toBe('0x1');
    },
  );

  it.each(['0x0', '0x', '0', '0x00'])(
    'keeps a transfer of %s at zero value',
    async (value) => {
      expect(await estimateValue({ ...baseEncodedTx, value })).toBe('0x0');
    },
  );

  it('keeps the real value of a contract call', async () => {
    expect(
      await estimateValue({
        ...baseEncodedTx,
        data: '0xd0e30db0',
        value: '0x1bc16d674ec80000',
      }),
    ).toBe('0x1bc16d674ec80000');
  });

  it('keeps one wei for a zero-value transfer on Filecoin EVM', async () => {
    expect(await estimateValue(baseEncodedTx, presetNetworksMap.fevm.id)).toBe(
      '0x1',
    );
  });
});

// OK-67032: an access list is part of the signed bytes, so fee estimation
// and replacement must describe the same transaction that gets signed.
describe('EvmVault access list', () => {
  const accessList = [
    {
      address: `0x${'00'.repeat(20)}`,
      storageKeys: [`0x${'22'.repeat(32)}`, `0x${'11'.repeat(32)}`],
    },
  ];
  const sentTx: IEncodedTxEvm = {
    ...baseEncodedTx,
    data: '0x12345678',
    nonce: 3,
    gasLimit: '0x5208',
    maxFeePerGas: '0x77359400',
    maxPriorityFeePerGas: '0x3b9aca00',
  };

  describe('buildEstimateFeeParams', () => {
    it('sends the access list with the fee estimate', async () => {
      const { encodedTx } = await buildVault().buildEstimateFeeParams({
        encodedTx: { ...sentTx, accessList },
      });
      expect(encodedTx?.accessList).toEqual(accessList);
    });

    it('leaves out an empty access list', async () => {
      const { encodedTx } = await buildVault().buildEstimateFeeParams({
        encodedTx: { ...sentTx, accessList: [] },
      });
      expect(encodedTx).not.toHaveProperty('accessList');
    });

    // The estimate has to price the transaction the signer will send, and
    // these two never carry the list.
    it('leaves out the access list for a QR wallet, which signs without it', async () => {
      const vault = buildVault();
      vault.walletId = 'qr-00000000-0000-0000-0000-000000000000';
      const { encodedTx } = await vault.buildEstimateFeeParams({
        encodedTx: { ...sentTx, accessList },
      });
      expect(encodedTx).not.toHaveProperty('accessList');
    });

    it('leaves out the access list on a chain that rejects access lists', async () => {
      const vault = buildVault();
      vault.networkId = 'evm--324';
      const { encodedTx } = await vault.buildEstimateFeeParams({
        encodedTx: { ...sentTx, accessList },
      });
      expect(encodedTx).not.toHaveProperty('accessList');
    });
  });

  describe('buildReplaceEncodedTx', () => {
    const buildDecodedTx = (encodedTx: IEncodedTxEvm) =>
      ({ encodedTx, nonce: 3 }) as unknown as IDecodedTx;

    it('keeps the access list when speeding up', async () => {
      const replacement = await buildVault().buildReplaceEncodedTx({
        decodedTx: buildDecodedTx({ ...sentTx, accessList }),
        replaceType: EReplaceTxType.SpeedUp,
      });
      expect(replacement.accessList).toEqual(accessList);
    });

    it('takes the access list from the encrypted original when one is stored', async () => {
      const vault = buildVault();
      vault.backgroundApi = {
        servicePassword: {
          decryptByInstanceId: jest
            .fn()
            .mockResolvedValue(JSON.stringify({ ...sentTx, accessList })),
        },
      } as unknown as EvmVault['backgroundApi'];

      const replacement = await vault.buildReplaceEncodedTx({
        decodedTx: {
          ...buildDecodedTx({
            ...sentTx,
            accessList: [{ address: `0x${'99'.repeat(20)}`, storageKeys: [] }],
          }),
          encodedTxEncrypted: 'encrypted',
        },
        replaceType: EReplaceTxType.SpeedUp,
      });
      expect(replacement.accessList).toEqual(accessList);
    });

    it('drops the access list when cancelling', async () => {
      const replacement = await buildVault().buildReplaceEncodedTx({
        decodedTx: buildDecodedTx({ ...sentTx, accessList }),
        replaceType: EReplaceTxType.Cancel,
      });
      expect(replacement).not.toHaveProperty('accessList');
    });
  });
});

describe('EvmVault native transfer hex data', () => {
  const from = '0x1111111111111111111111111111111111111111';
  const to = '0x2222222222222222222222222222222222222222';

  const buildNativeTransfer = async (hexData?: string) => {
    const vault = buildVault();
    jest.spyOn(vault, 'getNetwork').mockResolvedValue(presetNetworksMap.base);
    return vault.buildEncodedTx({
      transfersInfo: [
        {
          from,
          to,
          amount: '0.01',
          hexData,
          tokenInfo: {
            address: '',
            name: 'Ether',
            symbol: 'ETH',
            networkId: presetNetworksMap.base.id,
            decimals: 18,
            isNative: true,
          },
        },
      ],
    });
  };

  it('attaches prefixed whole-byte data as is', async () => {
    const encodedTx = await buildNativeTransfer('0x363636');
    expect(encodedTx.data).toBe('0x363636');
  });

  it.each([undefined, ''])('sends empty data for %p', async (hexData) => {
    const encodedTx = await buildNativeTransfer(hexData);
    expect(encodedTx.data).toBe('0x');
  });

  it.each(['666', 'deadbeef', '0x666', 'hello'])(
    'refuses %s instead of passing it on or dropping it',
    async (hexData) => {
      await expect(buildNativeTransfer(hexData)).rejects.toThrow(
        'transferInfo.hexData is not a valid hex string',
      );
    },
  );
});
