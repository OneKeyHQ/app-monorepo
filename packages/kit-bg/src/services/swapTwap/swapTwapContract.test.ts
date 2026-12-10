import { Interface, defaultAbiCoder } from '@ethersproject/abi';

import {
  COMPOSABLE_COW_ADDRESS,
  COW_TWAP_HANDLER_ADDRESS,
  EVM_NATIVE_TOKEN_ADDRESS,
  assertTwapCreateTxMatchesQuote,
  assertTwapRemoveTx,
  decodeTwapStaticInput,
} from './swapTwapContract';

const iface = new Interface([
  'function create((address handler, bytes32 salt, bytes staticInput) params, bool dispatch)',
  'function remove(bytes32 singleOrderHash)',
]);

const SELL = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const BUY = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const USER = '0x1111111111111111111111111111111111111111';
const SALT = `0x${'ab'.repeat(32)}`;
const APP_DATA = `0x${'cd'.repeat(32)}`;

const cowTwap = {
  numberOfParts: 6,
  timeBetweenParts: 3600,
  partSellAmount: '20000000000',
  minPartLimit: '17237000',
  totalSellAmount: '120000000000',
  appDataHash: APP_DATA,
  fullAppData: '{}',
};

function encodeStaticInput(overrides: Record<string, unknown> = {}) {
  return defaultAbiCoder.encode(
    [
      'tuple(address sellToken, address buyToken, address receiver, uint256 partSellAmount, uint256 minPartLimit, uint256 t0, uint256 n, uint256 t, uint256 span, bytes32 appData)',
    ],
    [
      {
        sellToken: SELL,
        buyToken: BUY,
        receiver: USER,
        partSellAmount: cowTwap.partSellAmount,
        minPartLimit: cowTwap.minPartLimit,
        t0: 1_796_800_000,
        n: cowTwap.numberOfParts,
        t: cowTwap.timeBetweenParts,
        span: 0,
        appData: APP_DATA,
        ...overrides,
      },
    ],
  );
}

function buildCreateTx({
  staticInput = encodeStaticInput(),
  handler = COW_TWAP_HANDLER_ADDRESS,
  to = COMPOSABLE_COW_ADDRESS,
  value = '0',
}: {
  staticInput?: string;
  handler?: string;
  to?: string;
  value?: string;
} = {}) {
  return {
    to,
    value,
    data: iface.encodeFunctionData('create', [
      { handler, salt: SALT, staticInput },
      true,
    ]),
  };
}

const baseParams = {
  twapSalt: SALT,
  twapStaticInput: encodeStaticInput(),
  cowTwap,
  sellToken: SELL.toLowerCase(),
  buyToken: BUY,
  receiver: USER,
};

describe('swapTwapContract', () => {
  test('decodes static input', () => {
    expect(decodeTwapStaticInput(encodeStaticInput())).toMatchObject({
      n: 6,
      t: 3600,
      span: 0,
      partSellAmount: cowTwap.partSellAmount,
    });
  });

  test('accepts a create tx matching the reviewed quote', () => {
    expect(() =>
      assertTwapCreateTxMatchesQuote({ ...baseParams, tx: buildCreateTx() }),
    ).not.toThrow();
  });

  test('accepts native buy token encoded as EVM native sentinel', () => {
    const staticInput = encodeStaticInput({
      buyToken: EVM_NATIVE_TOKEN_ADDRESS,
    });
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        buyToken: '',
        twapStaticInput: staticInput,
        tx: buildCreateTx({ staticInput }),
      }),
    ).not.toThrow();
  });

  test.each([
    ['unexpected contract', { to: USER }],
    ['unexpected value', { value: '1' }],
    ['unexpected handler', { handler: USER }],
  ])('rejects %s', (reason, overrides) => {
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        tx: buildCreateTx(overrides),
      }),
    ).toThrow(reason);
  });

  test('rejects a schedule different from the quote', () => {
    const staticInput = encodeStaticInput({ minPartLimit: '1' });
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        twapStaticInput: staticInput,
        tx: buildCreateTx({ staticInput }),
      }),
    ).toThrow('schedule mismatch');
  });

  test('rejects a receiver different from the user', () => {
    const staticInput = encodeStaticInput({
      receiver: '0x2222222222222222222222222222222222222222',
    });
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        twapStaticInput: staticInput,
        tx: buildCreateTx({ staticInput }),
      }),
    ).toThrow('token or receiver mismatch');
  });

  test('rejects salt or static input not returned in ctx', () => {
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        twapSalt: `0x${'00'.repeat(32)}`,
        tx: buildCreateTx(),
      }),
    ).toThrow('order identity mismatch');
  });

  test('remove tx must call ComposableCoW.remove', () => {
    const data = iface.encodeFunctionData('remove', [SALT]);
    expect(() =>
      assertTwapRemoveTx({ to: COMPOSABLE_COW_ADDRESS, value: '0', data }),
    ).not.toThrow();
    expect(() => assertTwapRemoveTx({ to: USER, value: '0', data })).toThrow(
      'unexpected contract',
    );
    expect(() =>
      assertTwapRemoveTx({
        to: COMPOSABLE_COW_ADDRESS,
        value: '0',
        data: buildCreateTx().data,
      }),
    ).toThrow('unexpected method');
  });
});
