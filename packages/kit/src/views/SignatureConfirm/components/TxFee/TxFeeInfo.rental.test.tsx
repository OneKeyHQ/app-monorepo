/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/SignatureConfirm/components/TxFee/TxFeeInfo.rental.test.tsx

The fee, the energy rental and the confirm button of the page, over its real
state and the TRON vault: what the page offers is what the send orders.
*/
import { type PropsWithChildren, type ReactNode, useLayoutEffect } from 'react';

import { act, cleanup, render, screen } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  useSignatureConfirmActions,
  withSignatureConfirmProvider,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import VaultTron from '@onekeyhq/kit-bg/src/vaults/impls/tron/Vault';
import type { IPreActionsBeforeSendingParams } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IEstimateGasResp,
  IFeesInfoUnit,
  ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';

import { TxConfirmState } from '../../pages/TxConfirm/TxConfirmState';
import TxConfirmActions from '../SignatureConfirmActions/TxConfirmActions';
import ResourceRental from '../SignatureConfirmExtraInfo/ExtraInfoTron/ResourceRental';

import TxFeeInfo from './TxFeeInfo';

type IFooterActions = {
  onConfirm: () => Promise<void>;
  confirmButtonProps: { disabled?: boolean };
};
type IEstimate = IFeesInfoUnit &
  Pick<IEstimateGasResp, 'payer' | 'megafuelEligible'>;

const mockEstimateFee = jest.fn<Promise<IEstimate>, []>();
const mockPreActions = jest.fn<Promise<unknown>, [unknown]>();
const mockSend = jest.fn<Promise<unknown>, [unknown]>();
let mockFooter: IFooterActions | undefined;

// jsdom has no TextEncoder, which this library needs as it loads
jest.mock('tronweb', () => {
  const { TextDecoder, TextEncoder } =
    jest.requireActual<typeof import('util')>('util');
  Object.assign(globalThis, { TextDecoder, TextEncoder });
  return jest.requireActual<typeof import('tronweb')>('tronweb');
});
// The hooks hand out the same value on every render, as the real ones do
jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) =>
    typeof children === 'function' ? null : (children ?? null);
  const theme = new Proxy({}, { get: () => ({ val: '' }) });
  const empty = {};
  const insets = { bottom: 0 };
  const parts: Record<string, unknown> = {
    __esModule: true,
    Badge: Object.assign(Box.bind(null), { Text: Box }),
    Accordion: Object.assign(Box.bind(null), {
      Item: Box,
      Trigger: Box,
      HeightAnimator: Box,
      Content: Box,
    }),
    NumberSizeableText: ({
      children,
      formatterOptions,
    }: {
      children?: ReactNode;
      formatterOptions?: { tokenSymbol?: string };
    }) =>
      formatterOptions?.tokenSymbol ? (
        <span data-testid="token-amount">
          {children} {formatterOptions.tokenSymbol}
        </span>
      ) : null,
    Page: {
      Footer: Box,
      FooterActions: (props: IFooterActions) => {
        mockFooter = props;
        return null;
      },
    },
    Switch: ({ value, testID }: { value: boolean; testID: string }) => (
      <input type="checkbox" readOnly checked={value} data-testid={testID} />
    ),
    Toast: { error: jest.fn(), success: jest.fn(), message: jest.fn() },
    rootNavigationRef: { current: { getCurrentRoute: () => undefined } },
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: jest.requireActual<
      typeof import('@onekeyhq/components/src/hooks/useDeferredPromise')
    >('../../../../../../components/src/hooks/useDeferredPromise')
      .useDeferredPromise,
    useDialogInstance: () => empty,
    useMedia: () => empty,
    useNetInfo: () => empty,
    usePageUnMounted: () => undefined,
    useSafeAreaInsets: () => insets,
    useTheme: () => theme,
    useThemeName: () => 'light',
  };
  return new Proxy(parts, {
    get: (target, key: string) => (key in target ? target[key] : Box),
  });
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccount: async () => ({ address: 'TSender' }),
      getAccountAddressForApi: async () => 'TSender',
      getWallet: async () => undefined,
      getAccountDeviceSafe: async () => undefined,
    },
    serviceNetwork: {
      getVaultSettings: async () => ({}),
      getNetwork: async () => ({
        isTestnet: false,
        decimals: 6,
        feeMeta: { decimals: 6 },
      }),
    },
    serviceCustomRpc: { getCustomRpcForNetwork: async () => undefined },
    serviceGas: {
      abortEstimateFee: async () => undefined,
      getCustomFeeInfo: async () => undefined,
      buildEstimateFeeParams: async ({
        encodedTx,
      }: {
        encodedTx: unknown;
      }) => ({
        encodedTx,
      }),
      estimateFee: () => mockEstimateFee(),
    },
    serviceSend: {
      precheckUnsignedTxs: async () => undefined,
      releaseUnsignedTxs: async () => undefined,
      updateUnSignedTxBeforeSending: async ({
        unsignedTxs,
      }: {
        unsignedTxs: unknown;
      }) => unsignedTxs,
      batchSignAndSendTransaction: (params: unknown) => mockSend(params),
      getBroadcastAcceptanceFactByUuid: async () => ({ status: 'unknown' }),
      getBroadcastAcceptanceFact: async () => ({ status: 'unknown' }),
      abortGasAccountSubmit: async () => undefined,
    },
    serviceSignatureConfirm: {
      preActionsBeforeSending: (params: unknown) => mockPreActions(params),
      buildDecodedTxs: async () => [],
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => {
  const navigation = { pop: jest.fn(), popStack: jest.fn() };
  return { __esModule: true, default: () => navigation };
});
jest.mock('@onekeyhq/kit/src/hooks/useDappApproveAction', () => {
  const approve = { resolve: jest.fn(), reject: jest.fn() };
  return { __esModule: true, default: () => approve };
});
jest.mock('@onekeyhq/kit/src/hooks/useHelpLink', () => ({
  useHelpLink: () => '',
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  const currency = [{ currencyMap: {} }];
  const devSettings = [{ enabled: false, settings: {} }];
  const settings = [{ currencyInfo: { id: 'usd', symbol: '$' } }];
  const rentalSettings = [{}];
  return {
    useCurrencyPersistAtom: () => currency,
    useDevSettingsPersistAtom: () => devSettings,
    useSettingsPersistAtom: () => settings,
    useSettingsTronRentalPersistAtom: () => rentalSettings,
  };
});
// The vault pulls in the localDb singleton, which opens IndexedDB at load.
jest.mock('@onekeyhq/kit-bg/src/dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboard: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('../../hooks/useGasAccountAnalyticsContext', () => ({
  useGasAccountAnalyticsContext: () => undefined,
}));
jest.mock('../../hooks/useOneKeyIdIdentityChange', () => ({
  useOneKeyIdIdentityChange: () => undefined,
}));
jest.mock('../../hooks/usePreCheckFeeInfo', () => ({
  usePreCheckFeeInfo: () => ({
    checkFeeInfoIsOverflow: async () => false,
  }),
}));
jest.mock('../CustomHexDataAlert', () => ({
  showCustomHexDataAlert: jest.fn(),
}));
jest.mock('../SignatureConfirmItem', () => {
  const Box = ({ children }: PropsWithChildren) => children;
  return { SignatureConfirmItem: Object.assign(Box, { Block: Box }) };
});
jest.mock('./TxFeeEditor', () => ({ TxFeeEditor: () => null }));
jest.mock('./TxFeeSelectorTrigger', () => ({
  TxFeeSelectorTrigger: () => null,
}));

const accountId = "hd-1--m/44'/195'/0'/0/0";
const tron = 'tron--0x2b6653dc';
const ethereum = 'evm--1';
const usdt = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const unsignedTxs = [{ uuid: 'u1', encodedTx: {} } as IUnsignedTxPro];

// 5 TRX for the energy of this tx
const estimate = {
  common: {
    feeDecimals: 6,
    feeSymbol: 'TRX',
    nativeDecimals: 6,
    nativeSymbol: 'TRX',
    nativeTokenPrice: 1,
  },
  feeTron: [
    {
      requiredBandwidth: 0,
      requiredEnergy: 65_000,
      originalFee: 13,
      balances: {},
      tokenPrices: {},
      info: {
        orderPrice: 5,
        pledgeMinute: 5,
        payCoinAmt: 5,
        payCoinCode: 'TRX',
      },
      createOrderParams: { pledgeAddress: 'TSender', pledgeNum: 65_000 },
    },
  ],
} as unknown as IEstimate;
// The same energy for 3 USDT, next to a fee of 1 TRX for the tx itself
const tokenEstimate = (balance: string) =>
  ({
    ...estimate,
    common: { ...estimate.common, baseFee: '1' },
    feeTron: [
      {
        ...estimate.feeTron?.[0],
        payWithUSDT: true,
        balances: { [usdt]: balance },
        tokenPrices: { [usdt]: '1' },
        info: {
          orderPrice: 3,
          pledgeMinute: 5,
          payCoinAmt: 3,
          payCoinCode: 'USDT',
        },
      },
    ],
  }) as unknown as IEstimate;
// 21,000 gas at 5 gwei, with the price set to zero by the sponsor
const evmEstimate = {
  common: {
    feeDecimals: 9,
    feeSymbol: 'Gwei',
    nativeDecimals: 18,
    nativeSymbol: 'ETH',
    nativeTokenPrice: 1,
  },
  gas: [
    {
      gasPrice: '0',
      originalGasPrice: '5',
      gasLimit: '21000',
      gasLimitForDisplay: '21000',
    },
  ],
} as unknown as IEstimate;
const sponsorable = (response: IEstimate): IEstimate => ({
  ...response,
  megafuelEligible: { sponsorable: true, sponsorName: 'OneKey' },
});

// What the page is handed by its other parts: the decoded tx and the balance
function PageState({ balance }: { balance: string }) {
  const { updateDecodedTxsInit, updateNativeTokenInfo } =
    useSignatureConfirmActions().current;
  useLayoutEffect(() => {
    updateDecodedTxsInit(true);
    updateNativeTokenInfo({
      isLoading: false,
      balance,
      logoURI: '',
      info: undefined,
    });
  }, [balance, updateDecodedTxsInit, updateNativeTokenInfo]);
  return null;
}

const Page = withSignatureConfirmProvider(
  ({ networkId, balance }: { networkId: string; balance: string }) => (
    <TxConfirmState unsignedTxs={unsignedTxs}>
      <PageState balance={balance} />
      <TxFeeInfo accountId={accountId} networkId={networkId} />
      <ResourceRental />
      <TxConfirmActions
        accountId={accountId}
        networkId={networkId}
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
      />
    </TxConfirmState>
  ),
);

// Opens the page on an estimate and returns what it shows
async function open(
  response: IEstimate,
  { networkId = tron, balance = '100' } = {},
) {
  mockEstimateFee.mockResolvedValue(response);
  render(<Page networkId={networkId} balance={balance} />);
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  });
  return {
    isFree: screen.queryByText(/zero_network_fee/) !== null,
    // The fee without the rental comes first, struck through
    fee: screen.queryAllByTestId('token-amount').at(-1)?.textContent,
    offersRental: screen.queryByText(/energy_rental_title/) !== null,
    canConfirm: !mockFooter?.confirmButtonProps.disabled,
  };
}

// Confirms the open page and returns what was ordered, and at which price
async function confirm() {
  // The order is as far as a rental gets here
  const order = jest.fn(async (_params: { body: { url: string } }) => {
    throw new OneKeyLocalError('no order');
  });
  const vault = Object.assign(Object.create(VaultTron.prototype) as VaultTron, {
    accountId,
    networkId: tron,
    getNetwork: async () => ({ isTestnet: false }),
    getAccountAddress: async () => 'TSender',
    _isRentalSettledByEarlierAttempts: async () => false,
    backgroundApi: {
      serviceAccountProfile: { sendProxyRequestWithTrxRes: order },
    },
  });
  mockPreActions.mockImplementation((params) =>
    vault.preActionsBeforeSending(params as IPreActionsBeforeSendingParams),
  );
  await act(async () => {
    await mockFooter?.onConfirm().catch(() => undefined);
  });
  expect(mockPreActions).toHaveBeenCalledTimes(1);
  const { tronResourceRentalInfo } = mockPreActions.mock.calls[0][0] as {
    tronResourceRentalInfo?: ITronResourceRentalInfo;
  };
  return {
    orders: order.mock.calls.map(([{ body }]) => body.url),
    price: tronResourceRentalInfo?.payTokenInfo?.payTxFeeAmount,
  };
}

describe('energy rental of a TRON send', () => {
  beforeEach(() => {
    mockFooter = undefined;
    mockPreActions.mockReset();
    mockSend.mockReset();
    mockSend.mockRejectedValue(new Error('not sent'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
  });

  describe.each<[string, (response: IEstimate) => IEstimate]>([
    ['without a sponsor', (response) => response],
    ['marked as sponsorable', sponsorable],
  ])('%s', (_sponsor, mark) => {
    describe.each<[string, Pick<IEstimate, 'payer'>]>([
      ['no payer', {}],
      ['the user as payer', { payer: 'user' }],
      ['megafuel as payer', { payer: 'megafuel' }],
    ])('with %s', (_payer, payer) => {
      it('shows the price of the rental and orders it at that price', async () => {
        await expect(open({ ...mark(estimate), ...payer })).resolves.toEqual({
          isFree: false,
          fee: '5 TRX',
          offersRental: true,
          canConfirm: true,
        });
        await expect(confirm()).resolves.toEqual({
          orders: ['/api/v1/order/create'],
          price: '5',
        });
      });

      it.each([
        ['enough TRX', '5', true],
        ['too little TRX', '4.9', false],
      ])('follows the balance with %s', async (_name, balance, canConfirm) => {
        await expect(
          open({ ...mark(estimate), ...payer }, { balance }),
        ).resolves.toMatchObject({ canConfirm });
      });

      it.each([
        ['enough USDT and no TRX', '3', true],
        ['too little USDT', '2.9', false],
      ])(
        'follows the balance of a token rental with %s',
        async (_name, tokenBalance, canConfirm) => {
          await expect(
            open(
              { ...mark(tokenEstimate(tokenBalance)), ...payer },
              { balance: '0' },
            ),
          ).resolves.toEqual({
            isFree: false,
            fee: '3 USDT',
            offersRental: true,
            canConfirm,
          });
          await expect(confirm()).resolves.toEqual({
            orders: ['/api/v1/order/create'],
            price: '3',
          });
        },
      );
    });
  });
});

describe('sponsorable fee of an EVM send', () => {
  afterEach(() => {
    cleanup();
  });

  it.each<[string, Pick<IEstimate, 'payer'>]>([
    ['no payer', {}],
    ['the user as payer', { payer: 'user' }],
    ['megafuel as payer', { payer: 'megafuel' }],
  ])('stays free with %s', async (_name, payer) => {
    await expect(
      open(
        { ...sponsorable(evmEstimate), ...payer },
        { networkId: ethereum, balance: '0' },
      ),
    ).resolves.toMatchObject({
      isFree: true,
      offersRental: false,
      canConfirm: true,
    });
  });
});
