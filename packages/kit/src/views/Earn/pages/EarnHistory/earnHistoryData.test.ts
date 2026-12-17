import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type {
  IBorrowHistory,
  IStakeHistoriesResponse,
  IStakeHistory,
} from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import {
  buildLendingHistoryData,
  buildVaultHistoryData,
  getVaultHistoryFilterItems,
  groupEarnHistoryByDay,
  resolveVaultHistoryLogo,
} from './earnHistoryData';

import type {
  IEarnHistoryRow,
  IVaultLocalHistoryItem,
} from './earnHistoryData';
import type { IntlShape } from 'react-intl';

// Days by UTC date, so the grouping reads the same on every machine
jest.mock('@onekeyhq/shared/src/utils/dateUtils', () => ({
  formatDate: (date: Date) => date.toISOString().slice(0, 10),
}));

const intl = {
  formatMessage: ({ id }: { id: string }) => `t:${id}`,
} as unknown as IntlShape;

const at = (iso: string) => new Date(iso).getTime();

function row(key: string, iso: string): IEarnHistoryRow {
  return {
    key,
    networkId: 'evm--1',
    txHash: key,
    title: key,
    timestamp: at(iso),
    direction: 'send',
  };
}

describe('groupEarnHistoryByDay', () => {
  it('groups the rows by day, newest day and newest row first', () => {
    const sections = groupEarnHistoryByDay([
      row('a', '2026-08-31T23:02:00Z'),
      row('b', '2026-11-17T13:15:00Z'),
      row('c', '2026-09-10T17:00:00Z'),
      row('d', '2026-11-17T13:16:00Z'),
      row('e', '2026-09-10T17:03:00Z'),
    ]);
    expect(
      sections.map((section) => [
        section.title,
        section.data.map((item) => item.key),
      ]),
    ).toEqual([
      ['2026-11-17', ['d', 'b']],
      ['2026-09-10', ['e', 'c']],
      ['2026-08-31', ['a']],
    ]);
  });
});

describe('buildLendingHistoryData', () => {
  const historyResp = {
    filter: { repay: '偿还', borrow: '借币', supply: '存入', withdraw: '赎回' },
    list: [
      {
        networkId: 'evm--1',
        txHash: '0xA',
        title: '存入',
        amount: '0.4416',
        tokenAddress: '0xusds',
        timestamp: at('2026-11-17T13:15:00Z'),
        type: 'supply',
        direction: 'send',
      },
      {
        networkId: 'evm--1',
        txHash: '0xB',
        title: '赎回',
        amount: '0.4506',
        tokenAddress: '0xusde',
        timestamp: at('2026-11-17T13:16:00Z'),
        type: 'withdraw',
        direction: 'receive',
      },
      {
        networkId: 'evm--1',
        txHash: '0xC',
        title: 'Platform bonus',
        amount: '1',
        tokenAddress: '0xunlisted',
        timestamp: at('2026-08-31T23:02:00Z'),
        type: 'platformBonus',
        direction: 'receive',
      },
    ],
    networks: [{ networkId: 'evm--1', logoURI: 'net-eth.png' }],
    tokens: [
      {
        price: '1',
        price24h: '1',
        info: {
          address: '0xusds',
          networkId: 'evm--1',
          symbol: 'USDS',
          logoURI: 'usds.png',
        },
      },
      {
        price: '1',
        price24h: '1',
        info: {
          address: '0xusde',
          networkId: 'evm--1',
          symbol: 'USDe',
          logoURI: 'usde.png',
        },
      },
    ],
  } as unknown as IBorrowHistory;

  const localTx = (
    txid: string,
    status: EDecodedTxStatus,
    iso: string,
    tags = ['borrow:aave:setCollateral'],
  ) =>
    ({
      decodedTx: {
        txid,
        networkId: 'evm--1',
        status,
        createdAt: at(iso),
        updatedAt: at(iso),
      },
      stakingInfo: {
        tags,
        protocolLogoURI: 'aave.png',
        send: {
          amount: '0.5',
          token: { address: '0xUSDS', networkId: 'evm--1' },
        },
      },
    }) as unknown as IAccountHistoryTx;

  const build = (localTxs: IAccountHistoryTx[], filterType = 'all') =>
    buildLendingHistoryData({
      historyResp,
      localTxs,
      provider: 'aave',
      networkId: 'evm--1',
      marketAddress: '0xmarket',
      filterType,
      intl,
    });

  it('titles each row by its action (LOANS-22) and keeps the server title for others', () => {
    const { sections } = build([]);
    const rows = sections.flatMap((section) => section.data);
    expect(rows.map((item) => [item.txHash, item.title])).toEqual([
      ['0xB', `t:${ETranslations.global_withdraw}`],
      ['0xA', `t:${ETranslations.defi_supply}`],
      ['0xC', 'Platform bonus'],
    ]);
  });

  it('shows the token, its network badge and the amount only with a symbol', () => {
    const rows = build([]).sections.flatMap((section) => section.data);
    expect(rows[0]).toMatchObject({
      amount: '0.4506',
      direction: 'receive',
      tokenSymbol: 'USDe',
      logoURI: 'usde.png',
      networkLogoURI: 'net-eth.png',
    });
    // No token for the record: no amount to name
    expect(rows[2].amount).toBeUndefined();
  });

  it("adds the wallet's own collateral switches: pending first, settled by day, failed and listed ones left out", () => {
    const { sections } = build([
      localTx('0xpending', EDecodedTxStatus.Pending, '2026-11-18T10:00:00Z'),
      localTx('0xsettled', EDecodedTxStatus.Confirmed, '2026-09-10T17:01:00Z'),
      localTx('0xfailed', EDecodedTxStatus.Failed, '2026-09-10T17:02:00Z'),
      // The server already lists it (another case)
      localTx('0xa', EDecodedTxStatus.Confirmed, '2026-11-17T13:15:00Z'),
      // Not a collateral switch: the server's record covers it
      localTx('0xsupply', EDecodedTxStatus.Pending, '2026-11-18T11:00:00Z', [
        'borrow:aave:supply',
      ]),
    ]);
    expect(
      sections.map((section) => [
        section.title,
        section.isPending ?? false,
        section.data.map((item) => item.txHash),
      ]),
    ).toEqual([
      [`t:${ETranslations.global_pending}`, true, ['0xpending']],
      ['2026-11-17', false, ['0xB', '0xA']],
      ['2026-09-10', false, ['0xsettled']],
      ['2026-08-31', false, ['0xC']],
    ]);
    const pending = sections[0].data[0];
    expect(pending.title).toBe(`t:${ETranslations.defi_collateral}`);
    // The token found by address whatever its case; the local record kept
    // for the details page
    expect(pending).toMatchObject({
      amount: '0.5',
      tokenSymbol: 'USDS',
      logoURI: 'usds.png',
      direction: 'send',
    });
    expect(pending.historyTx?.decodedTx.txid).toBe('0xpending');
  });

  it("leaves out the wallet's own switches under another filter", () => {
    const { sections } = build(
      [localTx('0xpending', EDecodedTxStatus.Pending, '2026-11-18T10:00:00Z')],
      'supply',
    );
    expect(sections.some((section) => section.isPending)).toBe(false);
  });

  it('lists the filter as LOANS-22 orders and words it, All added', () => {
    expect(build([]).filterItems).toEqual([
      { value: 'all', label: `t:${ETranslations.global_all}` },
      { value: 'supply', label: `t:${ETranslations.defi_supply}` },
      { value: 'withdraw', label: `t:${ETranslations.global_withdraw}` },
      { value: 'borrow', label: `t:${ETranslations.global_borrow}` },
      { value: 'repay', label: `t:${ETranslations.defi_repay}` },
    ]);
  });
});

describe('buildVaultHistoryData', () => {
  const usdc = {
    address: '0xusdc',
    networkId: 'evm--1',
    symbol: 'USDC',
    logoURI: 'usdc.png',
  };
  const historyResp = {
    filter: { stake: 'Deposit', all: 'All', withdraw: 'Request withdrawal' },
    list: [
      {
        txHash: '0x1',
        title: 'Deposit',
        type: 'stake',
        amount: '0.1373',
        // Seconds, as the server sends them
        timestamp: at('2026-11-17T13:15:00Z') / 1000,
        tokenAddress: '0xusdc',
        networkId: 'evm--1',
        direction: 'send',
      },
      {
        txHash: '0x2',
        title: 'Request withdrawal',
        type: 'withdraw',
        amount: '1',
        timestamp: at('2026-09-18T08:00:00Z') / 1000,
        tokenAddress: '0xusdc',
        networkId: 'evm--1',
        direction: 'receive',
      },
    ],
    tokenMap: {},
    tokens: [{ info: usdc }],
    network: { networkId: 'evm--1', name: 'Ethereum', logoURI: 'net-eth.png' },
    networks: [],
  } as unknown as IStakeHistoriesResponse;

  const localItem = (txid: string, label: EEarnLabels, iso: string) =>
    ({
      decodedTx: { txid, networkId: 'evm--1', createdAt: at(iso) },
      stakingInfo: {
        label,
        protocol: 'spark',
        tags: [],
        send: { amount: '5', token: usdc },
      },
    }) as unknown as IVaultLocalHistoryItem;

  const build = (localItems?: IVaultLocalHistoryItem[], filterType = 'all') =>
    buildVaultHistoryData({
      historyResp,
      localItems,
      filterType,
      labelFn: (label) => `label:${label}`,
      intl,
    });

  it("reads the server's seconds and lists the vault's own actions by day", () => {
    const data = build();
    expect(
      data.sections.map((section) => [
        section.title,
        section.data.map((item) => [item.title, item.timestamp]),
      ]),
    ).toEqual([
      ['2026-11-17', [['Deposit', at('2026-11-17T13:15:00Z')]]],
      ['2026-09-18', [['Request withdrawal', at('2026-09-18T08:00:00Z')]]],
    ]);
    expect(data.sections[0].data[0]).toMatchObject({
      amount: '0.1373',
      tokenSymbol: 'USDC',
      logoURI: 'usdc.png',
      networkLogoURI: 'net-eth.png',
    });
    expect(data.networkId).toBe('evm--1');
  });

  it("puts the wallet's own unindexed transactions first, as pending", () => {
    const data = build([
      localItem('0xnew', EEarnLabels.Stake, '2026-11-18T09:00:00Z'),
      // Already indexed by the server
      localItem('0x1', EEarnLabels.Stake, '2026-11-17T13:15:00Z'),
    ]);
    expect(data.sections[0]).toMatchObject({
      title: `t:${ETranslations.global_pending}`,
      isPending: true,
    });
    expect(
      data.sections[0].data.map((item) => [
        item.txHash,
        item.title,
        item.timestamp,
      ]),
    ).toEqual([
      ['0xnew', `label:${EEarnLabels.Stake}`, at('2026-11-18T09:00:00Z')],
    ]);
    expect(data.sections).toHaveLength(3);
  });

  it('matches the server and the wallet in any case', () => {
    // The server's hash and token in capitals are the wallet's own, indexed
    const data = buildVaultHistoryData({
      historyResp: {
        ...historyResp,
        list: [
          { ...historyResp.list[0], txHash: '0X1', tokenAddress: '0XUSDC' },
        ],
      } as IStakeHistoriesResponse,
      localItems: [localItem('0x1', EEarnLabels.Stake, '2026-11-17T13:15:00Z')],
      filterType: 'all',
      labelFn: (label) => `label:${label}`,
      intl,
    });
    expect(data.sections.some((section) => section.isPending)).toBe(false);
    expect(data.sections[0].data[0]).toMatchObject({
      tokenSymbol: 'USDC',
      logoURI: 'usdc.png',
    });
  });

  it('keeps a pending transaction out of another filter', () => {
    const data = build(
      [localItem('0xnew', EEarnLabels.Stake, '2026-11-18T09:00:00Z')],
      'withdraw',
    );
    expect(data.sections.some((section) => section.isPending)).toBe(false);
  });

  it("lists the server's filter under its own labels, All first", () => {
    expect(build().filterItems).toEqual([
      { value: 'all', label: 'All' },
      { value: 'stake', label: 'Deposit' },
      { value: 'withdraw', label: 'Request withdrawal' },
    ]);
    // A filter the server leaves All out of gets none added
    expect(getVaultHistoryFilterItems({ rebate: 'Rebate' })).toEqual([
      { value: 'rebate', label: 'Rebate' },
    ]);
  });

  it('puts no network badge on a network logo standing in for the token', () => {
    const data = buildVaultHistoryData({
      historyResp: {
        ...historyResp,
        tokens: [],
        networks: [
          { networkId: 'evm--1', name: 'Ethereum', logoURI: 'net-eth.png' },
        ],
      },
      filterType: 'all',
      labelFn: (label) => label,
      intl,
    });
    expect(data.sections[0].data[0]).toMatchObject({
      logoURI: 'net-eth.png',
      networkLogoURI: undefined,
    });
  });
});

describe('resolveVaultHistoryLogo', () => {
  const item = {
    txHash: '0x1',
    type: 'stake',
    timestamp: 1,
    tokenAddress: '0xusdc',
    networkId: 'evm--1',
    direction: 'send',
  } as IStakeHistory;
  const network = {
    networkId: 'evm--1',
    name: 'Ethereum',
    logoURI: 'net-eth.png',
  };

  it("takes the token's logo, else a pending native token's network", () => {
    expect(
      resolveVaultHistoryLogo({
        item: { ...item, token: { info: { logoURI: 'usdc.png' } } },
        isPending: false,
        network,
      } as unknown as Parameters<typeof resolveVaultHistoryLogo>[0]),
    ).toBe('usdc.png');
    expect(
      resolveVaultHistoryLogo({
        item: {
          ...item,
          token: { info: { isNative: true, networkId: 'evm--1', logoURI: '' } },
        },
        isPending: true,
        network,
      } as unknown as Parameters<typeof resolveVaultHistoryLogo>[0]),
    ).toBe('net-eth.png');
  });

  it("falls back to the token map for a deposit, then the history's network", () => {
    expect(
      resolveVaultHistoryLogo({
        item,
        isPending: false,
        network,
        tokenMap: { '0xusdc': { logoURI: 'mapped.png' } },
      } as unknown as Parameters<typeof resolveVaultHistoryLogo>[0]),
    ).toBe('mapped.png');
    expect(
      resolveVaultHistoryLogo({
        item,
        isPending: false,
        network,
        tokenMap: {},
      }),
    ).toBe('net-eth.png');
  });
});
