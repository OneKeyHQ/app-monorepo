import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { buildSignTextDetail } from './signTextDetailModel';

import type { ISignTextNode } from './signTextDetailModel';

const UINT160_MAX = '1461501637330902918203684832716283019655932542975';

const UINT256_MAX =
  '115792089237316195423570985008687907853269984665640564039457584007913129639935';
const declaration = (fields: [string, string][]) =>
  fields.map(([name, type]) => ({ name, type }));
const permitFields = declaration([
  ['owner', 'address'],
  ['spender', 'address'],
  ['value', 'uint256'],
  ['nonce', 'uint256'],
  ['deadline', 'uint256'],
]);
const permitDetailsFields = declaration([
  ['token', 'address'],
  ['amount', 'uint160'],
  ['expiration', 'uint48'],
  ['nonce', 'uint48'],
]);
const permit2Fields = (type: string) =>
  declaration([
    ['details', type],
    ['spender', 'address'],
    ['sigDeadline', 'uint256'],
  ]);

const message = (overrides: Partial<ISignedMessage>): ISignedMessage =>
  ({
    networkId: 'evm--1',
    title: 'app.uniswap.org',
    address: '0x1234567890abcdef1234567890abcdef12345678',
    contentType: 'text',
    message: 'hello',
    createdAt: 1_700_000_000_000,
    network: { id: 'evm--1', impl: 'evm' },
    ...overrides,
  }) as ISignedMessage;

const find = (nodes: ISignTextNode[], key: string) =>
  nodes.find((node) => node.key === key);

describe('buildSignTextDetail', () => {
  it('keeps plain text and invalid JSON as text', () => {
    expect(buildSignTextDetail(message({}))).toEqual({
      kind: 'text',
      text: 'hello',
    });
    expect(
      buildSignTextDetail(message({ contentType: 'json', message: '{oops' })),
    ).toEqual({ kind: 'text', text: '{oops' });
  });

  it('shows typed data as domain then message, with typed values', () => {
    const detail = buildSignTextDetail(
      message({
        contentType: 'json',
        message: JSON.stringify({
          types: {
            EIP712Domain: [],
            PermitSingle: permit2Fields('PermitDetails'),
            PermitDetails: permitDetailsFields,
          },
          primaryType: 'PermitSingle',
          domain: { name: 'Permit2', chainId: 1 },
          message: {
            details: {
              token: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
              amount: UINT160_MAX,
              nonce: '0',
            },
            memo: '',
          },
        }),
      }),
    );
    if (detail.kind !== 'json') throw new OneKeyLocalError('expected json');
    expect(detail.primaryType).toBe('PermitSingle');
    expect(detail.overview.map((node) => node.key)).toEqual([
      'domain',
      'message',
    ]);
    const body = find(detail.overview, 'message');
    if (body?.type !== 'group') throw new OneKeyLocalError('expected group');
    const details = find(body.children, 'details');
    if (details?.type !== 'group') throw new OneKeyLocalError('expected group');
    expect(
      details.children.map((node) =>
        node.type === 'value' ? [node.key, node.kind] : [],
      ),
    ).toEqual([
      ['token', 'address'],
      ['amount', 'unlimited'],
      ['nonce', 'number'],
    ]);
    expect(find(body.children, 'memo')).toMatchObject({ kind: 'empty' });
  });

  it('keeps every field in ordinary JSON with message and metadata keys', () => {
    const detail = buildSignTextDetail(
      message({
        contentType: 'json',
        message: JSON.stringify({
          primaryType: 'X',
          types: 'internal',
          message: { value: UINT256_MAX },
          nonce: 2,
        }),
      }),
    );
    expect(detail).toMatchObject({
      kind: 'json',
      overview: [
        { key: 'primaryType', value: 'X' },
        { key: 'types', value: 'internal' },
        {
          key: 'message',
          children: [{ key: 'value', value: UINT256_MAX, kind: 'number' }],
        },
        { key: 'nonce', value: '2' },
      ],
    });
    expect(detail).not.toHaveProperty('primaryType');
  });

  it.each([
    [
      'ERC-2612 value',
      'Permit',
      { Permit: permitFields },
      `{"value":${UINT256_MAX},"tokenId":"${UINT256_MAX}","nested":{"value":"${UINT256_MAX}"}}`,
      {
        value: ['unlimited', UINT256_MAX],
        tokenId: ['number', UINT256_MAX],
        'nested.value': ['number', UINT256_MAX],
      },
    ],
    [
      'the wrong width',
      'Permit',
      { Permit: permitFields },
      JSON.stringify({ value: UINT160_MAX }),
      { value: ['number', UINT160_MAX] },
    ],
    [
      'missing declaration',
      'Permit',
      {},
      JSON.stringify({ value: UINT256_MAX }),
      { value: ['number', UINT256_MAX] },
    ],
    [
      'mismatched declaration',
      'Permit',
      {
        Permit: permitFields.map((field) =>
          field.name === 'value' ? { ...field, type: 'uint160' } : field,
        ),
      },
      JSON.stringify({ value: UINT256_MAX }),
      { value: ['number', UINT256_MAX] },
    ],
    [
      'a Permit2 batch',
      'PermitBatch',
      {
        PermitBatch: permit2Fields('PermitDetails[]'),
        PermitDetails: permitDetailsFields,
      },
      JSON.stringify({
        details: [{ amount: UINT160_MAX }, { amount: UINT256_MAX }],
        amount: UINT160_MAX,
      }),
      {
        'details.0.amount': ['unlimited', UINT160_MAX],
        'details.1.amount': ['number', UINT256_MAX],
        amount: ['number', UINT160_MAX],
      },
    ],
    [
      'a PermitSingle with an array',
      'PermitSingle',
      {
        PermitSingle: permit2Fields('PermitDetails'),
        PermitDetails: permitDetailsFields,
      },
      JSON.stringify({ details: [{ amount: UINT160_MAX }] }),
      { 'details.0.amount': ['number', UINT160_MAX] },
    ],
  ] as const)(
    'classifies only signed allowance fields for %s',
    (_name, primaryType, types, body, expected) => {
      const source = `{"types":${JSON.stringify(types)},"primaryType":"${primaryType}","message":${body},"extra":42}`;
      const detail = buildSignTextDetail(
        message({ contentType: 'json', message: source }),
      );
      if (detail.kind !== 'json') throw new OneKeyLocalError('expected json');
      expect(detail.raw).toBe(source);
      expect(find(detail.overview, 'extra')).toMatchObject({ value: '42' });
      for (const [path, [kind, value]] of Object.entries(expected)) {
        let node = find(detail.overview, 'message');
        for (const key of path.split('.')) {
          node = node?.type === 'group' ? find(node.children, key) : undefined;
        }
        expect(node).toMatchObject({ kind, value });
      }
    },
  );

  it('keeps the original JSON and reads exact numbers in nested arrays', () => {
    const source =
      '  {\r\n\t"amounts": [9007199254740993,-9007199254740993,0.1234567890123456789,1e400,-0,"1e400"]\r\n}\n';
    const detail = buildSignTextDetail(
      message({ contentType: 'json', message: source }),
    );
    if (detail.kind !== 'json') throw new OneKeyLocalError('expected json');
    expect(detail.raw).toBe(source);
    expect(detail.overview).toEqual([
      {
        type: 'group',
        key: 'amounts',
        children: [
          ['9007199254740993', 'number'],
          ['-9007199254740993', 'number'],
          ['0.1234567890123456789', 'number'],
          ['1e400', 'number'],
          ['-0', 'number'],
          ['1e400', 'text'],
        ].map(([value, kind], index) => ({
          type: 'value',
          key: String(index),
          value,
          kind,
        })),
      },
    ]);
  });

  it('keeps repeated keys in Raw Data and shows the last value in Overview', () => {
    const source = '{"id":0,"id":9007199254740993}';
    const detail = buildSignTextDetail(
      message({ contentType: 'json', message: source }),
    );
    if (detail.kind !== 'json') throw new OneKeyLocalError('expected json');
    expect(detail.raw).toBe(source);
    expect(detail.overview).toEqual([
      { type: 'value', key: 'id', kind: 'number', value: '9007199254740993' },
    ]);
  });
});
