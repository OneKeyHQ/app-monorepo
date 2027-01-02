/*
yarn jest packages/kit-bg/src/vaults/impls/tron/Vault.signingChecks.test.ts

A TRON tx comes built from the wallet proxy. Before it is signed it has to be
the tx the user confirmed: the energy rental within its quote, the approval
with its token, spender and allowance, the swap with its call.
*/
import { cloneDeep } from 'lodash';
import TronWeb from 'tronweb';

import CoreChainImported from '@onekeyhq/core/src/chains/tron/CoreChainImported';
import { encryptImportedCredential } from '@onekeyhq/core/src/secret';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  TRON_DEFAULT_FEE_LIMIT,
  tronRentalRecipientsMainnet,
} from '@onekeyhq/shared/src/consts/chainConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  ETronResourceRentalPayType,
  type ISendFeePayment,
  type ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { EEarlierBroadcastAttempt } from '../../types';

import { encodeTronContractCallData } from './bulkSendUtils';
import VaultTron from './Vault';

import type { IApproveInfo, ITransferInfo } from '../../types';
import type { Types } from 'tronweb';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

const networkId = 'tron--0x2b6653dc';
const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
// One-time keys: none of these addresses is anyone's.
const addressOf = (byte: string) =>
  TronWeb.utils.crypto.pkToAddress(byte.repeat(32)) as string;
const sender = addressOf('0a');
const payee = addressOf('0b');
const spender = addressOf('0c');
const router = addressOf('0d');
const other = addressOf('0e');
const toHex = (address: string) => TronWeb.utils.address.toHex(address);

type ITx = Types.Transaction;
type IValue = Record<string, unknown>;
type ITamper = (tx: ITx) => ITx;

// As a node does it: raw_data_hex and txID follow the fields.
function seal(tx: ITx): ITx {
  const pb = TronWeb.utils.transaction.txJsonToPb(tx);
  return {
    ...tx,
    raw_data_hex: TronWeb.utils.transaction
      .txPbToRawDataHex(pb)
      .replace(/^0x/, ''),
    txID: TronWeb.utils.transaction.txPbToTxID(pb).replace(/^0x/, ''),
  };
}

function nodeTx(type: string, value: IValue, feeLimit?: number): ITx {
  return seal({
    visible: false,
    raw_data: {
      ref_block_bytes: '876b',
      ref_block_hash: '9da843b197f44c6c',
      expiration: 1_796_199_918_000,
      timestamp: 1_796_199_258_952,
      ...(feeLimit ? { fee_limit: feeLimit } : null),
      contract: [
        {
          type,
          parameter: {
            type_url: `type.googleapis.com/protocol.${type}`,
            value,
          },
        },
      ],
    },
  } as unknown as ITx);
}

// The tx a node builds for a triggerSmartContract request
function nodeCallTx([contract, method, options, params, from]: unknown[]): ITx {
  const { callValue, feeLimit } = options as {
    callValue?: string;
    feeLimit?: number;
  };
  return nodeTx(
    'TriggerSmartContract',
    {
      owner_address: toHex(from as string),
      contract_address: toHex(contract as string),
      data: encodeTronContractCallData({
        methodSignature: method as string,
        parameters: params as { type: string; value: unknown }[],
      }),
      ...(Number(callValue) ? { call_value: Number(callValue) } : null),
    },
    feeLimit ?? TRON_DEFAULT_FEE_LIMIT,
  );
}

const valueOf = (tx: ITx) =>
  tx.raw_data.contract[0].parameter.value as unknown as IValue;

// A tx that is consistent in itself and says something else
const withValue =
  (change: IValue): ITamper =>
  (tx) =>
    nodeTx(
      tx.raw_data.contract[0].type,
      { ...valueOf(tx), ...change },
      tx.raw_data.fee_limit as number | undefined,
    );

const withOtherType: ITamper = (tx) =>
  tx.raw_data.contract[0].type === 'TransferContract'
    ? nodeTx('FreezeBalanceV2Contract', {
        owner_address: valueOf(tx).owner_address,
        frozen_balance: valueOf(tx).amount,
        resource: 'ENERGY',
      })
    : nodeTx('TransferContract', {
        owner_address: valueOf(tx).owner_address,
        to_address: toHex(other),
        amount: 1,
      });

const withSecondContract: ITamper = (tx) => ({
  ...tx,
  raw_data: {
    ...tx.raw_data,
    contract: [tx.raw_data.contract[0], tx.raw_data.contract[0]],
  } as ITx['raw_data'],
});

const withoutContract: ITamper = (tx) => ({
  ...tx,
  raw_data: { ...tx.raw_data, contract: [] } as unknown as ITx['raw_data'],
});

const withOtherTxID: ITamper = (tx) => ({ ...tx, txID: 'ab'.repeat(32) });

const withOtherRawDataHex: ITamper = (tx) => ({
  ...tx,
  raw_data_hex: withValue({ owner_address: toHex(other) })(tx).raw_data_hex,
});

const withoutRawDataHex: ITamper = (tx) =>
  ({ ...tx, raw_data_hex: undefined }) as unknown as ITx;

// As a site may write it: the same bytes, so the same transaction id
const prefixed = (data: string) => `0x${data}`;
const upperCase = (data: string) => data.toUpperCase();
const prefixedUpperCase = (data: string) => `0x${data.toUpperCase()}`;

const withPermission: ITamper = (tx) =>
  seal({
    ...tx,
    raw_data: {
      ...tx.raw_data,
      contract: [{ ...tx.raw_data.contract[0], Permission_id: 2 }],
    } as ITx['raw_data'],
  });

const tokenCallData = (method: string, address: string, amount: string) =>
  encodeTronContractCallData({
    methodSignature: `${method}(address,uint256)`,
    parameters: [
      { type: 'address', value: address },
      { type: 'uint256', value: amount },
    ],
  });

// `build` and `extend` change what the server answers at each step.
function makeVault({
  build = (tx) => tx,
  extend = (tx) => tx,
  order = undefined,
}: { build?: ITamper; extend?: ITamper; order?: ITx } = {}) {
  const sendProxyRequest = jest.fn(
    async ({
      body: [{ params }],
    }: {
      body: { params: { method: string; params: unknown[] } }[];
    }) => {
      if (params.method === 'transactionBuilder.extendExpiration') {
        return [extend(params.params[0] as ITx)];
      }
      if (params.method === 'transactionBuilder.sendTrx') {
        const [to, amount, from] = params.params as string[];
        return [
          build(
            nodeTx('TransferContract', {
              owner_address: toHex(from),
              to_address: toHex(to),
              amount: Number(amount),
            }),
          ),
        ];
      }
      return [
        {
          result: { result: true },
          transaction: build(nodeCallTx(params.params)),
        },
      ];
    },
  );
  const sendProxyRequestWithTrxRes = jest.fn(
    async ({ body }: { body: { url: string } }) =>
      body.url === '/api/v1/order/create'
        ? { orderId: 'order-1', transaction: order }
        : { tx_ids: [order?.txID] },
  );
  const signTransaction = jest.fn(
    async ({ unsignedTx }: { unsignedTx: IUnsignedTxPro }) => {
      const tx = unsignedTx.encodedTx as ITx;
      return { txid: tx.txID, rawTx: JSON.stringify(tx), encodedTx: tx };
    },
  );
  const vault = Object.assign(Object.create(VaultTron.prototype) as VaultTron, {
    accountId: "hd-1--m/44'/195'/0'/0/0",
    networkId,
    getNetwork: async () => ({ isTestnet: false, decimals: 6 }),
    getAccountAddress: async () => sender,
    signTransaction,
    backgroundApi: {
      serviceAccountProfile: { sendProxyRequest, sendProxyRequestWithTrxRes },
      serviceSend: {
        getEarlierBroadcastAttempt: async () => EEarlierBroadcastAttempt.None,
      },
      serviceToken: {
        getToken: async ({
          tokenIdOnNetwork,
        }: {
          tokenIdOnNetwork: string;
        }) => ({
          address: tokenIdOnNetwork,
          decimals: 6,
          name: 'Tether USD',
          symbol: 'USDT',
        }),
      },
      simpleDb: {
        chainResource: {
          hasTronRentalOrder: async () => false,
          addTronRentalOrders: async () => undefined,
        },
      },
      servicePassword: {
        promptPasswordVerifyByAccount: async () => ({ password: 'password' }),
      },
      serviceHardwareUI: {
        withHardwareProcessing: (callback: () => Promise<unknown>) =>
          callback(),
      },
    },
  });
  // What a send does with a tx: sign it once it is built
  const sign = async (encodedTx: unknown) =>
    vault.signTransaction({ unsignedTx: { encodedTx } } as never);
  return {
    vault,
    sign,
    signTransaction,
    sendProxyRequest,
    sendProxyRequestWithTrxRes,
  };
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('energy rental payment', () => {
  // Shown to the user: 3 of the token, 5 when TRX is bought along with it
  const rentalInfo = (
    symbol: 'TRX' | 'USDT' | 'USDD',
    isSwapTrxEnabled = false,
  ) =>
    ({
      payType:
        symbol === 'TRX'
          ? ETronResourceRentalPayType.Native
          : ETronResourceRentalPayType.Token,
      payTokenInfo: {
        symbol,
        payTxFeeAmount: '3',
        payPurchaseTrxAmount: '2',
        totalAmount: '5',
        extraTrxNum: 5,
      },
      isResourceRentalNeeded: true,
      isResourceRentalEnabled: true,
      isSwapTrxEnabled,
      createOrderParams: { pledgeAddress: sender, pledgeNum: 65_000 },
    }) as unknown as ITronResourceRentalInfo;

  const trxPayment = (amount = 5_000_000) =>
    nodeTx('TransferContract', {
      owner_address: toHex(sender),
      to_address: toHex(payee),
      amount,
    });
  const tokenPayment = (amount = '3000000') =>
    nodeCallTx([
      USDT,
      'transfer(address,uint256)',
      {},
      [
        { type: 'address', value: payee },
        { type: 'uint256', value: amount },
      ],
      sender,
    ]);

  async function rent(order: ITx, info: ITronResourceRentalInfo) {
    const made = makeVault({ order });
    const result = made.vault.preActionsBeforeSending({
      unsignedTxs: [{ uuid: 'u1', encodedTx: trxPayment() } as never],
      feePayer: 'user',
      tronResourceRentalInfo: info,
    });
    return { ...made, result };
  }

  it.each<[string, ITx, ITronResourceRentalInfo]>([
    ['TRX', trxPayment(), rentalInfo('TRX')],
    ['a token', tokenPayment(), rentalInfo('USDT')],
  ])(
    'orders nothing in %s when the Gas Account pays the network fee',
    async (_name, order, tronResourceRentalInfo) => {
      const { vault, signTransaction, sendProxyRequestWithTrxRes } = makeVault({
        order,
      });
      await expect(
        vault.preActionsBeforeSending({
          unsignedTxs: [{ uuid: 'u1', encodedTx: trxPayment() } as never],
          // The types allow no such pair
          ...({
            feePayer: 'gasAccount',
            tronResourceRentalInfo,
          } as unknown as ISendFeePayment),
        }),
      ).rejects.toBeInstanceOf(OneKeyLocalError);
      expect(sendProxyRequestWithTrxRes).not.toHaveBeenCalled();
      expect(signTransaction).not.toHaveBeenCalled();
    },
  );

  it('has nothing to do before a send the Gas Account pays for', async () => {
    const { vault, sendProxyRequestWithTrxRes } = makeVault();
    await expect(
      vault.preActionsBeforeSending({
        unsignedTxs: [{ uuid: 'u1', encodedTx: trxPayment() } as never],
        feePayer: 'gasAccount',
      }),
    ).resolves.toBeUndefined();
    expect(sendProxyRequestWithTrxRes).not.toHaveBeenCalled();
  });

  it.each<[string, ITx, ITronResourceRentalInfo]>([
    ['TRX', trxPayment(), rentalInfo('TRX')],
    ['TRX below the quote', trxPayment(4_999_999), rentalInfo('TRX')],
    ['a token', tokenPayment(), rentalInfo('USDT')],
    [
      'a token that also buys TRX',
      tokenPayment('5000000'),
      rentalInfo('USDT', true),
    ],
  ])('signs a payment in %s', async (_name, order, info) => {
    const { result, signTransaction } = await rent(order, info);

    await expect(result).resolves.toEqual({
      preSendTx: { txid: order.txID, orderId: 'order-1' },
    });
    expect(signTransaction).toHaveBeenCalledTimes(1);
    expect(signTransaction.mock.calls[0][0].unsignedTx.encodedTx).toEqual(
      order,
    );
  });

  it.each<[string, (txID: string) => string]>([
    ['as a node does', (txID) => txID],
    ['with 0x', prefixed],
    ['in upper case', upperCase],
    ['with 0x in upper case', prefixedUpperCase],
  ])('rents once for a tx with its id written %s', async (_name, write) => {
    const { vault, sendProxyRequestWithTrxRes } = makeVault({
      order: trxPayment(),
    });
    const shownTx = trxPayment(1_500_000);
    const encodedTx = { ...shownTx, txID: write(shownTx.txID) };
    const before = cloneDeep(encodedTx);
    const password = 'password';
    const imported = await encryptImportedCredential({
      password,
      credential: { privateKey: '0a'.repeat(32) },
    });
    // The steps of a send, up to the signature of a software wallet
    const send = async () => {
      const tronResourceRentalInfo = rentalInfo('TRX');
      const unsignedTx = { uuid: 'u1', encodedTx } as unknown as IUnsignedTxPro;
      await vault.preActionsBeforeSending({
        unsignedTxs: [unsignedTx],
        feePayer: 'user',
        tronResourceRentalInfo,
      });
      return new CoreChainImported().signTransaction({
        networkInfo: {
          networkChainCode: 'tron',
          chainId: '0x2b6653dc',
          networkId,
          networkImpl: 'tron',
          isTestnet: false,
        },
        password,
        credentials: { imported },
        account: { address: sender, path: '' },
        unsignedTx: await vault.updateUnsignedTx({
          unsignedTx,
          tronResourceRentalInfo,
        }),
      });
    };

    const signedTx = await send()
      .catch(send)
      .catch(() => undefined);

    expect(
      sendProxyRequestWithTrxRes.mock.calls.map(([{ body }]) => body.url),
    ).toEqual(['/api/v1/order/create', '/api/tronRent/uploadHash']);
    expect(signedTx?.txid).toBe(shownTx.txID);
    const { signature, ...signedContent } = JSON.parse(
      signedTx?.rawTx ?? '{}',
    ) as ITx & { signature: string[] };
    expect(signedContent).toEqual(shownTx);
    // r and s; the recovery byte has two ways to be written
    expect(signature[0].slice(0, 128)).toBe(
      TronWeb.utils.crypto
        .signBytes('0a'.repeat(32), Buffer.from(shownTx.raw_data_hex, 'hex'))
        .replace(/^0x/, '')
        .slice(0, 128),
    );
    expect(encodedTx).toStrictEqual(before);
  });

  const refuses = async (order: ITx, info: ITronResourceRentalInfo) => {
    const { result, signTransaction, sendProxyRequestWithTrxRes } = await rent(
      order,
      info,
    );
    await expect(result).rejects.toBeInstanceOf(OneKeyLocalError);
    expect(signTransaction).not.toHaveBeenCalled();
    // and the order is not reported as paid
    expect(
      sendProxyRequestWithTrxRes.mock.calls.map(([{ body }]) => body.url),
    ).toEqual(['/api/v1/order/create']);
  };

  it.each<[string, ITamper]>([
    ['a second contract', withSecondContract],
    ['no contract', withoutContract],
    ['another contract type', withOtherType],
    ['another payer', withValue({ owner_address: toHex(other) })],
    ['an amount above the quote', withValue({ amount: 5_000_001 })],
    ['another transaction id', withOtherTxID],
    ['other raw bytes', withOtherRawDataHex],
    ['no raw bytes', withoutRawDataHex],
    ['another currency', () => tokenPayment()],
  ])('does not sign a TRX payment with %s', async (_name, tamper) => {
    await refuses(tamper(trxPayment()), rentalInfo('TRX'));
  });

  it.each<[string, ITamper]>([
    ['a second contract', withSecondContract],
    ['no contract', withoutContract],
    ['another contract type', withOtherType],
    ['another payer', withValue({ owner_address: toHex(other) })],
    ['another token', withValue({ contract_address: toHex(other) })],
    [
      'an amount above the quote',
      withValue({ data: tokenCallData('transfer', payee, '3000001') }),
    ],
    [
      'another method',
      withValue({ data: tokenCallData('approve', payee, '3000000') }),
    ],
    [
      'longer call data',
      (tx) => withValue({ data: `${valueOf(tx).data as string}00` })(tx),
    ],
    ['TRX sent along', withValue({ call_value: 1 })],
    [
      'a TRC-10 token sent along',
      withValue({ call_token_value: 1, token_id: 1_000_001 }),
    ],
    ['a TRC-10 token named', withValue({ token_id: 1_000_001 })],
    ['a TRC-10 amount', withValue({ call_token_value: 1 })],
    [
      'a recipient above 20 bytes',
      (tx) =>
        withValue({
          data: (valueOf(tx).data as string).replace(/^a9059cbb0/, 'a9059cbb1'),
        })(tx),
    ],
    [
      'a recipient behind another address prefix',
      (tx) => {
        const data = valueOf(tx).data as string;
        return withValue({ data: `${data.slice(0, 30)}ff${data.slice(32)}` })(
          tx,
        );
      },
    ],
    ['another transaction id', withOtherTxID],
    ['other raw bytes', withOtherRawDataHex],
    ['no raw bytes', withoutRawDataHex],
    ['another currency', () => trxPayment(1)],
  ])('does not sign a token payment with %s', async (_name, tamper) => {
    await refuses(tamper(tokenPayment()), rentalInfo('USDT'));
  });

  it('holds a token payment against the amount shown without the TRX purchase', async () => {
    await refuses(tokenPayment('5000000'), rentalInfo('USDT'));
  });

  it.each([
    ['no quote', undefined],
    ['a quote that is no number', { totalAmount: 'abc' }],
    ['an unlimited quote', { totalAmount: 'Infinity' }],
    ['a quote of nothing', { totalAmount: '0' }],
  ])('orders nothing with %s', async (_name, change) => {
    const info = rentalInfo('TRX');
    const { result, signTransaction, sendProxyRequestWithTrxRes } = await rent(
      trxPayment(),
      {
        ...info,
        payTokenInfo: change &&
          info.payTokenInfo && {
            ...info.payTokenInfo,
            ...change,
          },
      },
    );
    await expect(result).rejects.toBeInstanceOf(OneKeyLocalError);
    expect(sendProxyRequestWithTrxRes).not.toHaveBeenCalled();
    expect(signTransaction).not.toHaveBeenCalled();
  });

  it('orders nothing once the quote ran out while the account was read', async () => {
    const { vault, signTransaction, sendProxyRequestWithTrxRes } = makeVault({
      order: trxPayment(),
    });
    let now = 100;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(vault, 'getAccountAddress').mockImplementation(async () => {
      now = 200;
      return sender;
    });

    await expect(
      vault.preActionsBeforeSending({
        unsignedTxs: [{ uuid: 'u1', encodedTx: trxPayment() } as never],
        feePayer: 'user',
        tronResourceRentalInfo: rentalInfo('TRX'),
        reviewQuoteValidUntil: 150,
      }),
    ).resolves.toEqual({ reviewQuoteExpiredBeforeSubmit: true });
    expect(sendProxyRequestWithTrxRes).not.toHaveBeenCalled();
    expect(signTransaction).not.toHaveBeenCalled();
  });

  describe('once the recipients are listed', () => {
    beforeEach(() => {
      tronRentalRecipientsMainnet.push(payee);
    });
    afterEach(() => {
      tronRentalRecipientsMainnet.length = 0;
    });

    it('signs a payment to one of them', async () => {
      const trx = await rent(trxPayment(), rentalInfo('TRX'));
      await trx.result;
      expect(trx.signTransaction).toHaveBeenCalledTimes(1);
      const token = await rent(tokenPayment(), rentalInfo('USDT'));
      await token.result;
      expect(token.signTransaction).toHaveBeenCalledTimes(1);
    });

    it('does not sign a payment to another recipient', async () => {
      await refuses(
        withValue({ to_address: toHex(other) })(trxPayment()),
        rentalInfo('TRX'),
      );
      await refuses(
        withValue({ data: tokenCallData('transfer', other, '3000000') })(
          tokenPayment(),
        ),
        rentalInfo('USDT'),
      );
    });
  });
});

const approveInfo = {
  owner: sender,
  spender,
  amount: '10',
  tokenInfo: {
    address: USDT,
    decimals: 6,
    isNative: false,
    name: 'Tether USD',
    symbol: 'USDT',
  },
} as unknown as IApproveInfo;

const approveTampers: [string, ITamper][] = [
  ['a second contract', withSecondContract],
  ['another contract type', withOtherType],
  ['another owner', withValue({ owner_address: toHex(other) })],
  ['another token', withValue({ contract_address: toHex(other) })],
  [
    'another spender',
    withValue({ data: tokenCallData('approve', other, '10000000') }),
  ],
  [
    'another allowance',
    withValue({ data: tokenCallData('approve', spender, '10000001') }),
  ],
  [
    'another method',
    withValue({ data: tokenCallData('transfer', spender, '10000000') }),
  ],
  ['another transaction id', withOtherTxID],
  ['other raw bytes', withOtherRawDataHex],
];

describe('token approval', () => {
  it('signs the approval that was asked for', async () => {
    const { vault, sign, signTransaction } = makeVault();
    const tx = await vault._buildEncodedTxFromApprove({ approveInfo });
    await sign(tx);

    expect(valueOf(tx as ITx)).toEqual({
      owner_address: toHex(sender),
      contract_address: toHex(USDT),
      data: tokenCallData('approve', spender, '10000000'),
    });
    expect(signTransaction).toHaveBeenCalledTimes(1);
  });

  describe.each(['build', 'extend'] as const)('on %s', (step) => {
    it.each(approveTampers)('does not sign one with %s', async (_n, tamper) => {
      const { vault, sign, signTransaction } = makeVault({ [step]: tamper });
      await expect(
        vault._buildEncodedTxFromApprove({ approveInfo }).then(sign),
      ).rejects.toThrow();
      expect(signTransaction).not.toHaveBeenCalled();
    });
  });
});

describe('token approval with another allowance', () => {
  // The approval on the confirm page, before the allowance is edited to 10
  const shownTx = () =>
    nodeCallTx([
      USDT,
      'approve(address,uint256)',
      {},
      [
        { type: 'address', value: spender },
        { type: 'uint256', value: '99000000' },
      ],
      sender,
    ]);
  const edit = (
    vault: VaultTron,
    {
      allowance = '10',
      isUnlimited = false,
      ...unsignedTx
    }: Partial<IUnsignedTxPro> & {
      allowance?: string;
      isUnlimited?: boolean;
    } = { approveInfo },
  ) =>
    vault
      .updateUnsignedTx({
        unsignedTx: { encodedTx: shownTx(), ...unsignedTx } as IUnsignedTxPro,
        tokenApproveInfo: { allowance, isUnlimited },
      })
      .then(({ encodedTx }) => encodedTx as ITx);

  it.each([
    ['the app asked for', { approveInfo }],
    ['a site asked for', {}],
  ])('signs the edit of an approval %s', async (_name, unsignedTx) => {
    const { vault, sign, signTransaction } = makeVault();
    const tx = await edit(vault, unsignedTx);
    await sign(tx);
    expect(valueOf(tx)).toEqual({
      owner_address: toHex(sender),
      contract_address: toHex(USDT),
      data: tokenCallData('approve', spender, '10000000'),
    });
    expect(signTransaction).toHaveBeenCalledTimes(1);

    const unlimited = await edit(vault, { ...unsignedTx, isUnlimited: true });
    expect(valueOf(unlimited).data).toBe(
      `${tokenCallData('approve', spender, '0').slice(0, 72)}${'f'.repeat(64)}`,
    );
  });

  describe.each(['build', 'extend'] as const)('on %s', (step) => {
    it.each(approveTampers)('does not sign one with %s', async (_n, tamper) => {
      const { vault, sign, signTransaction } = makeVault({ [step]: tamper });
      await expect(edit(vault).then(sign)).rejects.toThrow();
      expect(signTransaction).not.toHaveBeenCalled();
    });
  });

  it('keeps to the spender and token of the request, not of the shown tx', async () => {
    const { vault } = makeVault();
    const tx = await edit(vault, {
      approveInfo,
      encodedTx: withValue({
        contract_address: toHex(other),
        data: tokenCallData('approve', other, '99000000'),
      })(shownTx()),
    });
    expect(valueOf(tx)).toMatchObject({
      contract_address: toHex(USDT),
      data: tokenCallData('approve', spender, '10000000'),
    });
  });

  describe.each([
    ['with 0x', prefixed],
    ['in upper case', upperCase],
    ['with 0x in upper case', prefixedUpperCase],
  ])('with call data written %s', (_format, write) => {
    const written = () =>
      withValue({ data: write(valueOf(shownTx()).data as string) })(shownTx());

    it('is the same transaction', () => {
      expect(written().txID).toBe(shownTx().txID);
    });

    it.each([
      ['the app asked for', { approveInfo }],
      ['a site asked for', {}],
    ])('edits an approval %s', async (_name, unsignedTx) => {
      const { vault, sign, signTransaction } = makeVault();
      const tx = await edit(vault, { ...unsignedTx, encodedTx: written() });
      await sign(tx);
      expect(valueOf(tx).data).toBe(
        tokenCallData('approve', spender, '10000000'),
      );
      expect(signTransaction).toHaveBeenCalledTimes(1);
    });

    it.each(['approve', 'transfer'])('reads the %s', async (method) => {
      const { vault } = makeVault();
      // The view of the action alone: the vault has no more of a backend here
      jest
        .spyOn(vault, 'buildTxTransferAssetAction')
        .mockImplementation(
          async ({ to, transfers }) => ({ to, transfers }) as never,
        );
      const plain = tokenCallData(method, spender, '99000000');
      const read = (data: string) =>
        vault._buildTxActionFromContract({
          encodedTx: withValue({ data })(shownTx()),
        });
      const action = await read(write(plain));
      expect(action?.action).toBeDefined();
      expect(action).toEqual(await read(plain));
    });
  });

  it.each<[string, ITamper]>([
    [
      'calls another method',
      withValue({ data: tokenCallData('increaseApproval', spender, '1') }),
    ],
    ['has no call data', withValue({ data: undefined })],
    [
      // other bytes than the approval, see normalizeTronCallData
      'starts with 0X',
      (tx) => withValue({ data: `0X${valueOf(tx).data as string}` })(tx),
    ],
    ['is no contract call', withOtherType],
    ['holds a second contract', withSecondContract],
    [
      'is paid for by another account',
      withValue({ owner_address: toHex(other) }),
    ],
    ['names a permission', withPermission],
  ])(
    'refuses to edit the allowance of a transaction that %s',
    async (_name, change) => {
      const { vault, sign, signTransaction } = makeVault();
      await expect(
        edit(vault, { approveInfo, encodedTx: change(shownTx()) }).then(sign),
      ).rejects.toMatchObject({
        autoToast: true,
        message: expect.stringContaining('cannot be edited') as string,
      });
      expect(signTransaction).not.toHaveBeenCalled();
    },
  );

  it.each(['abc', '', '-1', 'NaN'])(
    'says so when the allowance is %p',
    async (allowance) => {
      const { vault } = makeVault();
      await expect(
        edit(vault, { approveInfo, allowance }),
      ).rejects.toMatchObject({
        autoToast: true,
        message: 'Invalid token allowance',
      });
    },
  );

  it.each([
    ['the proxy fails', undefined, '10'],
    ['the allowance is no number', (tx: ITx) => tx, 'abc'],
  ])(
    'stops instead of going back to the shown approval when %s',
    async (_name, build, allowance) => {
      const { vault, sign, signTransaction } = makeVault({
        build:
          build ??
          (() => {
            throw new OneKeyLocalError('proxy failed');
          }),
      });
      await expect(
        edit(vault, { approveInfo, allowance }).then(sign),
      ).rejects.toMatchObject({ autoToast: true });
      expect(signTransaction).not.toHaveBeenCalled();
    },
  );
});

describe('transfer', () => {
  const transfersInfo = (isNative: boolean) =>
    [
      {
        from: sender,
        to: payee,
        amount: '1.5',
        tokenInfo: isNative
          ? { address: '', decimals: 6, isNative, name: 'TRX', symbol: 'TRX' }
          : { ...approveInfo.tokenInfo, isNative },
      },
    ] as never;

  it.each([
    ['TRX', true],
    ['token', false],
  ])('signs a %s transfer', async (_name, isNative) => {
    const { vault, sign, signTransaction } = makeVault();
    await vault
      ._buildEncodedTxFromTransfer({ transfersInfo: transfersInfo(isNative) })
      .then(sign);
    expect(signTransaction).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['TRX', true],
    ['token', false],
  ])(
    'does not sign a %s transfer changed while it was extended',
    async (_name, isNative) => {
      const { vault, sign, signTransaction } = makeVault({
        extend: withValue({ owner_address: toHex(other) }),
      });
      await expect(
        vault
          ._buildEncodedTxFromTransfer({
            transfersInfo: transfersInfo(isNative),
          })
          .then(sign),
      ).rejects.toThrow();
      expect(signTransaction).not.toHaveBeenCalled();
    },
  );
});

describe('transfer with a memo', () => {
  const transfer = (
    isNative: boolean,
    memo: Partial<ITransferInfo>,
  ): ITransferInfo => ({
    from: sender,
    to: payee,
    amount: '1.5',
    tokenInfo: isNative
      ? { address: '', decimals: 6, isNative, name: 'TRX', symbol: 'TRX' }
      : {
          address: USDT,
          decimals: 6,
          isNative,
          name: 'Tether USD',
          symbol: 'USDT',
        },
    ...memo,
  });
  // The first build, and the one after an energy rental was paid
  type IBuild = (
    vault: VaultTron,
    transfersInfo: ITransferInfo[],
  ) => Promise<unknown>;
  const builds: [string, IBuild][] = [
    [
      'build',
      (vault, transfersInfo) => vault.buildEncodedTx({ transfersInfo }),
    ],
    [
      'rebuild after a rental',
      (vault, transfersInfo) =>
        vault._updateTxAfterResourceRental({
          encodedTx: {} as never,
          tronResourceRentalInfo: {
            isResourceRentalEnabled: true,
            isResourceRentalNeeded: true,
          } as ITronResourceRentalInfo,
          transfersInfo,
        }),
    ],
  ];

  describe.each(builds)('%s', (_build, build) => {
    describe.each([
      ['TRX', true],
      ['USDT', false],
    ])('of %s', (symbol, isNative) => {
      it.each<[string, Partial<ITransferInfo>]>([
        ['a memo', { memo: '12345' }],
        ['an opReturn', { opReturn: '=:e:0xabc' }],
      ])('refuses %s before any request', async (_name, memo) => {
        const { vault, sendProxyRequest } = makeVault();
        await expect(
          build(vault, [transfer(isNative, memo)]),
        ).rejects.toMatchObject({
          className: 'OneKeyLocalError',
          key: 'swap_provider_requires_memo__msg',
          info: { symbol },
        });
        expect(sendProxyRequest).not.toHaveBeenCalled();
      });

      it.each<[string, Partial<ITransferInfo>]>([
        ['none', {}],
        ['an undefined one', { memo: undefined, opReturn: undefined }],
        ['an empty one', { memo: '', opReturn: '' }],
      ])('goes on with %s', async (_name, memo) => {
        const { vault, sendProxyRequest } = makeVault();
        await expect(
          build(vault, [transfer(isNative, memo)]),
        ).resolves.toHaveProperty('txID');
        expect(sendProxyRequest).toHaveBeenCalled();
      });
    });

    it('refuses a batch with a memo on one transfer', async () => {
      const { vault, sendProxyRequest } = makeVault();
      await expect(
        build(vault, [transfer(false, {}), transfer(false, { memo: '12345' })]),
      ).rejects.toMatchObject({ key: 'swap_provider_requires_memo__msg' });
      expect(sendProxyRequest).not.toHaveBeenCalled();
    });
  });
});

describe('swap call', () => {
  const functionSelector = 'swap(address,uint256)';
  const data = `0x${tokenCallData('swap', payee, '7')}`;
  const okx = (type: ESwapTabSwitchType) => (vault: VaultTron) =>
    vault.buildOkxSwapEncodedTx({
      okxTx: {
        from: sender,
        to: router,
        value: '25',
        data,
        signatureData: [JSON.stringify({ functionSelector })],
      },
      type,
    } as never);
  const swaps: [string, (vault: VaultTron) => Promise<unknown>][] = [
    ['OKX swap', okx(ESwapTabSwitchType.SWAP)],
    ['OKX bridge', okx(ESwapTabSwitchType.BRIDGE)],
    [
      'LiquidMesh swap',
      (vault) =>
        vault.buildLiquidMeshSwapEncodedTx({
          lmTx: { from: sender, to: router, value: '0x19', data },
        }),
    ],
  ];

  describe.each(swaps)('%s', (_swap, buildSwap) => {
    it('signs the call that was asked for', async () => {
      const { vault, sign, signTransaction } = makeVault();
      const tx = (await buildSwap(vault)) as ITx;
      await sign(tx);
      expect(valueOf(tx)).toEqual({
        owner_address: toHex(sender),
        contract_address: toHex(router),
        call_value: 25,
        data: data.slice(2),
      });
      expect(signTransaction).toHaveBeenCalledTimes(1);
    });

    it.each<[string, ITamper]>([
      ['a second contract', withSecondContract],
      ['another contract type', withOtherType],
      ['another owner', withValue({ owner_address: toHex(other) })],
      ['another contract', withValue({ contract_address: toHex(other) })],
      ['another amount', withValue({ call_value: 26 })],
      ['another call', withValue({ data: tokenCallData('swap', other, '7') })],
      ['another transaction id', withOtherTxID],
      ['other raw bytes', withOtherRawDataHex],
    ])('does not sign one with %s', async (_name, tamper) => {
      const { vault, sign, signTransaction } = makeVault({ extend: tamper });
      await expect(buildSwap(vault).then(sign)).rejects.toThrow();
      expect(signTransaction).not.toHaveBeenCalled();
    });
  });
});
