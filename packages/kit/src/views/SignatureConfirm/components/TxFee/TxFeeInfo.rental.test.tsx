/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/SignatureConfirm/components/TxFee/TxFeeInfo.rental.test.tsx

The fee, the energy rental and the confirm button of the page, over its real
state and the TRON vault: what the page offers is what the send orders.
*/
import type { PropsWithChildren, ReactNode } from 'react';

import { act, cleanup, render, screen } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { withSignatureConfirmProvider } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import VaultTron from '@onekeyhq/kit-bg/src/vaults/impls/tron/Vault';
import type { IPreActionsBeforeSendingParams } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IEstimateGasResp,
  IFeesInfoUnit,
} from '@onekeyhq/shared/types/fee';

import { TxConfirmState } from '../../pages/TxConfirm/TxConfirmState';
import TxConfirmActions from '../SignatureConfirmActions/TxConfirmActions';
import ResourceRental from '../SignatureConfirmExtraInfo/ExtraInfoTron/ResourceRental';

import TxFeeInfo from './TxFeeInfo';

type IFooterActions = { onConfirm: () => Promise<void> };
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
const networkId = 'tron--0x2b6653dc';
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
const sponsored = {
  ...estimate,
  megafuelEligible: { sponsorable: true, sponsorName: 'OneKey' },
};

const Page = withSignatureConfirmProvider(() => (
  <TxConfirmState unsignedTxs={unsignedTxs}>
    <TxFeeInfo accountId={accountId} networkId={networkId} />
    <ResourceRental />
    <TxConfirmActions
      accountId={accountId}
      networkId={networkId}
      securityCheckConfirmation="none"
      securityCheckAcknowledgementKey="tx-1"
    />
  </TxConfirmState>
));

// Opens the page on an estimate, confirms, and returns what was ordered
async function confirmWith(response: IEstimate) {
  // The order is as far as a rental gets here
  const order = jest.fn(async (_params: { body: { url: string } }) => {
    throw new OneKeyLocalError('no order');
  });
  const vault = Object.assign(Object.create(VaultTron.prototype) as VaultTron, {
    accountId,
    networkId,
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
  mockEstimateFee.mockResolvedValue(response);

  render(<Page />);
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  });
  const page = {
    isFree: screen.queryByText(/zero_network_fee/) !== null,
    offersRental: screen.queryByText(/energy_rental_title/) !== null,
  };
  await act(async () => {
    await mockFooter?.onConfirm().catch(() => undefined);
  });
  expect(mockPreActions).toHaveBeenCalledTimes(1);
  return { ...page, orders: order.mock.calls.map(([{ body }]) => body.url) };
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

  it.each<[string, IEstimate]>([
    ['no payer', sponsored],
    ['the user as payer', { ...sponsored, payer: 'user' }],
    ['megafuel as payer', { ...sponsored, payer: 'megafuel' }],
  ])(
    'orders nothing for a sponsorable fee with %s',
    async (_name, response) => {
      await expect(confirmWith(response)).resolves.toEqual({
        isFree: true,
        offersRental: false,
        orders: [],
      });
      // and the send goes on without it
      expect(mockSend).toHaveBeenCalledTimes(1);
    },
  );

  it.each<[string, IEstimate]>([
    ['no payer', estimate],
    ['the user as payer', { ...estimate, payer: 'user' }],
  ])('orders the rental it offers with %s', async (_name, response) => {
    await expect(confirmWith(response)).resolves.toEqual({
      isFree: false,
      offersRental: true,
      orders: ['/api/v1/order/create'],
    });
  });
});
