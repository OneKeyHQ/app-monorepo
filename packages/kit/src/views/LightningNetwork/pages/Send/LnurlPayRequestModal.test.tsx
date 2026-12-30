/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import enCatalog from '@onekeyhq/shared/src/locale/json/en_US.json';

import LnurlPayRequestModal from './LnurlPayRequestModal';

type IConfirm = (close?: (extra?: { flag?: string }) => void) => Promise<void>;
type INormalizeParams = {
  transfersInfo: { to?: string; lnurlPaymentInfo?: { pr: string } }[];
};

const messages: Record<string, string> = enCatalog;
const invalidInvoiceMessage =
  messages['dapp_connect.msg_invalid_lightning_payment_request'];

const mockRouteParams: { current: Record<string, unknown> } = { current: {} };
const mockFooter: { onConfirm?: IConfirm } = {};
const mockFetchLnurlPayRequestResult = jest.fn<
  Promise<{ pr: string }>,
  [unknown]
>();
const mockVerifyInvoice = jest.fn<Promise<boolean>, [unknown]>();
const mockNormalizeTxConfirm = jest.fn<Promise<void>, [INormalizeParams]>();
// Mirrors the hook outside the extension's standalone window: rejecting closes the page only when handed a close.
const mockDappReject = jest.fn<void, [{ close?: () => void }?]>();
const mockClose = jest.fn();
const mockDappResolve = jest.fn();

const lnurlDetails = {
  callback: 'https://pay.example/callback',
  minSendable: 1000,
  maxSendable: 100_000_000,
  domain: 'pay.example',
  metadata: '[["text/plain","coffee"]]',
  tag: 'payRequest',
  url: 'https://pay.example/lnurl',
};
const requestParams = {
  accountId: "hd-1--m/44'/81297820149147'/0'",
  networkId: 'lightning--0',
  lnurlDetails,
  transfersInfo: [{ to: 'satoshi@pay.example', amount: '0' }],
};
const callbackResponse = { pr: 'lnbc-invoice-from-callback' };

jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: mockRouteParams.current }),
}));
// The components mapper sends the deep useForm import to this same mock.
jest.mock('@onekeyhq/components', () => {
  const { createElement, Fragment } =
    jest.requireActual<typeof import('react')>('react');
  const passThrough = ({ children }: { children?: ReactNode }) =>
    createElement(Fragment, {}, children);
  return {
    Page: { Header: () => null, Body: passThrough, Footer: passThrough },
    Toast: { error: jest.fn() },
    useForm: () => ({
      trigger: async () => true,
      getValues: () => ({ amount: '10', comment: '' }),
      watch: () => '10',
    }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceLightning: {
      fetchLnurlPayRequestResult: (params: unknown) =>
        mockFetchLnurlPayRequestResult(params),
      verifyInvoice: (params: unknown) => mockVerifyInvoice(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useDappApproveAction', () => ({
  __esModule: true,
  default: () => ({ reject: mockDappReject, resolve: mockDappResolve }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useDappQuery', () => ({
  __esModule: true,
  default: () => ({ $sourceInfo: { id: 'request-1' }, ...requestParams }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({
    normalizeTxConfirm: (params: INormalizeParams) =>
      mockNormalizeTxConfirm(params),
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/DAppConnection/pages/DappOpenModalPage',
  () => ({
    __esModule: true,
    default: ({ children }: { children?: ReactNode }) => children,
  }),
);
jest.mock('../../../DAppConnection/components/DAppAccountList', () => ({
  DAppAccountListStandAloneItem: () => null,
  DAppAccountListStandAloneItemReadonly: () => null,
}));
jest.mock('../../../DAppConnection/components/DAppRequestLayout', () => ({
  DAppRequestLayout: ({ children }: { children?: ReactNode }) => children,
  DAppRequestFooter: ({ onConfirm }: { onConfirm: IConfirm }) => {
    mockFooter.onConfirm = onConfirm;
    return null;
  },
}));
jest.mock('../../../DAppConnection/hooks/useRiskDetection', () => ({
  useRiskDetection: () => ({
    showContinueOperate: false,
    continueOperate: true,
    setContinueOperate: () => undefined,
    riskLevel: 'security',
    urlSecurityInfo: undefined,
  }),
}));
jest.mock('../../components/LNSendPaymentForm', () => ({
  __esModule: true,
  default: () => null,
}));

function renderModal(routeParams: Record<string, unknown> = {}) {
  mockRouteParams.current = routeParams;
  render(
    <IntlProvider locale="en-US" messages={messages}>
      <LnurlPayRequestModal />
    </IntlProvider>,
  );
}

async function confirm() {
  let error: unknown;
  await act(async () => {
    try {
      await mockFooter.onConfirm?.(mockClose);
    } catch (e) {
      error = e;
    }
  });
  return error as Error | undefined;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFooter.onConfirm = undefined;
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  mockFetchLnurlPayRequestResult.mockResolvedValue(callbackResponse);
  mockVerifyInvoice.mockResolvedValue(true);
  mockNormalizeTxConfirm.mockResolvedValue(undefined);
  mockDappReject.mockImplementation((options) => options?.close?.());
});
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

test('a callback invoice that passes verification opens the confirmation with that invoice', async () => {
  renderModal();
  const error = await confirm();

  expect(error).toBeUndefined();
  expect(mockVerifyInvoice).toHaveBeenCalledWith({
    paymentInfo: callbackResponse,
    metadata: lnurlDetails.metadata,
    // 10 sats entered by the user, verified in millisatoshis.
    amount: 10_000,
    networkId: requestParams.networkId,
    accountId: requestParams.accountId,
  });
  expect(mockNormalizeTxConfirm).toHaveBeenCalledTimes(1);
  const [{ transfersInfo }] = mockNormalizeTxConfirm.mock.calls[0];
  expect(transfersInfo[0].to).toBe(callbackResponse.pr);
  expect(transfersInfo[0].lnurlPaymentInfo).toEqual(callbackResponse);
  expect(mockDappReject).not.toHaveBeenCalled();
  expect(mockClose).not.toHaveBeenCalled();
});

test('a site pay request whose callback invoice fails verification is rejected before confirmation', async () => {
  mockVerifyInvoice.mockResolvedValue(false);
  renderModal();
  const error = await confirm();

  expect(mockNormalizeTxConfirm).not.toHaveBeenCalled();
  expect(mockDappReject).toHaveBeenCalledTimes(1);
  expect(mockDappResolve).not.toHaveBeenCalled();
  expect(error?.message).toBe(invalidInvoiceMessage);
});

test('a site pay request rejected for a failed verification closes its form, since the site can no longer be answered', async () => {
  mockVerifyInvoice.mockResolvedValue(false);
  renderModal();
  await confirm();

  expect(mockDappReject).toHaveBeenCalledTimes(1);
  expect(mockClose).toHaveBeenCalledTimes(1);
});

test('a site pay request rejected for a failed callback closes its form before any verification', async () => {
  mockFetchLnurlPayRequestResult.mockRejectedValue(
    new Error('Synthetic callback failure'),
  );
  renderModal();
  const error = await confirm();

  expect(mockVerifyInvoice).not.toHaveBeenCalled();
  expect(mockNormalizeTxConfirm).not.toHaveBeenCalled();
  expect(mockDappReject).toHaveBeenCalledTimes(1);
  expect(mockClose).toHaveBeenCalledTimes(1);
  expect(error?.message).toBe('Synthetic callback failure');
});

test('a wallet send whose callback invoice fails verification never reaches confirmation', async () => {
  mockVerifyInvoice.mockResolvedValue(false);
  renderModal({ ...requestParams, isSendFlow: true });
  const error = await confirm();

  expect(mockNormalizeTxConfirm).not.toHaveBeenCalled();
  expect(error?.message).toBe(invalidInvoiceMessage);
  // The wallet's own form stays open so the user can retry.
  expect(mockClose).not.toHaveBeenCalled();
});

test('a wallet send whose callback fails keeps its form open for a retry', async () => {
  mockFetchLnurlPayRequestResult.mockRejectedValue(
    new Error('Synthetic callback failure'),
  );
  renderModal({ ...requestParams, isSendFlow: true });
  const error = await confirm();

  expect(mockNormalizeTxConfirm).not.toHaveBeenCalled();
  expect(mockClose).not.toHaveBeenCalled();
  expect(error?.message).toBe('Synthetic callback failure');
});

test('a verification that throws is rejected before confirmation', async () => {
  mockVerifyInvoice.mockRejectedValue(new Error('Synthetic decode failure'));
  renderModal();
  const error = await confirm();

  expect(mockNormalizeTxConfirm).not.toHaveBeenCalled();
  expect(mockDappReject).toHaveBeenCalledTimes(1);
  expect(error?.message).toBe('Synthetic decode failure');
});
