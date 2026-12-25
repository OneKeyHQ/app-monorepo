/** @jest-environment jsdom */
import { render, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import SendConfirmFromDApp from './SendConfirmFromDApp';

const mockDappUse = jest.fn<void, [unknown]>();
const mockDispatch = jest.fn();
const mockNavigation = { dispatch: mockDispatch };
const mockApprove = { reject: jest.fn() };
const mockQuery = {
  $sourceInfo: {
    id: 1,
    origin: 'https://site.example',
    hostname: 'site.example',
  },
  encodedTx: {},
  accountId: "hd-1--m/44'/60'/0'/0/0",
  networkId: 'evm--1',
};

jest.mock('@react-navigation/native', () => ({
  StackActions: {
    replace: (name: string, params: object) => ({ payload: { name, params } }),
  },
  useNavigation: () => mockNavigation,
}));
jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: () => ({ remove: jest.fn() }),
  },
}));
jest.mock('@onekeyhq/components', () => ({
  Page: Object.assign(() => null, { Header: () => null, Body: () => null }),
  Spinner: () => null,
  Stack: () => null,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: { getVaultSettings: () => Promise.resolve({}) },
    serviceSend: {
      prepareSendConfirmUnsignedTx: () => Promise.resolve({ encodedTx: {} }),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useDappApproveAction', () => ({
  __esModule: true,
  default: () => mockApprove,
}));
jest.mock('@onekeyhq/kit/src/hooks/useDappQuery', () => ({
  __esModule: true,
  default: () => mockQuery,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  getDevSettingsNewConfirmLayout: () => false,
  useDevSettingsPersistAtom: () => [{}],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    discovery: { dapp: { dappUse: (params: unknown) => mockDappUse(params) } },
  },
}));
jest.mock(
  '../../../SignatureConfirm/components/SignatureConfirmPage/SignatureConfirmOpeningPage',
  () => ({ SignatureConfirmOpeningPage: () => null }),
);

it('reports the result of a transaction with the name of its error', async () => {
  jest.spyOn(console, 'log').mockImplementation();
  render(<SendConfirmFromDApp />);
  await waitFor(() => expect(mockDispatch).toHaveBeenCalledTimes(1));
  const { params } = (
    mockDispatch.mock.calls as {
      payload: {
        params: {
          onSuccess: (result: unknown) => Promise<void>;
          onFail: (error: Error) => Promise<void>;
        };
      };
    }[][]
  )[0][0].payload;

  await params.onFail(new OneKeyLocalError('ERROR-TEXT'));
  await params.onSuccess([]);

  const report = {
    dappName: 'site.example',
    dappDomain: 'https://site.example',
    action: 'SendTxn',
    network: 'evm--1',
  };
  expect(mockDappUse.mock.calls).toEqual([
    [{ ...report, failReason: 'OneKeyLocalError:-99999:onekey_error' }],
    [{ ...report, failReason: undefined }],
  ]);
});
