import { Interface, defaultAbiCoder } from '@ethersproject/abi';
import { MaxUint256 } from '@ethersproject/constants';
import { keccak256 } from '@ethersproject/keccak256';

import { COW_VAULT_RELAYER_ADDRESS } from '@onekeyhq/shared/types/swap/twapTypes';

import {
  COMPOSABLE_COW_ADDRESS,
  COMPOSABLE_COW_POLLER_ADDRESS,
  COW_SHED_FACTORY_ADDRESS,
  COW_TWAP_HANDLER_ADDRESS,
  EVM_NATIVE_TOKEN_ADDRESS,
  VERIFIED_COW_TWAP_NETWORK_IDS,
  assertTwapCreateTxMatchesQuote,
  assertTwapMinPartLimitInRange,
  assertTwapRemoveTx,
  buildSwapTwapOrderId,
  computeComposableCowOrderHash,
  decodeTwapStaticInput,
  getTwapScheduleId,
  getTwapShed,
  resolveVerifiedTwapSpender,
  resolveVerifiedTwapWrappedToken,
} from './swapTwapContract';
import { matchesTwapPartUid } from './swapTwapProof';

const iface = new Interface([
  'function create((address handler, bytes32 salt, bytes staticInput) params, bool dispatch)',
  'function remove(bytes32 singleOrderHash)',
]);
const shedIface = new Interface([
  'function executeOwnHooks((address target, uint256 value, bytes callData, bool allowFailure, bool isDelegateCall)[] calls)',
  'function trustedExecuteHooks((address target, uint256 value, bytes callData, bool allowFailure, bool isDelegateCall)[] calls)',
]);
const registerIface = new Interface([
  'function registerFromShed((address handler, uint96 authEpoch, address funder, address owner, bytes32 salt, bytes staticInput) schedule) returns (bytes32)',
]);
const revokeIface = new Interface([
  'function revokeFromShed(address handler, address funder, address owner, bytes32 salt, uint96 authEpoch) returns (bytes32)',
]);
const approveIface = new Interface([
  'function approve(address spender, uint256 amount) returns (bool)',
]);

const SELL = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const BUY = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const USER = '0x1111111111111111111111111111111111111111';
// Independently computed with viem.getCreate2Address for the ComposableCoW deployment.
const SHED = '0x49c42Cd9f2D5C46844D499aB8eccAaa594312A0a';
const SALT = `0x${'ab'.repeat(32)}`;
const APP_DATA = `0x${'cd'.repeat(32)}`;
const placeholder = `0xf8374030${'00'.repeat(32)}`;
// CoW's canonical quote schema spells the field slippageBips.
// cspell:ignore Bips
const quotedDoc = `{"appCode":"OneKey","metadata":{"hooks":{"pre":[{"callData":"${placeholder}","dappId":"cow-swap://libs/hook-dapp-lib/twap/eoa-poll-funds","gasLimit":"350000","target":"${COMPOSABLE_COW_POLLER_ADDRESS}"}]},"orderClass":{"orderClass":"twap"},"quote":{"slippageBips":0}},"version":"1.6.0"}`;
const scheduleId = keccak256(
  defaultAbiCoder.encode(
    ['address', 'address', 'address', 'bytes32'],
    [USER, COW_TWAP_HANDLER_ADDRESS, SHED, SALT],
  ),
);
const finalDoc = quotedDoc.replace(
  placeholder,
  `0xf8374030${scheduleId.slice(2)}`,
);
const hashDocument = (doc: string) => keccak256(Buffer.from(doc, 'utf8'));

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
  funder: USER,
  expectedSpender: COW_VAULT_RELAYER_ADDRESS,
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

  test('binds direct creation to the quoted app data hash', () => {
    const staticInput = encodeStaticInput({ appData: SALT });
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        twapStaticInput: staticInput,
        tx: buildCreateTx({ staticInput }),
      }),
    ).toThrow('app data');
  });

  test('derives the CoW Shed and Poller schedule for the provider fixture', () => {
    const funder = '0x99f2c780ffCF94f6Fb5B8C38c6cFaE7E12b0d0B0';
    expect(getTwapShed(funder)).toBe(
      '0x13b4B6E7860C56d7c7557eBf0273932B5FAbcabD',
    );
    expect(getTwapScheduleId(funder, SALT)).toBe(
      '0x7c1461f837559ca4ffa90e7e105662cad41451495945090d210b9a8bade37c67',
    );
  });

  function buildShedCalls(staticInput: string, authEpoch = 0) {
    return [
      {
        target: COMPOSABLE_COW_POLLER_ADDRESS,
        value: 0,
        callData: registerIface.encodeFunctionData('registerFromShed', [
          {
            handler: COW_TWAP_HANDLER_ADDRESS,
            authEpoch,
            funder: USER,
            owner: SHED,
            salt: SALT,
            staticInput,
          },
        ]),
        allowFailure: false,
        isDelegateCall: false,
      },
      {
        target: SELL,
        value: 0,
        callData: approveIface.encodeFunctionData('approve', [
          COW_VAULT_RELAYER_ADDRESS,
          0,
        ]),
        allowFailure: false,
        isDelegateCall: false,
      },
      {
        target: SELL,
        value: 0,
        callData: approveIface.encodeFunctionData('approve', [
          COW_VAULT_RELAYER_ADDRESS,
          MaxUint256,
        ]),
        allowFailure: false,
        isDelegateCall: false,
      },
      {
        target: COMPOSABLE_COW_ADDRESS,
        value: 0,
        callData: iface.encodeFunctionData('create', [
          { handler: COW_TWAP_HANDLER_ADDRESS, salt: SALT, staticInput },
          true,
        ]),
        allowFailure: false,
        isDelegateCall: false,
      },
    ];
  }

  function quoteWithAppData(fullAppData: string) {
    return { ...cowTwap, fullAppData, appDataHash: hashDocument(fullAppData) };
  }
  const shedQuote = quoteWithAppData(quotedDoc);
  test('rejects approvals for a different funding route before registration', () => {
    const staticInput = encodeStaticInput({ appData: hashDocument(finalDoc) });
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        cowTwap: shedQuote,
        twapStaticInput: staticInput,
        tx: {
          to: SHED,
          value: '0',
          data: shedIface.encodeFunctionData('trustedExecuteHooks', [
            buildShedCalls(staticInput),
          ]),
        },
      }),
    ).toThrow('spender');
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
        tx: buildCreateTx(),
      }),
    ).toThrow('spender');
  });

  test('accepts a shed bundle whose inner create matches the quote', () => {
    const staticInput = encodeStaticInput({ appData: hashDocument(finalDoc) });
    const calls = buildShedCalls(staticInput);
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
        cowTwap: shedQuote,
        twapStaticInput: staticInput,
        tx: {
          to: COW_SHED_FACTORY_ADDRESS,
          value: '0',
          data: shedIface.encodeFunctionData('executeOwnHooks', [calls]),
        },
      }),
    ).not.toThrow();

    const verify = (to: string, funder = USER, bundle = calls) =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
        cowTwap: shedQuote,
        twapStaticInput: staticInput,
        funder,
        tx: {
          to,
          value: '0',
          data: shedIface.encodeFunctionData('trustedExecuteHooks', [bundle]),
        },
      });
    expect(() => verify(SHED)).not.toThrow();
    expect(() => verify(USER)).toThrow('unexpected contract');
    expect(() => verify(SHED, BUY)).toThrow('unexpected contract');
    expect(() => verify(SHED, USER, [calls[0], ...calls])).toThrow();
    expect(() => verify(SHED, USER, calls.slice(1))).toThrow(
      'order identity mismatch',
    );
    expect(() => verify(SHED, USER, buildShedCalls(staticInput, 1))).toThrow(
      'order identity mismatch',
    );
    const wrongSchedule = {
      ...calls[0],
      callData: registerIface.encodeFunctionData('registerFromShed', [
        {
          handler: COW_TWAP_HANDLER_ADDRESS,
          authEpoch: 0,
          funder: BUY,
          owner: USER,
          salt: SALT,
          staticInput,
        },
      ]),
    };
    expect(() =>
      verify(SHED, USER, [wrongSchedule, ...calls.slice(1)]),
    ).toThrow('order identity mismatch');
  });

  test.each<[string, typeof shedQuote, string]>([
    ['unchanged placeholder', shedQuote, quotedDoc],
    ['altered metadata', shedQuote, finalDoc.replace('OneKey', 'Other')],
    [
      'wrong schedule',
      shedQuote,
      finalDoc.replace(scheduleId.slice(2), SALT.slice(2)),
    ],
    [
      'invalid hook',
      quoteWithAppData(quotedDoc.replace('350000', '1')),
      finalDoc.replace('350000', '1'),
    ],
    ['missing hook', quoteWithAppData('{}'), '{}'],
    ['malformed quote', quoteWithAppData('{'), finalDoc],
    ['wrong quote hash', { ...shedQuote, appDataHash: APP_DATA }, finalDoc],
  ])('rejects Shed app data with %s', (_, quote, placedDoc) => {
    const staticInput = encodeStaticInput({ appData: hashDocument(placedDoc) });
    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
        cowTwap: quote,
        twapStaticInput: staticInput,
        tx: {
          to: SHED,
          value: '0',
          data: shedIface.encodeFunctionData('trustedExecuteHooks', [
            buildShedCalls(staticInput),
          ]),
        },
      }),
    ).toThrow('app data');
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

  test('only invalidates verified parts of this exact Shed schedule', () => {
    const plan = decodeTwapStaticInput(encodeStaticInput());
    const hash = computeComposableCowOrderHash({
      twapSalt: SALT,
      twapStaticInput: encodeStaticInput(),
    });
    const identity = { funder: USER, owner: SHED, salt: SALT, authEpoch: '0' };
    // Fixed CoW order vectors (independently packed with viem). The third
    // digest has the right terms but a validity window outside this schedule.
    const first =
      '0xa7359660b8aeee60e94a8e44c54f69ae02c7217eb3fa7bd6e56e0b6d38d3caad49c42cd9f2d5c46844d499ab8eccaaa594312a0a6b190c0f';
    const second =
      '0x3210f0405f52bebe69681f3192a2a2424b64bb630c54c5ec08b9bfb734f1fde549c42cd9f2d5c46844d499ab8eccaaa594312a0a6b191a1f';
    const outside =
      '0xcd5d223b1a5d7e02556b93ef1ac7ab340dc131043589581704f49fef9f71fcef49c42cd9f2d5c46844d499ab8eccaaa594312a0a6b19606f';
    const settlement = new Interface([
      'function invalidateOrder(bytes orderUid)',
    ]);
    const call = (target: string, callData: string) => ({
      target,
      value: 0,
      callData,
      allowFailure: false,
      isDelegateCall: false,
    });
    const revoke = call(
      COMPOSABLE_COW_POLLER_ADDRESS,
      revokeIface.encodeFunctionData('revokeFromShed', [
        COW_TWAP_HANDLER_ADDRESS,
        USER,
        SHED,
        SALT,
        0,
      ]),
    );
    const remove = call(
      COMPOSABLE_COW_ADDRESS,
      iface.encodeFunctionData('remove', [hash]),
    );
    const invalidate = (uid: string) =>
      call(
        '0x9008D19f58AAbD9eD0D60971565AA8510560ab41',
        settlement.encodeFunctionData('invalidateOrder', [uid]),
      );
    const verify = (calls: ReturnType<typeof call>[], networkId = 'evm--1') =>
      assertTwapRemoveTx(
        {
          to: SHED,
          value: '0',
          data: shedIface.encodeFunctionData('trustedExecuteHooks', [calls]),
        },
        hash,
        {
          ...identity,
          isPartUid: (uid) => matchesTwapPartUid(uid, plan, networkId, SHED),
        },
      );
    const valid = [revoke, remove, invalidate(first)];
    expect(() => verify(valid)).not.toThrow();
    expect(() => verify([...valid, invalidate(second)])).not.toThrow();
    expect(() => verify(valid, 'evm--8453')).toThrow();
    for (const bad of [
      [...valid, invalidate(first)],
      [revoke, remove, invalidate(outside)],
      [revoke, remove, invalidate(first.replace('0xa7', '0xb7'))],
      [revoke, remove, invalidate(first.slice(0, -2))],
      [revoke, remove, { ...invalidate(first), target: BUY }],
      [revoke, remove, { ...invalidate(first), allowFailure: true }],
      [revoke, remove, { ...invalidate(first), isDelegateCall: true }],
      [revoke, remove, { ...invalidate(first), value: 1 }],
      [revoke, invalidate(first), remove],
    ])
      expect(() => verify(bad)).toThrow();
  });

  test('remove tx must call ComposableCoW.remove with the expected tuple order hash', () => {
    const expectedHash = computeComposableCowOrderHash({
      twapSalt: SALT,
      twapStaticInput: baseParams.twapStaticInput,
    });
    const data = iface.encodeFunctionData('remove', [expectedHash]);
    expect(() =>
      assertTwapRemoveTx(
        { to: COMPOSABLE_COW_ADDRESS, value: '0', data },
        expectedHash,
      ),
    ).not.toThrow();
    expect(() =>
      assertTwapRemoveTx(
        {
          to: COMPOSABLE_COW_ADDRESS,
          value: '0',
          data: iface.encodeFunctionData('remove', [SALT]),
        },
        expectedHash,
      ),
    ).toThrow('order hash mismatch');
    const bundledRemove = shedIface.encodeFunctionData('trustedExecuteHooks', [
      [
        {
          target: COMPOSABLE_COW_ADDRESS,
          value: 0,
          callData: data,
          allowFailure: false,
          isDelegateCall: false,
        },
      ],
    ]);
    const direct = { to: COMPOSABLE_COW_ADDRESS, value: '0', data };
    const bundled = { to: SHED, value: '0', data: bundledRemove };
    expect(() =>
      assertTwapRemoveTx(direct, expectedHash, { funder: USER, owner: USER }),
    ).not.toThrow();
    expect(() =>
      assertTwapRemoveTx(bundled, expectedHash, { funder: USER, owner: SHED }),
    ).not.toThrow();
    expect(() =>
      assertTwapRemoveTx(direct, expectedHash, { funder: USER, owner: SHED }),
    ).toThrow('order owner mismatch');
    expect(() =>
      assertTwapRemoveTx(bundled, expectedHash, { funder: USER, owner: USER }),
    ).toThrow('order owner mismatch');
    expect(() =>
      assertTwapRemoveTx(
        { to: USER, value: '0', data: bundledRemove },
        expectedHash,
        { funder: USER },
      ),
    ).toThrow('unexpected contract');
    expect(() =>
      assertTwapRemoveTx(
        { to: SHED, value: '0', data: bundledRemove },
        expectedHash,
        { funder: BUY },
      ),
    ).toThrow('unexpected contract');
    const withRevoke = {
      to: SHED,
      value: '0',
      data: shedIface.encodeFunctionData('trustedExecuteHooks', [
        [
          {
            target: COMPOSABLE_COW_POLLER_ADDRESS,
            value: 0,
            callData: revokeIface.encodeFunctionData('revokeFromShed', [
              COW_TWAP_HANDLER_ADDRESS,
              USER,
              SHED,
              SALT,
              0,
            ]),
            allowFailure: false,
            isDelegateCall: false,
          },
          {
            target: COMPOSABLE_COW_ADDRESS,
            value: 0,
            callData: data,
            allowFailure: false,
            isDelegateCall: false,
          },
        ],
      ]),
    };
    expect(() =>
      assertTwapRemoveTx(withRevoke, expectedHash, {
        funder: USER,
        salt: SALT,
        owner: SHED,
        authEpoch: '1',
      }),
    ).toThrow('unexpected call');
    expect(() =>
      assertTwapRemoveTx(withRevoke, expectedHash, {
        funder: USER,
        salt: SALT,
        owner: SHED,
      }),
    ).toThrow('unexpected call');
    expect(() =>
      assertTwapRemoveTx(bundled, expectedHash, {
        funder: USER,
        salt: SALT,
        owner: SHED,
        authEpoch: '0',
      }),
    ).toThrow('missing revoke');
    expect(() =>
      assertTwapRemoveTx(withRevoke, expectedHash, {
        funder: USER,
        salt: SALT,
        owner: SHED,
        authEpoch: '0',
      }),
    ).not.toThrow();
    expect(() =>
      assertTwapRemoveTx(withRevoke, expectedHash, {
        funder: USER,
        owner: SHED,
        authEpoch: '0',
      }),
    ).toThrow('unexpected call');
    expect(() =>
      assertTwapRemoveTx(withRevoke, expectedHash, {
        funder: USER,
        salt: APP_DATA,
        owner: SHED,
        authEpoch: '0',
      }),
    ).toThrow('unexpected call');
    expect(() =>
      assertTwapRemoveTx({ to: USER, value: '0', data }, expectedHash),
    ).toThrow('unexpected contract');
    expect(() =>
      assertTwapRemoveTx(
        {
          to: COMPOSABLE_COW_ADDRESS,
          value: '0',
          data: buildCreateTx().data,
        },
        expectedHash,
      ),
    ).toThrow('unexpected method');
  });

  test('validates verified spender, native wrapper, sell total, and full order id', () => {
    expect(resolveVerifiedTwapSpender('evm--1')).toBe(
      '0xd8088f0d57dB91AC6404FB3a9723A890100a6bB3',
    );
    expect(
      resolveVerifiedTwapSpender(
        'evm--1',
        '0xd8088f0d57db91ac6404fb3a9723a890100a6bb3',
      ),
    ).toBe('0xd8088f0d57dB91AC6404FB3a9723A890100a6bB3');
    expect(
      resolveVerifiedTwapSpender(
        'evm--1',
        '0xC92E8bdf79f0507f65a392b0ab4667716BFE0110',
      ),
    ).toBe('0xC92E8bdf79f0507f65a392b0ab4667716BFE0110');
    expect(() => resolveVerifiedTwapSpender('evm--1', USER)).toThrow(
      'unexpected spender',
    );
    expect(() => resolveVerifiedTwapSpender('evm--999999')).toThrow(
      'Unsupported TWAP network',
    );

    const verifiedWeth = resolveVerifiedTwapWrappedToken('evm--1');
    expect(verifiedWeth.contractAddress.toLowerCase()).toBe(
      '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
    );
    expect(() =>
      resolveVerifiedTwapWrappedToken('evm--1', {
        networkId: 'evm--1',
        contractAddress: USER,
        symbol: 'WETH',
        decimals: 18,
      }),
    ).toThrow('unexpected wrapper contract');
    // The quote may name the wrapper, but not its precision.
    [...VERIFIED_COW_TWAP_NETWORK_IDS].forEach((networkId) => {
      const { contractAddress } = resolveVerifiedTwapWrappedToken(networkId);
      expect(
        resolveVerifiedTwapWrappedToken(networkId, {
          networkId,
          contractAddress,
          symbol: 'WETH',
          decimals: 20,
        }).decimals,
      ).toBe(18);
    });

    expect(() =>
      assertTwapCreateTxMatchesQuote({
        ...baseParams,
        tx: buildCreateTx(),
        networkId: 'evm--1',
        expectedTotalSellBaseUnits: '60000000000',
        expectedNumberOfParts: 6,
        expectedTimeBetweenParts: 3600,
      }),
    ).toThrow('sell total mismatch');

    expect(
      buildSwapTwapOrderId({
        networkId: 'evm--1',
        userAddress: '0xAbCd',
        singleOrderHash: '0x1234',
      }),
    ).toBe('evm--1:0xabcd:0x1234');
  });
});

describe('assertTwapMinPartLimitInRange', () => {
  // 1392.917562 USDC quoted for 6 parts is 232.152927 per part.
  const check =
    (
      minPartLimit: string,
      priceProtectionPercent: number,
      toAmount = '1392.917562',
    ) =>
    () =>
      assertTwapMinPartLimitInRange({
        cowTwap: { ...cowTwap, numberOfParts: 6, minPartLimit },
        toAmount,
        toDecimals: 6,
        priceProtectionPercent,
      });

  it.each([
    ['the minimum at 0.01%', '232129712', 0.01],
    ['the minimum at 0.1%', '231920775', 0.1],
    ['the minimum at 5%', '220545281', 5],
    ['the minimum at 50%', '116076464', 50],
    ['the minimum at 90%', '23215293', 90],
    ['the minimum at 99.99%', '23216', 99.99],
    ['a stricter minimum', '231920775', 5],
    ['the full quoted amount', '232152927', 5],
  ])('accepts %s', (_, minPartLimit, percent) => {
    expect(check(minPartLimit, percent)).not.toThrow();
  });

  it.each([
    ['no minimum', '0', 5],
    ['one atom below the reviewed protection', '220545280', 5],
    ['the minimum of a weaker protection', '116076464', 5],
    ['more than the quoted amount', '232152928', 5],
    ['not a number', 'NaN', 5],
    ['an unknown protection', '220545281', Number.NaN],
    ['one atom below the minimum at 99.99%', '23215', 99.99],
    ['a protection above 99.99%', '23216', 99.991],
    ['100% even with a positive minimum', '1', 100],
    ['one atom below the minimum at 0.01%', '232129711', 0.01],
    ['a protection below 0.01%', '232152927', 0.009],
    ['zero protection', '232152927', 0],
  ])('rejects %s', (_, minPartLimit, percent) => {
    expect(check(minPartLimit, percent)).toThrow('minimum out of range');
  });

  it.each(['', '0', 'NaN'])(
    'rejects any minimum when the quoted amount is %p',
    (toAmount) => {
      ['0', '1', '220545281'].forEach((minPartLimit) => {
        expect(check(minPartLimit, 5, toAmount)).toThrow(
          'minimum out of range',
        );
      });
    },
  );
});
