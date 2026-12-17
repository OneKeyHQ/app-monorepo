import { createIntl, createIntlCache } from 'react-intl';

import enCatalog from '@onekeyhq/shared/src/locale/json/en_US.json';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EOnChainHistoryTxType } from '@onekeyhq/shared/types/history';
import { ETokenRiskLevel } from '@onekeyhq/shared/types/swap/types';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';
import type { IDecodedTxTransferInfo } from '@onekeyhq/shared/types/tx';

import {
  buildHistoryFilterTokenOptions,
  defaultHistoryFilterConditions,
  filterHistory,
  getHistoryFilterCategory,
  historyFilterTokenKey,
  isHistoryFilterActive,
  matchesHistoryFilterToken,
} from './historyFilterUtils';

jest.mock('@onekeyhq/kit/src/components/AddressInfo', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({}));
jest.mock('@onekeyhq/kit/src/components/TxAction/TxActionCommon', () => ({}));
jest.mock('@onekeyhq/kit/src/components/TxAction/TxActionSwapInfo', () => ({}));
jest.mock('@onekeyhq/kit/src/views/ApproveEditor', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/AssetDetails/pages/HistoryDetails/components/TxDetailsInfoItem',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

const messages: Record<string, string> = enCatalog;
const intl = createIntl(
  { locale: 'en-US', messages, onError: () => {} },
  createIntlCache(),
);

const NETWORK = 'evm--1';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';

let txSeq = 0;

function transfer(
  amount: string,
  token: { id: string; symbol: string; price?: string },
): IDecodedTxTransferInfo {
  return {
    amount,
    tokenIdOnNetwork: token.id,
    symbol: token.symbol,
    icon: '',
    name: token.symbol,
    from: '0xfrom',
    to: '0xto',
    price: token.price ?? '0',
    isNative: token.id === '',
    isNFT: false,
  };
}

function historyTx({
  sends = [],
  receives = [],
  approve,
  time,
}: {
  sends?: IDecodedTxTransferInfo[];
  receives?: IDecodedTxTransferInfo[];
  approve?: boolean;
  time: number;
}): IAccountHistoryTx {
  txSeq += 1;
  const actions = approve
    ? [
        {
          type: EDecodedTxActionType.TOKEN_APPROVE,
          tokenApprove: {
            from: '0xowner',
            to: '0xspender',
            spender: '0xspender',
            amount: '1',
            symbol: 'USDC',
            icon: '',
            name: 'USDC',
            tokenIdOnNetwork: USDC,
            isInfiniteAmount: false,
          },
        },
      ]
    : [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: { from: '0xfrom', to: '0xto', sends, receives },
        },
      ];
  return {
    id: `tx-${txSeq}`,
    decodedTx: {
      accountId: 'hd--account',
      networkId: NETWORK,
      txid: `0xtx${txSeq}`,
      status: EDecodedTxStatus.Confirmed,
      payload: { type: EOnChainHistoryTxType.Send },
      updatedAt: time,
      createdAt: time,
      actions,
    },
  } as unknown as IAccountHistoryTx;
}

const day = (iso: string) => new Date(iso).getTime();
const usdc = { id: USDC, symbol: 'USDC', price: '1' };
const eth = { id: '', symbol: 'ETH', price: '3000' };

describe('historyFilterTokenKey', () => {
  it('lowercases EVM contract addresses and names the native coin', () => {
    expect(historyFilterTokenKey(NETWORK, USDC)).toBe(
      `${NETWORK}__${USDC.toLowerCase()}`,
    );
    expect(historyFilterTokenKey(NETWORK, '')).toBe(`${NETWORK}__native`);
    expect(historyFilterTokenKey('sol--101', 'AbC')).toBe('sol--101__AbC');
  });
});

describe('getHistoryFilterCategory', () => {
  it('follows the title the row shows', () => {
    const sent = historyTx({
      sends: [transfer('5', usdc)],
      time: day('2026-11-02'),
    });
    const received = historyTx({
      receives: [transfer('5', usdc)],
      time: day('2026-11-03'),
    });
    const approved = historyTx({ approve: true, time: day('2026-11-04') });
    expect(getHistoryFilterCategory(sent, intl)).toBe('send');
    expect(getHistoryFilterCategory(received, intl)).toBe('receive');
    expect(getHistoryFilterCategory(approved, intl)).toBe('approve');
  });

  it('reads a UTXO send with change as a send, as the row does', () => {
    const btc = { id: '', symbol: 'BTC', price: '60000' };
    const withChange = historyTx({
      sends: [transfer('3', btc)],
      receives: [transfer('1', btc)],
      time: day('2026-11-05'),
    });
    expect(getHistoryFilterCategory(withChange, intl, true)).toBe('send');
    expect(
      filterHistory(
        [withChange],
        { ...defaultHistoryFilterConditions, category: 'send' },
        intl,
        new Set([NETWORK]),
      ),
    ).toEqual([withChange]);
  });
});

describe('filterHistory', () => {
  const sent = historyTx({
    sends: [transfer('5', usdc)],
    time: day('2026-11-10T10:00:00'),
  });
  const received = historyTx({
    receives: [transfer('0.5', eth)],
    time: day('2026-12-02T10:00:00'),
  });
  const txs = [received, sent];

  it('passes everything through without conditions', () => {
    expect(filterHistory(txs, defaultHistoryFilterConditions, intl)).toEqual(
      txs,
    );
  });

  it('combines type, token and period', () => {
    expect(
      filterHistory(
        txs,
        { ...defaultHistoryFilterConditions, category: 'receive' },
        intl,
      ),
    ).toEqual([received]);
    expect(
      filterHistory(
        txs,
        {
          ...defaultHistoryFilterConditions,
          tokenKey: historyFilterTokenKey(NETWORK, USDC),
        },
        intl,
      ),
    ).toEqual([sent]);
    expect(
      filterHistory(
        txs,
        {
          ...defaultHistoryFilterConditions,
          range: {
            start: new Date('2026-11-01T00:00:00'),
            end: new Date('2026-11-30T00:00:00'),
          },
        },
        intl,
      ),
    ).toEqual([sent]);
  });

  it('matches part of a transaction hash', () => {
    const hashed = historyTx({
      receives: [transfer('1', eth)],
      time: day('2026-12-03T10:00:00'),
    });
    hashed.decodedTx.txid = '0xAbCdEf123456';
    expect(
      filterHistory(
        [hashed, ...txs],
        { ...defaultHistoryFilterConditions, search: ' abcdef ' },
        intl,
      ),
    ).toEqual([hashed]);
  });

  it('waits for a second character before searching', () => {
    expect(
      filterHistory(
        txs,
        { ...defaultHistoryFilterConditions, search: 'z' },
        intl,
      ),
    ).toEqual(txs);
  });

  it('includes the whole end day of a period', () => {
    expect(
      filterHistory(
        txs,
        {
          ...defaultHistoryFilterConditions,
          range: {
            start: new Date('2026-11-10T00:00:00'),
            end: new Date('2026-11-10T00:00:00'),
          },
        },
        intl,
      ),
    ).toEqual([sent]);
  });
});

describe('buildHistoryFilterTokenOptions', () => {
  const held = (
    symbol: string,
    address: string,
    extra: Partial<IAccountToken> = {},
  ): IAccountToken => ({
    $key: `${NETWORK}_${symbol}`,
    networkId: NETWORK,
    address,
    symbol,
    name: symbol,
    decimals: 18,
    isNative: address === '',
    ...extra,
  });
  const fiat = (balance: string, value: string) =>
    ({ balanceParsed: balance, fiatValue: value }) as ITokenFiat;
  const networkInfo = new Map([[NETWORK, { name: 'Ethereum', logoURI: '' }]]);
  const airdrop = { id: '0xspam', symbol: 'SPAM' };

  it('lists tokens from the loaded rows, latest first, every one matching something', () => {
    const options = buildHistoryFilterTokenOptions({
      txs: [
        historyTx({ sends: [transfer('1', eth)], time: 1 }),
        historyTx({ receives: [transfer('10', usdc)], time: 2 }),
        historyTx({ receives: [transfer('10', airdrop)], time: 3 }),
      ],
      heldTokens: [
        held('USDC', USDC),
        held('ETH', ''),
        held('HODL', '0xhodl'),
        held('GONE', '0xgone'),
        held('AGG', '0xagg', { networkId: 'aggregate--0' }),
      ],
      riskyKeys: new Set(),
      fiatMap: {
        [`${NETWORK}_USDC`]: fiat('50', '50'),
        [`${NETWORK}_ETH`]: fiat('1', '3000'),
        [`${NETWORK}_HODL`]: fiat('5', '5'),
        [`${NETWORK}_GONE`]: fiat('0', '0'),
        [`${NETWORK}_AGG`]: fiat('5', '5'),
      },
      hideRisk: false,
      networkInfo,
      includeUnseenHeld: false,
    });
    expect(options.map((t) => t.symbol)).toEqual(['SPAM', 'USDC', 'ETH']);
    expect(options[1].networkName).toBe('Ethereum');
  });

  it('adds held tokens with no loaded rows after them on a single network', () => {
    const options = buildHistoryFilterTokenOptions({
      txs: [historyTx({ receives: [transfer('10', usdc)], time: 2 })],
      heldTokens: [held('USDC', USDC), held('ETH', ''), held('HODL', '0xhodl')],
      riskyKeys: new Set(),
      fiatMap: {
        [`${NETWORK}_USDC`]: fiat('50', '50'),
        [`${NETWORK}_ETH`]: fiat('1', '3000'),
        [`${NETWORK}_HODL`]: fiat('5', '5'),
      },
      hideRisk: false,
      networkInfo,
      includeUnseenHeld: true,
    });
    expect(options.map((t) => t.symbol)).toEqual(['USDC', 'ETH', 'HODL']);
  });

  it('drops unpriced airdrops while risky rows are hidden, but not tokens the user holds', () => {
    const points = { id: '0xpts', symbol: 'PTS' };
    const options = buildHistoryFilterTokenOptions({
      txs: [
        historyTx({ receives: [transfer('10', airdrop)], time: 2 }),
        historyTx({ receives: [transfer('3', points)], time: 1 }),
      ],
      heldTokens: [held('PTS', '0xpts')],
      riskyKeys: new Set(),
      fiatMap: { [`${NETWORK}_PTS`]: fiat('3', '0') },
      hideRisk: true,
      networkInfo,
      includeUnseenHeld: false,
    });
    expect(options.map((t) => t.symbol)).toEqual(['PTS']);
  });

  it('keeps held tokens the home list files as risky out, risk filter or not', () => {
    const options = buildHistoryFilterTokenOptions({
      txs: [],
      heldTokens: [
        held('USDC', USDC),
        held('SCAM', '0xscam', { riskLevel: ETokenRiskLevel.SPAM }),
        held('DROP', '0xdrop'),
      ],
      riskyKeys: new Set([`${NETWORK}_DROP`]),
      fiatMap: {
        [`${NETWORK}_USDC`]: fiat('50', '50'),
        [`${NETWORK}_SCAM`]: fiat('1000', '999999'),
        [`${NETWORK}_DROP`]: fiat('1000000', '888888'),
      },
      hideRisk: false,
      networkInfo,
      includeUnseenHeld: true,
    });
    expect(options.map((t) => t.symbol)).toEqual(['USDC']);
  });
});

describe('isHistoryFilterActive', () => {
  it('ignores a blank or one-character search', () => {
    expect(
      isHistoryFilterActive({ ...defaultHistoryFilterConditions, search: ' ' }),
    ).toBe(false);
    expect(
      isHistoryFilterActive({
        ...defaultHistoryFilterConditions,
        search: 'a ',
      }),
    ).toBe(false);
    expect(
      isHistoryFilterActive({
        ...defaultHistoryFilterConditions,
        search: 'ab',
      }),
    ).toBe(true);
    expect(
      isHistoryFilterActive({
        ...defaultHistoryFilterConditions,
        category: 'swap',
      }),
    ).toBe(true);
  });
});

describe('matchesHistoryFilterToken', () => {
  const ethOnArbitrum = { symbol: 'ETH', networkName: 'Arbitrum One' };

  // OK-69409
  it('matches the network name as well as the symbol', () => {
    expect(matchesHistoryFilterToken(ethOnArbitrum, 'Arbitrum')).toBe(true);
    expect(matchesHistoryFilterToken(ethOnArbitrum, 'eth')).toBe(true);
    expect(matchesHistoryFilterToken(ethOnArbitrum, 'eth arb')).toBe(true);
    expect(matchesHistoryFilterToken(ethOnArbitrum, 'usdc arb')).toBe(false);
    expect(matchesHistoryFilterToken({ symbol: 'ETH' }, 'arb')).toBe(false);
    expect(matchesHistoryFilterToken(ethOnArbitrum, '  ')).toBe(true);
  });
});
