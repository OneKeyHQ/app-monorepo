import { validateSnapshot } from '@onekeyfe/react-native-native-list';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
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
  getSignedMessagePrimaryType,
} from './signatureRecordRows';
import { getSignedMessageDisplayText } from './signTextDetailModel';

import type {
  ActionRow,
  ActivityRow,
  IdentityRow,
  MessageRow,
  NativeListSnapshot,
  RowModel,
} from '@onekeyfe/react-native-native-list';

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
  const validatorPath = path.join(packageDir, 'lib/module/validation.js');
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
                  token: { name: 'A', symbol: 'A', address: '' },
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
    expect(swap.secondaryLeading).toBeDefined();
    // Web: the from-amount is a second entry with the secondary tone.
    expect(swap.amounts).toEqual([
      expect.objectContaining({ text: '+3 B', tone: 'primary' }),
      expect.objectContaining({ text: '-2 A', tone: 'secondary' }),
    ]);
    expect(byKey<ActivityRow>(rows, 'approve:body').amounts?.[0].text).toBe(
      `t:${ETranslations.swap_page_provider_approve_amount_un_limit}`,
    );
    const earn = byKey<ActivityRow>(rows, 'earn:body');
    expect(earn.title).toBe('earn:stake');
    expect(earn.amounts?.map((amount) => amount.text)).toEqual(['-5 A']);
    const contract = byKey<IdentityRow>(rows, 'contract:body');
    expect(contract.type).toBe('identity');
    expect(contract.leading.kind).toBe('icon');
    expect(contract.trailing).toBeUndefined();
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
    ...overrides,
  });

  it('shows pretty JSON with the EIP-712 primary type badge', () => {
    const item = message({
      contentType: 'json',
      message: JSON.stringify({ primaryType: 'Permit', a: 1 }, null, 2),
    });
    expect(getSignedMessageDisplayText(item)).toBe(
      '{\n  "primaryType": "Permit",\n  "a": 1\n}',
    );
    expect(getSignedMessagePrimaryType(item)).toBe('Permit');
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
    expect(getSignedMessageDisplayText(invalid)).toBe('{oops');
    expect(getSignedMessagePrimaryType(invalid)).toBeUndefined();
    const { rows } = buildSignedMessageRows(
      [{ title: 'today', data: [message({ message: 'x'.repeat(5000) })] }],
      { colors, translate },
    );
    assertValid(rows);
    const body = rows.find((row) => row.type === 'message') as MessageRow;
    expect(body.body).toHaveLength(4096);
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
      logo: '',
      createdAt: 1_700_000_000_000,
      networkIds: ['evm--1', 'evm--56'],
      addresses: ['0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '0xbbbb'],
      networks: [network],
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
      'last',
    ]);
    const body = cardRows[1] as IdentityRow;
    expect(body.title).toBe('app.uniswap.org');
    expect(body.leading).toMatchObject({
      kind: 'token',
      fallbackIcon: { name: 'GlobusOutline' },
    });
  });
});
