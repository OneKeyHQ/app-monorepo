import { createIntl, createIntlCache } from 'react-intl';

import { getTxActionTransferInfo } from '@onekeyhq/kit/src/components/TxAction/TxActionTransfer';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import enCatalog from '@onekeyhq/shared/src/locale/json/en_US.json';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { numberFormatAsRenderText } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  buildLocalWalletHistoryAddressGate,
  gateLocalWalletHistoryTx,
} from '@onekeyhq/shared/src/utils/privacyChainHistoryAddressGate';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EOnChainHistoryTxType } from '@onekeyhq/shared/types/history';
import {
  EApproveType,
  EDecodedTxActionType,
  EDecodedTxStatus,
} from '@onekeyhq/shared/types/tx';
import type { IDecodedTxTransferInfo } from '@onekeyhq/shared/types/tx';

import {
  buildHistoryActivityRow,
  formatHistoryNumber,
} from './historyActivityRows';

jest.mock('@onekeyhq/kit/src/components/AddressInfo', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/numberUtils', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/numberUtils')
  >('@onekeyhq/shared/src/utils/numberUtils');
  return {
    __esModule: true,
    ...actual,
    numberFormatAsRenderText: jest.fn(actual.numberFormatAsRenderText),
  };
});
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

const historyMessages: Record<string, string> = {
  [ETranslations.private_send_private_option]: 'Private',
  [ETranslations.privacy_balance_public__title]: 'Public',
  [ETranslations.privacy_history_pool__title]: '{pool} pool',
  [ETranslations.privacy_history_shielded__title]: 'Shielded',
};
const intl = createIntl(
  {
    locale: 'en-US',
    messages: historyMessages,
    onError: () => {},
  },
  createIntlCache(),
);
const transfer = (amount: string): IDecodedTxTransferInfo => ({
  amount,
  tokenIdOnNetwork: 'btc',
  symbol: 'BTC',
  icon: '',
  name: 'Bitcoin',
  from: 'a',
  to: 'b',
  price: '2',
  isNative: true,
  isNFT: false,
});
function history(
  sends: ReturnType<typeof transfer>[],
  receives: ReturnType<typeof transfer>[],
): IAccountHistoryTx {
  return {
    id: 'tx',
    decodedTx: {
      accountId: 'hd--account',
      networkId: 'btc--0',
      txid: 'tx',
      status: EDecodedTxStatus.Confirmed,
      nativeAmount: '3',
      payload: { type: EOnChainHistoryTxType.Send },
      actions: [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: { from: 'a', to: 'b', sends, receives },
        },
      ],
    },
  } as unknown as IAccountHistoryTx;
}
const row = (tx: IAccountHistoryTx, tableLayout = true, isUTXO = true) =>
  buildHistoryActivityRow({
    history: tx,
    tableLayout,
    isUTXO,
    hideValue: false,
    currency: '$',
    intl,
  }).row;

describe('Home native history financial display parity', () => {
  it.each([false, true])(
    'keeps multi-asset summaries out of numeric formatting (receive: %s)',
    (receive) => {
      const transfers = [
        { ...transfer('2'), tokenIdOnNetwork: 'usdc', symbol: 'USDC' },
        { ...transfer('3'), tokenIdOnNetwork: 'eth', symbol: 'ETH' },
      ];
      const messages: Record<string, string> = enCatalog;
      const formatter = jest.mocked(numberFormatAsRenderText).mockClear();
      try {
        const result = buildHistoryActivityRow({
          history: history(receive ? [] : transfers, receive ? transfers : []),
          tableLayout: false,
          isUTXO: false,
          hideValue: false,
          currency: '$',
          intl: createIntl({
            locale: 'en-US',
            messages,
            onError: () => {},
          }),
        }).row;
        expect(result.amounts.map((amount) => amount.text)).toEqual([
          `${receive ? '+' : '-'}2 assets`,
          'USDC and more',
        ]);
        expect(formatter).not.toHaveBeenCalled();

        const numeric = row(history([transfer('7')], []), false, false);
        expect(numeric.amounts[0].text).toContain('-7 BTC');
        expect(numeric.amounts[1].text).toContain('$14');
        expect(formatter).toHaveBeenCalled();
      } finally {
        formatter.mockClear();
      }
    },
  );

  it.each([true, false])(
    'marks failed and dropped rows in table layout %s',
    (tableLayout) => {
      for (const status of [
        EDecodedTxStatus.Failed,
        EDecodedTxStatus.Dropped,
        EDecodedTxStatus.Confirmed,
      ]) {
        const tx = history([transfer('7')], []);
        tx.decodedTx.status = status;
        const result = row(tx, tableLayout);
        expect(result.disabled).not.toBe(true);
        expect(result.key).toBe('tx');
        expect(result.presentation).toBe(tableLayout ? 'table' : 'stacked');
        expect(result.badges).toEqual(
          status === EDecodedTxStatus.Confirmed
            ? []
            : [
                {
                  key: 'failed',
                  text: ETranslations.global_failed,
                  tone: 'danger',
                },
              ],
        );
      }
    },
  );

  it('keeps a pure UTXO send amount instead of substituting nativeAmount', () => {
    expect(row(history([transfer('7')], [])).amounts[0].text).toContain('7');
  });
  it('uses net nativeAmount for a UTXO send with a change receive', () => {
    const tx = history(
      [transfer('7')],
      [{ ...transfer('4'), from: 'c', to: 'a' }],
    );
    expect(row(tx).amounts[0].text).toContain('3');
  });
  it('keeps six expanded lines and collapses seven into five plus overflow', () => {
    const transfers = Array.from({ length: 7 }, (_, index) => ({
      ...transfer('1'),
      tokenIdOnNetwork: `token-${index}`,
    }));
    expect(row(history(transfers.slice(0, 6), [])).amounts).toHaveLength(6);
    const many = row(history(transfers, []));
    expect(many.amounts).toHaveLength(6);
    expect(many.amounts[5].key).toBe('overflow');
  });
  it('masks balances while retaining symbols and masks fiat without currency', () => {
    expect(
      formatHistoryNumber('123', {
        balance: true,
        symbol: 'BTC',
        hideValue: true,
      }).text,
    ).toBe('**** BTC');
    expect(
      formatHistoryNumber('123', { currency: '$', hideValue: true }).text,
    ).toBe('****');
  });
  it('lets a receive-only transfer take precedence over a UTXO payload send label', () => {
    const result = row(history([], [transfer('7')]));
    expect(result.amounts[0].text).toContain('+7');
  });
  it('uses two token images for mixed-direction phone rows and keeps network overlays on each', () => {
    const tx = history(
      [{ ...transfer('2'), icon: 'https://example.com/send.png' }],
      [
        {
          ...transfer('1'),
          tokenIdOnNetwork: 'eth',
          icon: 'https://example.com/receive.png',
        },
      ],
    );
    tx.decodedTx.networkLogoURI = 'https://example.com/network.png';
    const result = buildHistoryActivityRow({
      history: tx,
      intl,
      tableLayout: false,
      isUTXO: false,
      hideValue: false,
      currency: '$',
      isAllNetworks: true,
    }).row;
    expect(result.leading).toMatchObject({
      kind: 'token',
      networkImage: { uri: tx.decodedTx.networkLogoURI },
    });
    expect(result.secondaryLeading).toMatchObject({
      kind: 'token',
      networkImage: { uri: tx.decodedTx.networkLogoURI },
    });
    expect(result.amounts.map((amount) => amount.text)).toEqual([
      expect.stringContaining('+1'),
      expect.stringContaining('-2'),
    ]);
  });
  it('sizes a token letter fallback to each history circle on web', () => {
    const isNative = platformEnv.isNative;
    platformEnv.isNative = false;
    try {
      const build = (tx: IAccountHistoryTx, tableLayout: boolean) =>
        buildHistoryActivityRow({
          history: tx,
          intl,
          tableLayout,
          isUTXO: false,
          hideValue: false,
          currency: '$',
          tokenFallbackTheme: {
            inverseBackground: '#000',
            inverseText: '#fff',
          },
        }).row;
      const send = history([transfer('2')], []);
      expect(build(send, false).leading).toMatchObject({
        fallbackText: 'B',
        fallbackTextSize: 22,
        fallbackTextColor: '#fff',
        fallbackTextBackgroundColor: '#000',
      });
      expect(build(send, true).amounts[0].leading).toMatchObject({
        fallbackText: 'B',
        fallbackTextSize: 11,
      });
      const pair = build(
        history(
          [transfer('2')],
          [{ ...transfer('1'), tokenIdOnNetwork: 'eth', symbol: 'ETH' }],
        ),
        false,
      );
      expect(pair.leading).toMatchObject({
        fallbackText: 'B',
        fallbackTextSize: 13,
      });
      expect(pair.secondaryLeading).toMatchObject({
        fallbackText: 'E',
        fallbackTextSize: 13,
      });
    } finally {
      platformEnv.isNative = isNative;
    }
  });
  it('adds a fetched network badge without changing the history row key', () => {
    const tx = history([transfer('2')], []);
    const params = {
      history: tx,
      intl,
      tableLayout: true,
      hideValue: false,
      currency: '$',
      isAllNetworks: true,
    };
    const initial = buildHistoryActivityRow(params).row;
    const updated = buildHistoryActivityRow({
      ...params,
      networkBadge: { logoURI: 'https://example.com/network.png' },
    }).row;
    expect(initial.leading).not.toHaveProperty('networkImage');
    expect(updated.key).toBe(initial.key);
    expect(updated.leading).toMatchObject({
      networkImage: { uri: 'https://example.com/network.png' },
    });
  });
  it('uses a text overlay for a custom network without a logo', () => {
    const result = buildHistoryActivityRow({
      history: history([transfer('2')], []),
      intl,
      tableLayout: true,
      hideValue: false,
      currency: '$',
      isAllNetworks: true,
      networkBadge: { letter: 'C' },
    }).row;
    expect(result.leading).toMatchObject({
      overlays: [{ position: 'bottomRight', text: 'C' }],
    });
  });
  it('preserves token symbols when privacy masking is enabled', () => {
    const result = buildHistoryActivityRow({
      history: history([transfer('7')], []),
      intl,
      tableLayout: false,
      isUTXO: false,
      hideValue: true,
      currency: '$',
    }).row;
    expect(result.amounts.map((amount) => amount.text)).toEqual([
      '**** BTC',
      '****',
    ]);
  });
  it.each([false, true])(
    'translates cached generic contract titles in the current locale (table: %s)',
    (tableLayout) => {
      const tx = history([], []);
      tx.isLocalCreated = false;
      const label = '合约交互';
      tx.decodedTx.payload = {
        type: '' as EOnChainHistoryTxType,
        value: '0',
        label,
      };
      tx.decodedTx.actions = [
        {
          type: EDecodedTxActionType.UNKNOWN,
          unknownAction: { from: 'a', to: 'b', label },
        },
      ];
      const english = createIntl({ locale: 'en-US', messages: enCatalog });
      const result = buildHistoryActivityRow({
        history: tx,
        tableLayout,
        isUTXO: false,
        hideValue: false,
        currency: '$',
        intl: english,
      });
      expect(result.row.title).toBe('Contract interaction');
      tx.isLocalCreated = true;
      expect(row(tx, tableLayout).title).toBe(label);
    },
  );

  it.each([
    [EOnChainHistoryTxType.Send, '发送', ETranslations.global_send],
    [EOnChainHistoryTxType.Receive, '接收', ETranslations.global_receive],
    ['', '接收', ETranslations.global_receive],
    ['Transfer', '接收', ETranslations.global_receive],
    ['BatchTransfer', 'Batch transfer', 'Batch transfer'],
  ])(
    'localizes indexed transfers and preserves business labels (%s)',
    (type, label, expected) => {
      const receive = expected === ETranslations.global_receive;
      const tx = receive
        ? history([], [transfer('1')])
        : history([transfer('1')], []);
      tx.isLocalCreated = false;
      tx.decodedTx.payload = {
        type: type as EOnChainHistoryTxType,
        label,
        value: '1',
      };
      tx.decodedTx.actions[0].assetTransfer!.label = label;
      expect(row(tx).title).toBe(expected);
    },
  );

  it.each([
    ['', '合约交互', ETranslations.transaction__contract_interaction],
    ['Transfer', '合约交互', ETranslations.transaction__contract_interaction],
    [EOnChainHistoryTxType.Receive, '接收', ETranslations.global_receive],
    [EOnChainHistoryTxType.Send, '发送', ETranslations.global_send],
    ['Deposit', 'Deposit', 'Deposit'],
  ])(
    'resolves cached mixed-direction titles without changing the amounts (%s)',
    (type, label, expected) => {
      const tx = history([transfer('1')], [transfer('2')]);
      tx.isLocalCreated = false;
      tx.decodedTx.payload = {
        type: type as EOnChainHistoryTxType,
        label,
        value: '0',
      };
      tx.decodedTx.actions[0].assetTransfer!.label = label;
      const result = row(tx, true, false);
      expect(result.title).toBe(expected);
      expect(result.amounts).toHaveLength(2);
    },
  );

  it.each([
    [EOnChainHistoryTxType.Send, '发送', ETranslations.global_send],
    [EOnChainHistoryTxType.Receive, '接收', ETranslations.global_receive],
    ['Transfer', '合约交互', ETranslations.transaction__contract_interaction],
    ['Deposit', 'Deposit', 'Deposit'],
  ])(
    'localizes indexed calls without transfers (%s)',
    (type, label, expected) => {
      const tx = history([], []);
      tx.isLocalCreated = false;
      tx.decodedTx.payload = {
        type: type as EOnChainHistoryTxType,
        label,
        value: '0',
      };
      const functionCall = {
        from: 'a',
        to: 'b',
        functionName: label,
        args: [],
      };
      tx.decodedTx.actions = [
        { type: EDecodedTxActionType.FUNCTION_CALL, functionCall },
      ];
      expect(row(tx, false).title).toBe(expected);
      functionCall.functionName = 'claimRewards';
      expect(row(tx, false).title).toBe('claimRewards');
    },
  );

  it('uses the current approval title for a cached authorization', () => {
    const tx = history([], []);
    tx.isLocalCreated = false;
    const label = '授权';
    tx.decodedTx.payload = {
      type: EOnChainHistoryTxType.Approve,
      value: '0',
      label,
    };
    tx.decodedTx.actions = [
      {
        type: EDecodedTxActionType.TOKEN_APPROVE,
        tokenApprove: {
          amount: '1',
          symbol: 'ABC',
          name: 'ABC',
          spender: 'b',
          label,
        },
      },
    ] as typeof tx.decodedTx.actions;
    expect(row(tx).title).toBe(ETranslations.global_approve);
  });

  it('retains the document fallback for unknown transaction actions', () => {
    const tx = history([], []);
    tx.decodedTx.actions = [
      {
        type: EDecodedTxActionType.UNKNOWN,
        unknownAction: { from: 'a', to: 'b' },
      },
    ] as typeof tx.decodedTx.actions;
    expect(row(tx, false).leading).toMatchObject({
      fallbackIcon: { name: 'Document2Outline' },
    });
  });
  it('does not classify a zero-value increase allowance as revoke', () => {
    const tx = history([], []);
    tx.decodedTx.actions = [
      {
        type: EDecodedTxActionType.TOKEN_APPROVE,
        tokenApprove: {
          amount: '0',
          symbol: 'BTC',
          name: 'Bitcoin',
          approveType: EApproveType.IncreaseAllowance,
          spender: 'b',
        },
      },
    ] as typeof tx.decodedTx.actions;
    const result = row(tx, false);
    expect(result.title).toBe(ETranslations.approve_edit_increase_allowance);
    expect(result.amounts[1].text).toContain('+0');
  });
  it.each([
    [EApproveType.Approve, true],
    [EApproveType.IncreaseAllowance, false],
    [EApproveType.IncreaseApproval, false],
  ])(
    'renders unlimited %s as text with the legacy layout and privacy rules',
    (approveType, isInfiniteAmount) => {
      const tx = history([], []);
      tx.decodedTx.actions = [
        {
          type: EDecodedTxActionType.TOKEN_APPROVE,
          tokenApprove: {
            amount: 'Infinite',
            symbol: 'BTC',
            name: 'Bitcoin',
            approveType,
            isInfiniteAmount,
            spender: 'b',
          },
        },
      ] as typeof tx.decodedTx.actions;
      const unlimitedText = intl.formatMessage({
        id: ETranslations.swap_page_provider_approve_amount_un_limit,
      });
      for (const hideValue of [false, true]) {
        for (const tableLayout of [false, true]) {
          const result = buildHistoryActivityRow({
            history: tx,
            intl,
            tableLayout,
            isUTXO: false,
            hideValue,
            currency: '$',
          }).row;
          let expectedText = unlimitedText;
          if (tableLayout) expectedText = `${unlimitedText} BTC`;
          else if (hideValue) expectedText = '**** BTC';
          expect(
            result.amounts.find((amount) => amount.key === 'approval'),
          ).toMatchObject({
            text: expectedText,
          });
        }
      }
    },
  );
  it('adds a distinct private-send creation fee and preserves the private recipient', () => {
    const tx = history([{ ...transfer('7'), tokenIdOnNetwork: 'usdc' }], []);
    tx.decodedTx.payload = {
      ...tx.decodedTx.payload,
      type: EOnChainHistoryTxType.PrivateSend,
      privateSend: { originalRecipient: 'private-recipient' },
    } as typeof tx.decodedTx.payload;
    tx.decodedTx.extraInfo = {
      createTokenAccountFee: { amount: '0.01', symbol: 'SOL' },
    } as typeof tx.decodedTx.extraInfo;
    const result = buildHistoryActivityRow({
      history: tx,
      intl,
      tableLayout: true,
      isUTXO: false,
      hideValue: false,
      currency: '$',
    });
    expect(result.address).toBe('private-recipient');
    expect(result.row.amounts).toHaveLength(2);
    expect(result.row.amounts[1].text).toContain('0.01');
  });
  it.each([
    { tableLayout: true, utxoNetAmount: '1.10000568' },
    { tableLayout: false, utxoNetAmount: '1.10000568' },
    { tableLayout: true, utxoNetAmount: undefined },
    { tableLayout: false, utxoNetAmount: undefined },
  ])(
    'shows the BTC private-send payment after change and fee ($tableLayout, $utxoNetAmount)',
    ({ tableLayout, utxoNetAmount }) => {
      const tx = history(
        [{ ...transfer('303.70841663'), isOwn: true }],
        [{ ...transfer('302.60841095'), isOwn: true }],
      );
      tx.isLocalCreated = false;
      tx.decodedTx.isFinal = true;
      tx.decodedTx.nativeAmount = '1.10000568';
      tx.decodedTx.utxoNetAmount = utxoNetAmount;
      tx.decodedTx.totalFeeInNative = '0.00000568';
      if (tx.decodedTx.payload) {
        tx.decodedTx.payload.type = EOnChainHistoryTxType.PrivateSend;
      }

      const { amounts } = row(tx, tableLayout);
      expect(amounts[0].text).toBe('-1.1 BTC');
      expect(amounts[0].secondaryText ?? amounts[1]?.text).toBe('$2.20');
    },
  );
  it('isolates malformed transaction rows instead of crashing the entire native list', () => {
    const tx = history([], []);
    tx.decodedTx.actions = [];
    expect(row(tx).disabled).toBe(true);
  });
});

describe('Home history stacked amounts', () => {
  const stackedRow = (tx: IAccountHistoryTx, isNative: boolean) => {
    const wasNative = platformEnv.isNative;
    platformEnv.isNative = isNative;
    try {
      return row(tx, false, false);
    } finally {
      platformEnv.isNative = wasNative;
    }
  };
  const stackedAmounts = (tx: IAccountHistoryTx, isNative: boolean) =>
    stackedRow(tx, isNative).amounts;
  it('gives native amount lines the explicit heights of the text beside them', () => {
    const tx = history([], [transfer('1')]);
    expect(stackedRow(tx, true).style).toMatchObject({
      primaryAmount: { lineHeight: 24 },
      secondaryAmount: { lineHeight: 20 },
    });
    expect(stackedRow(tx, false).style).not.toHaveProperty('primaryAmount');
    expect(stackedRow(tx, false).style).not.toHaveProperty('secondaryAmount');
  });
  it.each([
    ['a receive and its fiat value', history([], [transfer('1')])],
    [
      'both sides of a swap',
      history(
        [transfer('2')],
        [{ ...transfer('1'), tokenIdOnNetwork: 'eth', symbol: 'ETH' }],
      ),
    ],
  ])('keeps %s on one native amount entry', (_, tx) => {
    const web = stackedAmounts(tx, false);
    expect(web).toEqual([
      expect.objectContaining({ key: 'primary' }),
      expect.objectContaining({ key: 'secondary', tone: 'secondary' }),
    ]);
    expect(stackedAmounts(tx, true)).toEqual([
      {
        ...web[0],
        secondaryText: web[1].text,
        secondaryTextSegments: web[1].textSegments,
      },
    ]);
  });
});

describe('Home history description boundary', () => {
  const build = (tableLayout: boolean, to: string, updatedAt?: number) => {
    const tx = history([{ ...transfer('7'), to }], []);
    tx.decodedTx.updatedAt = updatedAt;
    return buildHistoryActivityRow({
      history: tx,
      tableLayout,
      isUTXO: true,
      hideValue: false,
      currency: '$',
      intl,
    });
  };

  // The address part opens the address sheet and the time in front of it does
  // not, so the row reports where the address starts.
  it('reports the text in front of the address part', () => {
    const table = build(true, 'b', Date.UTC(2026, 0, 1, 8, 48));
    expect(table.descriptionPrefix).toMatch(/ • $/);
    expect(table.row.description).toBe(`${table.descriptionPrefix}b`);

    // Phone rows show the address alone.
    const stacked = build(false, 'b', Date.UTC(2026, 0, 1, 8, 48));
    expect(stacked.descriptionPrefix).toBe('');
    expect(stacked.row.description).toBe('b');

    expect(build(true, 'b').descriptionPrefix).toBe('');
  });

  it('keeps a description that is only the time free of a prefix', () => {
    const timeOnly = build(false, '', Date.UTC(2026, 0, 1, 8, 48));
    expect(timeOnly.descriptionPrefix).toBe('');
    expect(timeOnly.row.description).not.toBe('');
    expect(timeOnly.row.description).not.toContain(' • ');
  });
});

describe('Home history shielded endpoints', () => {
  const gatedRow = ({
    localWalletAddresses,
    ...params
  }: Parameters<typeof buildHistoryActivityRow>[0] & {
    localWalletAddresses?: { publicAddress?: string; privateAddress?: string };
  }) => {
    const settings = params.localWallet as
      | (NonNullable<typeof params.localWallet> & {
          addressForms?: { publicLabel?: string };
        })
      | undefined;
    const gated = settings
      ? gateLocalWalletHistoryTx(
          buildLocalWalletHistoryAddressGate({
            localWallet: {
              ...settings,
              addressForms:
                'addressForms' in settings
                  ? settings.addressForms
                  : { publicLabel: 'transparent' },
            },
            addresses: localWalletAddresses,
          }),
          params.history,
        )
      : params.history;
    return buildHistoryActivityRow({ ...params, history: gated });
  };
  const T1 = `t1${'A'.repeat(33)}`;
  const U1 = `u1${'q'.repeat(90)}`;
  const localWallet: NonNullable<
    Parameters<typeof buildHistoryActivityRow>[0]['localWallet']
  > = {
    pools: [
      { id: 0, kind: 'public' as const, label: 'Transparent' },
      { id: 4, kind: 'private' as const, label: 'Ironwood' },
    ],
    hiddenEndpointLabelId: ETranslations.private_send_private_option,
    publicAddressPattern: '^t[13][1-9A-HJ-NP-Za-km-z]{33}$',
    privateAddressPattern: '^u1[02-9ac-hj-np-z]+$',
  };
  const shieldedRow = ({
    side,
    marker,
    address = '',
    settings = localWallet,
    addresses,
  }: {
    side: 'from' | 'to';
    marker?: { poolId?: number; isOwn?: boolean };
    address?: string;
    settings?: typeof localWallet;
    addresses?: { publicAddress?: string; privateAddress?: string };
  }) => {
    const entry = {
      ...transfer('1'),
      from: side === 'from' ? address : T1,
      to: side === 'to' ? address : T1,
      ...(side === 'from' ? { shieldedFrom: marker } : { shieldedTo: marker }),
    };
    const tx = history(
      side === 'to' ? [entry] : [],
      side === 'from' ? [entry] : [],
    );
    return gatedRow({
      history: tx,
      tableLayout: false,
      isUTXO: false,
      localWallet: settings,
      localWalletAddresses: addresses,
      hideValue: false,
      currency: '$',
      intl,
    });
  };

  it('names a hidden counterparty by pool and never looks it up as an address', () => {
    const result = shieldedRow({ side: 'from', marker: { poolId: 4 } });
    expect(result.address).toBe('');
    expect(result.row.description).toBe('Private');
  });

  it('labels a hidden counterparty as private even when its pool is unknown', () => {
    expect(shieldedRow({ side: 'to', marker: {} }).row.description).toBe(
      'Private',
    );
    expect(
      shieldedRow({
        side: 'to',
        marker: {},
        settings: {
          ...localWallet,
          hiddenEndpointLabelId: ETranslations.private_send_private_option,
        },
      }).row.description,
    ).toBe('Private');
  });

  it('names our spending side by pool, never filling in the displayed address', () => {
    const own = { poolId: 4, isOwn: true };
    const scanning = shieldedRow({
      side: 'from',
      marker: own,
      addresses: { publicAddress: T1, privateAddress: U1 },
    });
    expect(scanning.address).toBe('');
    expect(scanning.row.description).toBe('Private');
    const notScanning = shieldedRow({
      side: 'from',
      marker: own,
      addresses: { publicAddress: T1 },
    });
    expect(notScanning.address).toBe('');
    expect(notScanning.row.description).toBe('Private');
  });

  it('never claims which own address a note reached when the row cannot tell', () => {
    const result = shieldedRow({
      side: 'to',
      marker: { poolId: 4, isOwn: true },
      addresses: { publicAddress: T1, privateAddress: U1 },
    });
    expect(result.address).toBe('');
    expect(result.row.description).toBe('Private');
  });

  // As BTC shows them, whether or not it is the address Receive displays.
  it('shows our transparent address as it is', () => {
    const own = (addresses: { publicAddress?: string }) => {
      const tx = history([{ ...transfer('1'), from: T1, to: T1 }], []);
      tx.decodedTx.owner = T1;
      return gatedRow({
        history: tx,
        tableLayout: false,
        isUTXO: false,
        localWallet,
        localWalletAddresses: addresses,
        hideValue: false,
        currency: '$',
        intl,
      });
    };
    expect(own({ publicAddress: T1 }).address).toBe(T1);
    const mismatch = own({ publicAddress: `t1${'C'.repeat(33)}` });
    expect(mismatch.address).toBe(T1);
    expect(mismatch.row.description).not.toBe('Public');
  });

  it('names a row whose target is our own change address by that address', () => {
    const change = `t1${'H'.repeat(33)}`;
    const tx = history(
      [{ ...transfer('1'), from: T1, to: '', isOwn: true }],
      [{ ...transfer('1'), from: '', to: change, isOwn: true }],
    );
    tx.decodedTx.owner = T1;
    const result = gatedRow({
      history: tx,
      tableLayout: false,
      isUTXO: true,
      localWallet,
      localWalletAddresses: { publicAddress: T1, privateAddress: U1 },
      hideValue: false,
      currency: '$',
      intl,
    });
    expect(result.address).toBe(change);
    expect(result.row.description).not.toBe('Public');
  });

  it("shows another account's t1 as the sender of a transparent receive", () => {
    const sender = `t1${'S'.repeat(33)}`;
    const tx = history(
      [],
      [{ ...transfer('1'), from: sender, to: T1, isOwn: true }],
    );
    tx.decodedTx.owner = T1;
    tx.decodedTx.payload = {
      type: EOnChainHistoryTxType.Receive,
      value: '1',
      label: '',
    };
    const result = gatedRow({
      history: tx,
      tableLayout: false,
      isUTXO: true,
      localWallet,
      localWalletAddresses: { publicAddress: T1, privateAddress: U1 },
      hideValue: false,
      currency: '$',
      intl,
    });
    expect(result.address).toBe(sender);
    expect(result.row.description).not.toBe('Private');
  });

  it('shows a transparent multi-address count as text, on BTC as before', () => {
    const count = intl.formatMessage(
      { id: ETranslations.global_count_addresses },
      { count: 2 },
    );
    const tx = history(
      [
        { ...transfer('1'), from: `t1${'B'.repeat(33)}` },
        { ...transfer('1'), from: `t1${'C'.repeat(33)}` },
      ],
      [{ ...transfer('2'), to: T1, isOwn: true }],
    );
    tx.decodedTx.payload = {
      type: EOnChainHistoryTxType.Receive,
      value: '2',
      label: '',
    };
    const build = (settings?: typeof localWallet) =>
      gatedRow({
        history: tx,
        tableLayout: false,
        isUTXO: true,
        localWallet: settings,
        localWalletAddresses: { publicAddress: T1 },
        hideValue: false,
        currency: '$',
        intl,
      });
    expect(
      getTxActionTransferInfo({
        action: tx.decodedTx.actions[0],
        decodedTx: tx.decodedTx,
        isUTXO: true,
        intl,
      }),
    ).toMatchObject({ transferTarget: count, transferTargetIsCount: true });
    const zcash = build(localWallet);
    expect(zcash.address).toBe('');
    expect(zcash.row.description).toBe(count);
    expect(build().address).toBe(count);
  });

  it('shows the Monero primary address only while Receive shows it', () => {
    const primary = `4${'A'.repeat(94)}`;
    const monero = {
      pools: [{ id: 1, kind: 'private' as const, label: 'Monero' }],
      hiddenEndpointLabelId: ETranslations.private_send_private_option,
      publicAddressPattern: '^$',
      privateAddressPattern: '^[1-9A-HJ-NP-Za-km-z]{95}$',
      addressForms: {
        privateLabel: ETranslations.privacy_receive_private_address__title,
      },
    };
    const toSelf = (addresses: {
      publicAddress?: string;
      privateAddress?: string;
    }) => {
      const tx = history(
        [{ ...transfer('1'), from: primary, to: primary, isOwn: true }],
        [],
      );
      tx.decodedTx.owner = primary;
      return gatedRow({
        history: tx,
        tableLayout: false,
        isUTXO: false,
        localWallet: monero,
        localWalletAddresses: addresses,
        hideValue: false,
        currency: '$',
        intl,
      });
    };
    expect(
      toSelf({ publicAddress: primary, privateAddress: primary }).address,
    ).toBe(primary);
    const paused = toSelf({ publicAddress: primary });
    expect(paused.address).toBe('');
    expect(paused.row.description).toBe('Private');
  });

  it('shows an exactly known recipient', () => {
    const result = shieldedRow({ side: 'to', address: U1 });
    expect(result.address).toBe(U1);
  });

  it('keeps an ordinary address description unchanged', () => {
    const tx = history([transfer('1')], []);
    const plain = gatedRow({
      history: tx,
      tableLayout: false,
      isUTXO: true,
      hideValue: false,
      currency: '$',
      intl,
    });
    expect(plain.address).toBe('b');
    expect(plain.row.description).toBe('b');
    const zcash = shieldedRow({ side: 'to', address: T1 });
    expect(zcash.address).toBe(T1);
  });
});

describe('Home history local wallet rows match TxActionTransfer', () => {
  const T1 = `t1${'A'.repeat(33)}`;
  const U1 = `u1${'q'.repeat(90)}`;
  const localWallet = {
    publicAddressPattern: '^t[13][1-9A-HJ-NP-Za-km-z]{33}$',
  };
  const build = (
    tx: IAccountHistoryTx,
    settings: typeof localWallet | undefined,
  ) =>
    buildHistoryActivityRow({
      history: tx,
      intl,
      tableLayout: true,
      isUTXO: false,
      hideValue: false,
      currency: '$',
      localWallet: settings,
    });
  const labelledSend = () => {
    const tx = history([transfer('1')], []);
    const assetTransfer = tx.decodedTx.actions[0].assetTransfer;
    if (assetTransfer) assetTransfer.label = 'Server label';
    return tx;
  };

  it('keeps Send for a local-wallet row the server labelled', () => {
    const send = intl.formatMessage({ id: ETranslations.global_send });
    expect(build(labelledSend(), localWallet).row.title).toBe(send);
    expect(build(labelledSend(), undefined).row.title).toBe('Server label');
  });

  it('shows a private send recipient only when it is a public address', () => {
    const privateSend = (recipient: string) => {
      const tx = history([transfer('1')], []);
      tx.decodedTx.payload = {
        ...tx.decodedTx.payload,
        type: EOnChainHistoryTxType.PrivateSend,
        privateSend: { originalRecipient: recipient },
      } as typeof tx.decodedTx.payload;
      return tx;
    };
    expect(build(privateSend(T1), localWallet).address).toBe(T1);
    expect(build(privateSend(U1), localWallet).address).toBe('');
  });
});
