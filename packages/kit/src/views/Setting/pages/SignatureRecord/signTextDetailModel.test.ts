import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { parseTree } from './signedJsonParser';
import { buildSignTextDetail } from './signTextDetailModel';

import type { ISignTextNode } from './signTextDetailModel';

jest.mock('./signedJsonParser', () => {
  const parser =
    jest.requireActual<typeof import('./signedJsonParser')>(
      './signedJsonParser',
    );
  return { ...parser, parseTree: jest.fn(parser.parseTree) };
});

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
    signingContext: { method: EMessageTypesEth.TYPED_DATA_V4 },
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
        signingContext: { method: EMessageTypesEth.PERSONAL_SIGN },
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
      message({
        contentType: 'json',
        message: source,
        signingContext: { method: EMessageTypesEth.PERSONAL_SIGN },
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
        signingContext: { method: EMessageTypesEth.PERSONAL_SIGN },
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
      types: { Permit: permitFields },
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

it.each(['ApproveAgent', 'ApproveBuilderFee'])(
  'recognizes the declared Hyperliquid %s type',
  (action) => {
    const primaryType = `HyperliquidTransaction:${action}`;
    const source = JSON.stringify({
      primaryType,
      types: { [primaryType]: [{ name: 'nonce', type: 'uint64' }] },
      message: { nonce: 5 },
    });
    expect(
      buildSignTextDetail(message({ contentType: 'json', message: source })),
    ).toHaveProperty('primaryType', primaryType);
  },
);

it.each([
  ['Permit', { Permit: permitFields }],
  [
    'PermitSingle',
    {
      PermitSingle: permit2Fields('PermitDetails'),
      PermitDetails: permitDetailsFields,
    },
  ],
  [
    'PermitBatch',
    {
      PermitBatch: permit2Fields('PermitDetails[]'),
      PermitDetails: permitDetailsFields,
    },
  ],
] as const)(
  'uses exact unsigned integer semantics for %s',
  (primaryType, types) => {
    const erc2612 = primaryType === 'Permit';
    const max = erc2612 ? UINT256_MAX : UINT160_MAX;
    const hex = 'f'.repeat(erc2612 ? 64 : 40);
    const cases = [
      [`0x${hex}`, 'unlimited'],
      [`0X000${hex.toUpperCase()}`, 'unlimited'],
      [`000${max}`, 'unlimited'],
      [`0x${hex.slice(1)}e`, 'number'],
      [`0x1${'0'.repeat(hex.length)}`, 'number'],
      [`+${max}`, 'text'],
      [`${max}\n`, 'text'],
      [`${max}e0`, 'text'],
      ['0x', 'text'],
    ];
    for (const [value, kind] of cases) {
      const allowance = { amount: value };
      const body = erc2612
        ? { value }
        : { details: primaryType === 'PermitBatch' ? [allowance] : allowance };
      const source = JSON.stringify({ primaryType, types, message: body });
      const detail = buildSignTextDetail(
        message({ contentType: 'json', message: source }),
      );
      if (detail.kind !== 'json') throw new OneKeyLocalError('expected json');
      let node = find(detail.overview, 'message');
      const path = erc2612 ? ['value'] : ['details', 'amount'];
      if (primaryType === 'PermitBatch') path.splice(1, 0, '0');
      for (const key of path) {
        node = node?.type === 'group' ? find(node.children, key) : undefined;
      }
      expect(node).toMatchObject({ value, kind });
      expect(detail.raw).toBe(source);
    }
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
        signingContext: { method: EMessageTypesEth.PERSONAL_SIGN },
      }),
    ),
  ).toMatchObject({ kind: 'json', raw: source });
});

it.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
  'uses the effective numeric literals for %s and retains the original request',
  (method) => {
    const types = {
      Claim: declaration([
        ['amount', 'uint256'],
        ['exact', 'uint256'],
      ]),
    };
    const prefix = `{"types":${JSON.stringify(types)},"primaryType":"Claim","message":`;
    const raw = ` ${prefix}{"amount":1.00000000000000001,"exact":"9007199254740993","other":12}}\n`;
    const signedPayload = `${prefix}{"amount":1,"exact":"9007199254740993"}}`;
    const item = message({
      contentType: 'json',
      message: raw,
      signingContext: { method, signedPayload },
    });
    expect(buildSignTextDetail(item)).toMatchObject({
      kind: 'json',
      raw,
      overview: [
        {
          key: 'message',
          children: [
            { key: 'amount', value: '1', kind: 'number' },
            { key: 'exact', value: '9007199254740993', kind: 'number' },
          ],
        },
      ],
    });
  },
);

describe.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
  'effective payload fallbacks for %s',
  (method) => {
    it.each([
      ['length limit', JSON.stringify({ data: 'x'.repeat(65_536) }), false],
      ['entry limit', JSON.stringify(Array<number>(512).fill(0)), false],
      ['depth limit', `${'['.repeat(17)}0${']'.repeat(17)}`, false],
      ['invalid JSON', '{oops', false],
      [
        'invalid declaration',
        '{"primaryType":"Claim","types":{},"message":{"value":1}}',
        true,
      ],
      ['parser rejection', '{"message":{"value":1}}', true],
      ['parser exception', '{"message":{"value":2}}', true],
    ])(
      'keeps the effective text and raw request after %s',
      (kind, signedPayload, buildsTree) => {
        const parse = jest.mocked(parseTree);
        parse.mockClear();
        if (kind === 'parser rejection') parse.mockReturnValueOnce(undefined);
        if (kind === 'parser exception') {
          parse.mockImplementationOnce(() => {
            throw new OneKeyLocalError('synthetic parser failure');
          });
        }
        const raw = 'original request';
        expect(
          buildSignTextDetail(
            message({
              contentType: 'json',
              message: raw,
              signingContext: { method, signedPayload },
            }),
          ),
        ).toEqual({ kind: 'text', text: signedPayload, raw });
        expect(parse).toHaveBeenCalledTimes(buildsTree ? 1 : 0);
      },
    );
  },
);

it.each([undefined, {}, { name: 'Other data' }])(
  'projects explicitly marked domain-only typed data with message %j',
  (body) => {
    const raw = JSON.stringify({
      primaryType: 'EIP712Domain',
      types: { EIP712Domain: declaration([['name', 'string']]) },
      domain: { name: 'Example' },
      message: body,
    });
    expect(
      buildSignTextDetail(
        message({
          contentType: 'json',
          message: raw,
          signingContext: {
            method: EMessageTypesEth.TYPED_DATA_V4,
            typedDataScope: 'domain_only',
          },
        }),
      ),
    ).toEqual({
      kind: 'json',
      primaryType: 'EIP712Domain',
      raw,
      overview: [
        {
          key: 'domain',
          type: 'group',
          children: [
            { key: 'name', type: 'value', value: 'Example', kind: 'text' },
          ],
        },
      ],
    });
  },
);

it.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
  'uses plain text for unscoped %s domain records',
  (method) => {
    const raw = 'original request';
    const signedPayload = JSON.stringify({
      primaryType: 'EIP712Domain',
      types: { EIP712Domain: declaration([['name', 'string']]) },
      domain: { name: 'Effective domain' },
      message: { name: 'Effective message' },
    });
    expect(
      buildSignTextDetail(
        message({
          contentType: 'json',
          message: raw,
          signingContext: { method, signedPayload },
        }),
      ),
    ).toEqual({ kind: 'text', text: signedPayload, raw });
  },
);

it('formats legacy JSON as text while retaining exact numeric literals', () => {
  const source = '{"amount":9007199254740993,"rate":1.00e-5}';
  expect(
    buildSignTextDetail(
      message({
        message: source,
        contentType: 'json',
        signingContext: undefined,
      }),
    ),
  ).toEqual({
    kind: 'text',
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
          message: invalid,
          contentType: 'json',
          signingContext: undefined,
        }),
      ),
    ).toEqual({ kind: 'text', text: invalid });
  }
});

it.each(['Permit', 'EIP712Domain'])(
  'falls back to original text for missing %s declarations',
  (primaryType) => {
    const raw = JSON.stringify({
      primaryType,
      types: {},
      domain: {
        verifyingContract: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
      message: { value: UINT256_MAX },
    });
    expect(
      buildSignTextDetail(message({ contentType: 'json', message: raw })),
    ).toEqual({ kind: 'text', text: raw });
  },
);

it('uses the declared scalar type for hex values in nested fields and arrays', () => {
  const hex = '0x1234567890abcdef1234567890abcdef12345678';
  const scalarTypes = [
    'address',
    'uint160',
    'uint256',
    'int256',
    'bytes20',
    'bytes',
    'string',
  ];
  const fields = scalarTypes.map((type): [string, string] => [type, type]);
  const raw = JSON.stringify({
    primaryType: 'Claim',
    types: {
      Claim: declaration([['items', 'Item[1][]']]),
      Item: declaration(fields),
    },
    message: {
      items: [[Object.fromEntries(fields.map(([key]) => [key, hex]))]],
    },
  });
  const detail = buildSignTextDetail(
    message({ contentType: 'json', message: raw }),
  );
  if (detail.kind !== 'json') throw new OneKeyLocalError('expected json');
  let item = find(detail.overview, 'message');
  for (const key of ['items', '0', '0']) {
    item = item?.type === 'group' ? find(item.children, key) : undefined;
  }
  expect(item).toMatchObject({
    type: 'group',
    children: scalarTypes.map((key) => ({
      key,
      value: hex,
      kind: key === 'address' ? 'address' : 'text',
    })),
  });
});
