import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { buildSignTextDetail, toRawLines } from './signTextDetailModel';

import type { ISignTextNode } from './signTextDetailModel';

const UINT160_MAX = '1461501637330902918203684832716283019655932542975';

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
          types: { EIP712Domain: [] },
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

  it('lists plain JSON objects without the type metadata', () => {
    const detail = buildSignTextDetail(
      message({
        contentType: 'json',
        message: JSON.stringify({ primaryType: 'X', a: 'b', list: [1, 2] }),
      }),
    );
    if (detail.kind !== 'json') throw new OneKeyLocalError('expected json');
    expect(detail.overview.map((node) => node.key)).toEqual(['a', 'list']);
  });
});

describe('toRawLines', () => {
  it('records the indent depth of each pretty-printed line', () => {
    expect(toRawLines('{\n  "a": {\n    "b": 1\n  }\n}')).toEqual([
      { indent: 0, text: '{' },
      { indent: 1, text: '"a": {' },
      { indent: 2, text: '"b": 1' },
      { indent: 1, text: '}' },
      { indent: 0, text: '}' },
    ]);
  });
});
