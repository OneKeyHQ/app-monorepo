import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { buildSignTextDetail } from './signTextDetailModel';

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
