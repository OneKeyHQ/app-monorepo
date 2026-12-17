import { validateSnapshot } from '@onekeyfe/react-native-native-list';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import { ETransactionType } from '@onekeyhq/shared/types/signatureRecord';
import type {
  IConnectedSite,
  ISignedMessage,
  ISignedTransaction,
} from '@onekeyhq/shared/types/signatureRecord';
import type { EEarnLabels } from '@onekeyhq/shared/types/staking';

import {
  buildConnectedSiteRows,
  buildSignedMessageRows,
  buildSignedTransactionRows,
  getSignedMessagePreview,
} from './signatureRecordRows';
import { format, parseTree } from './signedJsonParser';

import type {
  ActionRow,
  ActivityRow,
  IdentityRow,
  MessageRow,
  NativeListSnapshot,
  RowModel,
} from '@onekeyfe/react-native-native-list';

jest.mock('./signedJsonParser', () => {
  const parser =
    jest.requireActual<typeof import('./signedJsonParser')>(
      './signedJsonParser',
    );
  return {
    ...parser,
    parseTree: jest.fn(parser.parseTree),
    format: jest.fn(parser.format),
  };
});

afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

jest.mock('@onekeyfe/react-native-native-list', () => {
  const { execFileSync } =
    jest.requireActual<typeof import('node:child_process')>(
      'node:child_process',
    );
  const { createRequire } =
    jest.requireActual<typeof import('node:module')>('node:module');
  const path = jest.requireActual<typeof import('node:path')>('node:path');
  const nodeRequire = createRequire(path.join(process.cwd(), 'package.json'));
  const packageDir = path.dirname(
    nodeRequire.resolve('@onekeyfe/react-native-native-list/package.json'),
  );
  const validatorPath = path.join(packageDir, 'lib/module/transform.js');
  const script = `
    const { pathToFileURL } = await import('node:url');
    globalThis.__DEV__ = true;
    const validator = await import(pathToFileURL(process.argv[1]).href);
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    try {
      validator.validateSnapshot(JSON.parse(input));
      process.stdout.write(JSON.stringify({ ok: true }));
    } catch (error) {
      process.stdout.write(JSON.stringify({ ok: false, error: String(error) }));
    }
  `;
  // Jest cannot parse the package's ESM entry, so Node runs the installed
  // validator in a child process.
  return {
    validateSnapshot: (snapshot: NativeListSnapshot) => {
      const output = execFileSync(
        process.execPath,
        ['--input-type=module', '-e', script, validatorPath],
        { input: JSON.stringify(snapshot), encoding: 'utf8' },
      );
      const result = JSON.parse(output) as { ok: boolean; error?: string };
      if (!result.ok)
        throw new OneKeyLocalError(
          result.error ?? 'NativeList validation failed',
        );
      return snapshot;
    },
  };
});

jest.mock('@onekeyhq/kit/src/utils/nativeListText', () => ({
  formatHistoryNumber: (value: string, options: { symbol?: string }) => ({
    text: `${value} ${options.symbol ?? ''}`.trim(),
  }),
}));

const colors = {
  footerBackground: '#F9F9F9',
  inverseBackground: '#222222',
  inverseText: '#FFFFFF',
  badgeInfoText: '#0D74CE',
  badgeInfoBackground: '#E6F4FE',
  text: '#000000',
  textSubdued: '#666666',
  iconSubdued: '#888888',
  iconBackground: '#EEEEEE',
};
const translate = (id: ETranslations) => `t:${id}`;
const earnLabel = (label: EEarnLabels) => `earn:${label}`;

const network = {
  id: 'evm--1',
  impl: 'evm',
  logoURI: 'https://example.com/eth.png',
} as ISignedTransaction['network'];

function tx(overrides: Partial<ISignedTransaction>): ISignedTransaction {
  return {
    networkId: 'evm--1',
    title: 'OneKey Wallet',
    address: '0x1234567890abcdef1234567890abcdef12345678',
    hash: '0xhash',
    createdAt: 1_700_000_000_000,
    network,
    vaultSettings: {} as ISignedTransaction['vaultSettings'],
    data: {
      type: ETransactionType.SEND,
      amount: '1',
      token: { name: 'Ether', symbol: 'eth', address: '' },
    },
    ...overrides,
  };
}

function assertValid(rows: RowModel[]) {
  expect(() =>
    validateSnapshot({
      schemaVersion: 1,
      generation: 1,
      layout: { kind: 'sectioned' },
      rows,
      listStyle: { groupCornerRadius: 12, groupBorderWidth: 0.5 },
    }),
  ).not.toThrow();
}

function byKey<T extends RowModel>(rows: RowModel[], key: string) {
  return rows.find((row) => row.key === key) as T;
}

describe('buildSignedTransactionRows', () => {
  it('builds one grouped card per transaction under its date header', () => {
    const { rows, itemsByKey } = buildSignedTransactionRows(
      [{ title: '2026/11/12', data: [tx({})] }],
      { colors, translate, earnLabel },
    );
    assertValid(rows);
    expect(rows.map((row) => [row.type, row.groupPosition])).toEqual([
      ['sectionHeader', undefined],
      ['action', 'first'],
      ['activity', 'middle'],
      ['identity', 'last'],
      ['system', undefined],
    ]);
    expect(byKey<IdentityRow>(rows, '0xhash:footer').backgroundColor).toBe(
      colors.footerBackground,
    );
    expect(itemsByKey.get('0xhash')?.hash).toBe('0xhash');
    const header = byKey<ActionRow>(rows, '0xhash:header');
    expect(header.title).toContain('OneKey Wallet');
    expect(header.trailing?.[0]).toMatchObject({
      kind: 'icon',
      name: 'OpenOutline',
      actionKey: 'explorer',
    });
    const body = byKey<ActivityRow>(rows, '0xhash:body');
    expect(body.title).toBe(`t:${ETranslations.global_send}`);
    expect(body.leading).toMatchObject({
      fallbackText: 'E',
      fallbackTextSize: 22,
      fallbackTextBackgroundColor: colors.inverseBackground,
      fallbackTextColor: colors.inverseText,
    });
    expect(body.amounts?.map((amount) => amount.text)).toEqual(['-1 ETH']);
  });

  it('hides the explorer action and keys hashless records by time', () => {
    const { rows } = buildSignedTransactionRows(
      [
        {
          title: 'today',
          data: [
            tx({
              hash: '',
              vaultSettings: {
                hideBlockExplorer: true,
              } as ISignedTransaction['vaultSettings'],
            }),
          ],
        },
      ],
      { colors, translate, earnLabel },
    );
    const header = byKey<ActionRow>(rows, '1700000000000:header');
    expect(header.trailing).toBeUndefined();
  });

  it('keeps duplicate record keys unique', () => {
    const { rows, itemsByKey } = buildSignedTransactionRows(
      [{ title: 'today', data: [tx({}), tx({})] }],
      { colors, translate, earnLabel },
    );
    assertValid(rows);
    expect([...itemsByKey.keys()]).toEqual(['0xhash', '0xhash#1']);
  });

  it('maps swap, unlimited approve, earn and contract interaction', () => {
    const { rows } = buildSignedTransactionRows(
      [
        {
          title: 'today',
          data: [
            tx({
              hash: 'swap',
              data: {
                type: ETransactionType.SWAP,
                fromNetworkId: 'evm--1',
                toNetworkId: 'evm--1',
                fromAmount: '2',
                toAmount: '3',
                fromToken: { name: 'A', symbol: 'a', address: '' },
                toToken: { name: 'B', symbol: 'b', address: '' },
              },
            }),
            tx({
              hash: 'approve',
              data: {
                type: ETransactionType.APPROVE,
                amount: '0',
                isUnlimited: true,
                token: { name: 'A', symbol: 'a', address: '' },
              },
            }),
            tx({
              hash: 'earn',
              data: {
                type: ETransactionType.EARN,
                label: 'stake' as EEarnLabels,
                send: {
                  amount: '5',
                  token: { name: 'Lido', symbol: 'stETH', address: '' },
                },
              },
            }),
            tx({
              hash: 'contract',
              data: { type: ETransactionType.CONTRACT_INTERACTION },
            }),
          ],
        },
      ],
      { colors, translate, earnLabel },
    );
    assertValid(rows);
    const swap = byKey<ActivityRow>(rows, 'swap:body');
    expect(swap.leading).toMatchObject({
      fallbackText: 'A',
      fallbackTextSize: 13,
    });
    expect(swap.secondaryLeading).toMatchObject({
      fallbackText: 'B',
      fallbackTextSize: 13,
    });
    // Web: the from-amount is a second entry with the secondary tone.
    expect(swap.amounts).toEqual([
      expect.objectContaining({ text: '+3 B', tone: 'primary' }),
      expect.objectContaining({ text: '-2 A', tone: 'secondary' }),
    ]);
    const approve = byKey<ActivityRow>(rows, 'approve:body');
    expect(approve.leading).toMatchObject({
      fallbackText: 'A',
      fallbackTextSize: 22,
    });
    expect(approve.amounts?.[0].text).toBe(
      `t:${ETranslations.swap_page_provider_approve_amount_un_limit}`,
    );
    const earn = byKey<ActivityRow>(rows, 'earn:body');
    expect(earn.title).toBe('earn:stake');
    expect(earn.amounts?.map((amount) => amount.text)).toEqual(['-5 stETH']);
    expect(earn.leading).toMatchObject({
      fallbackText: 'S',
      fallbackTextSize: 22,
    });
    const contract = byKey<IdentityRow>(rows, 'contract:body');
    expect(contract.type).toBe('identity');
    expect(contract.leading.kind).toBe('icon');
    expect(contract.trailing).toBeUndefined();
  });

  it.each([false, true])(
    'keeps Earn symbols as recorded, with native=%s',
    (native) => {
      jest.replaceProperty(platformEnv, 'isNative', native);
      const { rows } = buildSignedTransactionRows(
        [
          {
            title: 'today',
            data: [
              tx({
                hash: 'earn-pair',
                data: {
                  type: ETransactionType.EARN,
                  label: 'stake' as EEarnLabels,
                  receive: {
                    amount: '3',
                    token: {
                      name: 'Wrapped Lido',
                      symbol: 'wstETH',
                      address: '',
                    },
                  },
                  send: {
                    amount: '2',
                    token: { name: 'Lido', symbol: 'stETH', address: '' },
                  },
                },
              }),
            ],
          },
        ],
        { colors, translate, earnLabel },
      );
      const earn = byKey<ActivityRow>(rows, 'earn-pair:body');
      expect(earn.amounts?.[0].text).toBe('+3 wstETH');
      if (native) {
        expect(earn.amounts?.[0].secondaryText).toBe('-2 stETH');
        expect(earn.leading).toMatchObject({
          fallbackIcon: { name: 'CryptoCoinOutline' },
        });
      } else {
        expect(earn.amounts?.[1].text).toBe('-2 stETH');
        expect(earn.leading).toMatchObject({
          fallbackText: 'W',
          fallbackTextSize: 22,
        });
      }
    },
  );

  it('opts in to fallback on a broken logo and retains coins for empty symbols', () => {
    const logoURI = 'https://example.com/missing.png';
    const { rows } = buildSignedTransactionRows(
      [
        {
          title: 'today',
          data: [
            tx({
              hash: 'approve-logo',
              data: {
                type: ETransactionType.APPROVE,
                amount: '2',
                token: { name: 'Lido', symbol: 'stETH', address: '', logoURI },
              },
            }),
            tx({
              hash: 'empty-symbol',
              data: {
                type: ETransactionType.SEND,
                amount: '1',
                token: { name: '', symbol: '', address: '' },
              },
            }),
          ],
        },
      ],
      { colors, translate, earnLabel },
    );
    const approve = byKey<ActivityRow>(rows, 'approve-logo:body');
    expect(approve.amounts?.[0].text).toBe('-2 STETH');
    expect(approve.leading).toMatchObject({
      image: { uri: logoURI, width: 40, height: 40, loadingStrategy: 'static' },
      fallbackText: 'S',
      fallbackTextSize: 22,
    });
    expect(byKey<ActivityRow>(rows, 'empty-symbol:body').leading).toMatchObject(
      {
        fallbackIcon: { name: 'CryptoCoinOutline' },
      },
    );
    assertValid(rows);
  });

  it('uses the custom network letter in transaction footers', () => {
    const { rows } = buildSignedTransactionRows(
      [
        {
          title: 'today',
          data: [
            tx({
              network: {
                ...network,
                isCustomNetwork: true,
                name: '  Local RPC',
              },
            }),
          ],
        },
      ],
      { colors, translate, earnLabel },
    );
    expect(byKey<IdentityRow>(rows, '0xhash:footer').leading).toMatchObject({
      kind: 'network',
      fallbackText: 'L',
    });
    assertValid(rows);
  });

  it('puts the swap from-amount on the secondary line on native', () => {
    const isNative = jest.replaceProperty(platformEnv, 'isNative', true);
    const { rows } = buildSignedTransactionRows(
      [
        {
          title: 'Today',
          data: [
            tx({
              hash: 'swap',
              data: {
                type: ETransactionType.SWAP,
                fromNetworkId: 'evm--1',
                toNetworkId: 'evm--1',
                fromAmount: '2',
                toAmount: '3',
                fromToken: { name: 'A', symbol: 'a', address: '' },
                toToken: { name: 'B', symbol: 'b', address: '' },
              },
            }),
          ],
        },
      ],
      { colors, translate, earnLabel },
    );
    assertValid(rows);
    isNative.restore();
    expect(byKey<ActivityRow>(rows, 'swap:body').amounts).toEqual([
      expect.objectContaining({ text: '+3 B', secondaryText: '-2 A' }),
    ]);
  });
});

describe('buildSignedMessageRows', () => {
  const message = (overrides: Partial<ISignedMessage>): ISignedMessage => ({
    networkId: 'evm--1',
    title: 'Uniswap',
    address: '0x1234567890abcdef1234567890abcdef12345678',
    contentType: 'text',
    message: 'hello',
    createdAt: 1_700_000_000_000,
    network,
    signingContext: { method: EMessageTypesEth.TYPED_DATA_V4 },
    ...overrides,
  });

  it.each([1, 5000])(
    'uses the effective message for the preview and badge (padding %i)',
    (length) => {
      const signedPayload = JSON.stringify({
        primaryType: 'Claim',
        amount: '9',
        padding: 'a'.repeat(length),
      });
      const preview = getSignedMessagePreview(
        message({
          contentType: 'json',
          message: '{"primaryType":"Original","amount":"3"}',
          signingContext: {
            method: EMessageTypesEth.TYPED_DATA_V4,
            signedPayload,
          },
        }),
      );
      expect(preview.primaryType).toBe('Claim');
      expect(preview.body).toContain('"9"');
      expect(preview.body).not.toContain('Original');
      expect(preview.body.length).toBeLessThanOrEqual(4096);
    },
  );

  it('shows pretty JSON with the EIP-712 primary type badge', () => {
    const item = message({
      contentType: 'json',
      message: JSON.stringify({ primaryType: 'Permit', a: 1 }, null, 2),
    });
    const { rows } = buildSignedMessageRows(
      [{ title: 'today', data: [item] }],
      {
        colors,
        translate,
      },
    );
    assertValid(rows);
    const key = `${item.createdAt}:${item.address}`;
    const body = byKey<MessageRow>(rows, `${key}:body`);
    expect(body.title).toBe('');
    expect(body.body).toBe('{\n  "primaryType": "Permit",\n  "a": 1\n}');
    expect(parseTree).toHaveBeenCalledTimes(1);
    expect(format).toHaveBeenCalledTimes(1);
    // The body opens the full-content dialog.
    expect(body.pressDisabled).toBeUndefined();
    expect(byKey<ActionRow>(rows, `${key}:header`).trailing?.[0]).toMatchObject(
      { actionKey: 'copy' },
    );
    const footer = byKey<IdentityRow>(rows, `${key}:footer`);
    expect(footer.trailing?.[0]).toMatchObject({
      kind: 'badge',
      text: 'Permit',
      textColor: colors.badgeInfoText,
    });
  });

  it('keeps invalid JSON as-is and truncates oversized text', () => {
    const invalid = message({ contentType: 'json', message: '{oops' });
    expect(getSignedMessagePreview(invalid)).toEqual({ body: '{oops' });
    const { rows } = buildSignedMessageRows(
      [{ title: 'today', data: [message({ message: 'x'.repeat(5000) })] }],
      { colors, translate },
    );
    assertValid(rows);
    const body = rows.find((row) => row.type === 'message') as MessageRow;
    expect(body.body).toHaveLength(4096);
  });

  it.each([
    [{ method: EMessageTypesEth.PERSONAL_SIGN }, 'evm'],
    [{ method: '' }, 'evm'],
    [undefined, 'sol'],
  ] as const)(
    'keeps ordinary JSON previews free of typed-data badges (%s)',
    (signingContext, impl) => {
      const previewNetwork = { impl } as ISignedMessage['network'];
      const short = '{"primaryType":"Permit","amount":42}';
      const long = `{"primaryType":"Permit","text":"${'x'.repeat(5000)}"}`;
      expect(
        getSignedMessagePreview(
          message({
            contentType: 'json',
            message: short,
            signingContext,
            network: previewNetwork,
          }),
        ),
      ).toEqual({ body: '{\n  "primaryType": "Permit",\n  "amount": 42\n}' });
      expect(
        getSignedMessagePreview(
          message({
            contentType: 'json',
            message: long,
            signingContext,
            network: previewNetwork,
          }),
        ),
      ).toEqual({ body: long.slice(0, 4096) });
    },
  );

  it.each(['', `,"text":"${'x'.repeat(5000)}"`])(
    'restores the legacy EVM primary type badge without changing the original message %#',
    (suffix) => {
      const source = `{"primaryType":"Old","nested":{"primaryType":"Wrong"},"primaryType":"Permit"${suffix}}`;
      const legacy = message({
        contentType: 'json',
        message: source,
        signingContext: undefined,
      });
      expect(getSignedMessagePreview(legacy)).toMatchObject({
        primaryType: 'Permit',
      });
      expect(legacy.message).toBe(source);
    },
  );

  it('skips parsing and formatting oversized JSON throughout a filtered batch', () => {
    const source = `{"primaryType":"Permit","text":"${'x'.repeat(5000)}"}`;
    const parsed = message({ contentType: 'json', message: source });
    const data = Array.from({ length: 50 }, (_, index) => ({
      ...parsed,
      createdAt: index,
    }));
    const { rows, itemsByKey } = buildSignedMessageRows(
      [{ title: 'today', data }],
      { colors, translate },
    );
    const bodies = rows.filter((row) => row.type === 'message');
    expect(bodies).toHaveLength(data.length);
    expect(bodies.every((row) => row.body === source.slice(0, 4096))).toBe(
      true,
    );
    expect(
      rows.filter(
        (row) =>
          row.type === 'identity' &&
          row.trailing?.some(
            (element) => element.kind === 'badge' && element.text === 'Permit',
          ),
      ),
    ).toHaveLength(data.length);
    expect([...itemsByKey.values()]).toEqual(data);
    expect(itemsByKey.values().next().value?.message).toBe(source);
    expect(parseTree).not.toHaveBeenCalled();
    expect(format).not.toHaveBeenCalled();
  });

  it.each([
    ['"primaryType":"Permit","nested":{"primaryType":"Wrong"}', 'Permit'],
    ['"nested":{"primaryType":"Wrong"},"primaryType":"Permit"', 'Permit'],
    [String.raw`"primaryType":"Permit"`, 'Permit'],
    ['"primaryType":"Old","primaryType":"Permit"', 'Permit'],
    ['"primaryType":"Old","primaryType":{}', undefined],
    ['"nested":{"primaryType":"Wrong"}', undefined],
    ['"primaryType":"Old",', undefined],
    [
      `"primaryType":"Old","deep":${'['.repeat(33)}0${']'.repeat(33)}`,
      undefined,
    ],
    [`"primaryType":"Old","wide":[${'0,'.repeat(4096)}0]`, undefined],
  ])(
    'extracts a reliable primary type from oversized legacy EVM JSON %#',
    (tail, expected) => {
      const source = `{"text":"${'x'.repeat(5000)}",${tail}}`;
      expect(
        getSignedMessagePreview(
          message({
            contentType: 'json',
            message: source,
            signingContext: undefined,
          }),
        ).primaryType,
      ).toBe(expected);
      expect(parseTree).not.toHaveBeenCalled();
      expect(format).not.toHaveBeenCalled();
    },
  );

  it('omits long-message badges for other networks or messages beyond the scan limit', () => {
    const source = (length: number) =>
      `{"primaryType":"Permit","data":"${'x'.repeat(length)}"}`;
    expect(
      getSignedMessagePreview(
        message({ contentType: 'json', message: source(65_536) }),
      ).primaryType,
    ).toBeUndefined();
    expect(
      getSignedMessagePreview(
        message({
          contentType: 'json',
          message: source(5000),
          network: { ...network, impl: 'sol' },
        }),
      ).primaryType,
    ).toBeUndefined();
  });

  it('uses the bounded message previews as accessible labels, with a title fallback', () => {
    const data = [
      message({ message: 'first message' }),
      message({ message: 'second message' }),
      message({ contentType: 'json', message: '{"id":12}' }),
      message({ message: 'x'.repeat(5000) }),
      message({ message: '   ' }),
    ].map((item, index) => ({ ...item, createdAt: index }));
    const { rows } = buildSignedMessageRows([{ title: 'today', data }], {
      colors,
      translate,
    });
    expect(
      rows
        .filter((row) => row.type === 'message')
        .map((row) => row.accessibilityLabel),
    ).toEqual([
      ...data.slice(0, -1).map((item) => getSignedMessagePreview(item).body),
      data[4].title,
    ]);
    assertValid(rows);
  });

  it('keeps UTF-16 pairs intact at the preview limit', () => {
    const exact = `"${'x'.repeat(4092)}😀"`;
    expect(
      getSignedMessagePreview(message({ contentType: 'json', message: exact }))
        .body,
    ).toBe(exact);
    expect(parseTree).toHaveBeenCalledTimes(1);
    const split = `"${'x'.repeat(4094)}😀"`;
    expect(
      getSignedMessagePreview(message({ contentType: 'json', message: split }))
        .body,
    ).toBe(split.slice(0, 4095));
    expect(parseTree).toHaveBeenCalledTimes(1);
  });

  it('skips formatting deep JSON and retains compact JSON when edits exceed the output limit', () => {
    const deep = `{"primaryType":"Batch","data":${'['.repeat(60)}0${']'.repeat(60)}}`;
    expect(
      getSignedMessagePreview(message({ contentType: 'json', message: deep })),
    ).toEqual({ body: deep, primaryType: 'Batch' });
    expect(format).not.toHaveBeenCalled();
    const wide = `[${'0,'.repeat(1900)}0]`;
    expect(
      getSignedMessagePreview(message({ contentType: 'json', message: wide }))
        .body,
    ).toBe(wide);
    expect(format).toHaveBeenCalledTimes(1);
  });

  it('keeps the custom network avatar and the signed message action', () => {
    const item = message({
      network: { ...network, isCustomNetwork: true, name: ' Custom' },
    });
    const { rows } = buildSignedMessageRows(
      [{ title: 'today', data: [item] }],
      { colors, translate },
    );
    const key = `${item.createdAt}:${item.address}`;
    expect(byKey<IdentityRow>(rows, `${key}:footer`).leading).toMatchObject({
      fallbackText: 'C',
    });
    expect(
      byKey<MessageRow>(rows, `${key}:body`).pressDisabled,
    ).toBeUndefined();
    assertValid(rows);
  });

  it('renders exact numeric literals in the list preview', () => {
    const item = message({
      contentType: 'json',
      message:
        '{"id":9007199254740993,"ratio":0.1234567890123456789,"limit":1e400}',
    });
    const { rows } = buildSignedMessageRows(
      [{ title: 'today', data: [item] }],
      { colors, translate },
    );
    assertValid(rows);
    const body = byKey<MessageRow>(
      rows,
      `${item.createdAt}:${item.address}:body`,
    );
    expect(body.body).toBe(
      '{\n  "id": 9007199254740993,\n  "ratio": 0.1234567890123456789,\n  "limit": 1e400\n}',
    );
  });
});

describe('buildConnectedSiteRows', () => {
  it('adds one footer row per connected network', () => {
    const site: IConnectedSite = {
      url: 'https://app.uniswap.org/swap',
      logo: 'https://example.com/site.png',
      createdAt: 1_700_000_000_000,
      networkIds: ['evm--1', 'evm--a', 'evm--missing', 'evm--b', 'evm--blank'],
      addresses: ['0x1111', '0xaaaa', '0xcccc', '0xaaaa', '0xdddd'],
      networks: [
        { ...network, id: 'evm--b', isCustomNetwork: true, name: 'Beta' },
        { ...network, id: 'evm--blank', isCustomNetwork: true, name: '  ' },
        network,
        { ...network, id: 'evm--a', isCustomNetwork: true, name: '  Alpha' },
      ],
    };
    const { rows } = buildConnectedSiteRows(
      [{ title: 'today', data: [site] }],
      { colors },
    );
    assertValid(rows);
    const cardRows = rows.filter((row) => row.groupId);
    expect(cardRows.map((row) => row.groupPosition)).toEqual([
      'first',
      'middle',
      'middle',
      'middle',
      'middle',
      'middle',
      'last',
    ]);
    const body = cardRows[1] as IdentityRow;
    expect(body.title).toBe('app.uniswap.org');
    expect(body.leading).toMatchObject({
      kind: 'token',
      image: { uri: site.logo },
      fallbackIcon: { name: 'GlobusOutline' },
    });
    const footers = cardRows.slice(2) as IdentityRow[];
    expect(footers.map((row) => row.title)).toEqual(site.addresses);
    expect(footers.map((row) => row.leading)).toMatchObject([
      { image: { uri: network.logoURI } },
      { fallbackText: 'A' },
      { fallbackIcon: { name: 'GlobusOutline' } },
      { fallbackText: 'B' },
      { fallbackIcon: { name: 'GlobusOutline' } },
    ]);
  });
});
