import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { parseTree } from './signedJsonParser';
import { buildSignTextDetail } from './signTextDetailModel';

jest.mock('./signedJsonParser', () => {
  const parser =
    jest.requireActual<typeof import('./signedJsonParser')>(
      './signedJsonParser',
    );
  return { ...parser, parseTree: jest.fn(parser.parseTree) };
});

const UINT256_MAX =
  '115792089237316195423570985008687907853269984665640564039457584007913129639935';
const message = (overrides: Partial<ISignedMessage>): ISignedMessage =>
  ({
    networkId: 'sol--101',
    title: 'app.uniswap.org',
    address: '0x1234567890abcdef1234567890abcdef12345678',
    contentType: 'text',
    message: 'hello',
    createdAt: 1_700_000_000_000,
    network: { id: 'sol--101', impl: 'sol' },
    ...overrides,
  }) as ISignedMessage;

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

  it('keeps the original JSON and reads exact numbers in nested arrays', () => {
    const source =
      '  {\r\n\t"amounts": [9007199254740993,-9007199254740993,0.1234567890123456789,1e400,-0,"1e400"]\r\n}\n';
    const detail = buildSignTextDetail(
      message({
        contentType: 'json',
        message: source,
      }),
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
      message({
        contentType: 'json',
        message: source,
      }),
    );
    if (detail.kind !== 'json') throw new OneKeyLocalError('expected json');
    expect(detail.raw).toBe(source);
    expect(detail.overview).toEqual([
      { type: 'value', key: 'id', kind: 'number', value: '9007199254740993' },
    ]);
  });
});

it.each(['sol', undefined])(
  'treats Permit-shaped JSON on network %s as ordinary JSON',
  (impl) => {
    const source = JSON.stringify({
      primaryType: 'Permit',
      types: { Permit: [{ name: 'value', type: 'uint256' }] },
      message: { value: UINT256_MAX },
    });
    const detail = buildSignTextDetail(
      message({
        contentType: 'json',
        message: source,
        network: impl
          ? ({ id: 'sol--101', impl } as ISignedMessage['network'])
          : undefined,
      }),
    );
    expect(detail).not.toHaveProperty('primaryType');
    expect(detail).toMatchObject({
      raw: source,
      overview: expect.arrayContaining([
        { type: 'value', key: 'primaryType', kind: 'text', value: 'Permit' },
        {
          type: 'group',
          key: 'message',
          children: [
            { key: 'value', type: 'value', kind: 'number', value: UINT256_MAX },
          ],
        },
      ]),
    });
  },
);

it.each([
  ['wide', JSON.stringify(Array<number>(512).fill(0))],
  ['deep', `${'['.repeat(17)}0${']'.repeat(17)}`],
  ['long', JSON.stringify({ text: 'a'.repeat(65_536) })],
])(
  'keeps the complete %s message when the detail budget is exceeded',
  (_name, source) => {
    jest.mocked(parseTree).mockClear();
    expect(
      buildSignTextDetail(message({ contentType: 'json', message: source })),
    ).toEqual({ kind: 'text', text: source });
    expect(parseTree).not.toHaveBeenCalled();
  },
);

it.each([
  JSON.stringify(Array<number>(511).fill(0)),
  `${'['.repeat(16)}0${']'.repeat(16)}`,
  `{"text":"${'a'.repeat(65_525)}"}`,
])('keeps structured display at the detail budget boundary %#', (source) => {
  expect(
    buildSignTextDetail(
      message({
        contentType: 'json',
        message: source,
      }),
    ),
  ).toMatchObject({ kind: 'json', raw: source });
});

it('formats stored EVM JSON as text while retaining exact numeric literals', () => {
  const source = '{"amount":9007199254740993,"rate":1.00e-5}';
  expect(
    buildSignTextDetail(
      message({
        message: source,
        networkId: 'evm--12345',
        contentType: 'json',
      }),
    ),
  ).toEqual({
    kind: 'text',
    raw: source,
    text: '{\n  "amount": 9007199254740993,\n  "rate": 1.00e-5\n}',
  });
  for (const invalid of [
    '{invalid',
    `[${'0,'.repeat(520)}0]`,
    `["${'a'.repeat(65_536)}"]`,
  ]) {
    expect(
      buildSignTextDetail(
        message({
          networkId: 'evm--12345',
          message: invalid,
          contentType: 'json',
        }),
      ),
    ).toEqual({ kind: 'text', text: invalid });
  }
});
