/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, render } from '@testing-library/react';

import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import SignMessageModal from './SignMessageModal';

const mockConfirm = jest.fn<void, [(close: () => void) => Promise<void>]>();
const mockResolve = jest.fn();
const mockSign = jest.fn<Promise<unknown>, [unknown]>();
const mockSave = jest.fn<Promise<void>, [unknown]>();
const mockRequest = {
  networkId: 'evm--1',
  accountId: 'hd-1--0',
  unsignedMessage: {
    type: EMessageTypesEth.TYPED_DATA_V4,
    message: '{"message":{"value1":"1"}}',
  },
  $sourceInfo: { id: 'test', origin: 'https://example.test' },
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const { Fragment } = jest.requireActual<typeof import('react')>('react');
  return {
    Page: { Header: () => null, Body: Fragment, Footer: Fragment },
    Divider: () => null,
    SizableText: Fragment,
    YGroup: Fragment,
    YStack: Fragment,
  };
});
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorTrigger/AccountSelectorTriggerDApp',
  () => ({}),
);
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSend: {
      signMessageWithHistory: (params: unknown) => mockSign(params),
    },
    serviceSignature: {
      addItemFromSignMessage: (params: unknown) => mockSave(params),
    },
  },
}));
jest.mock('../../../hooks/useDappApproveAction', () => ({
  __esModule: true,
  default: () => ({ resolve: mockResolve, reject: jest.fn() }),
}));
jest.mock('../../../hooks/useDappQuery', () => ({
  __esModule: true,
  default: () => mockRequest,
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: { name: 'Ethereum', impl: 'evm' } }),
}));
jest.mock('@onekeyhq/shared/src/utils/messageUtils', () => ({
  validateTypedSignMessageDataV3V4: jest.fn(),
}));
jest.mock(
  '../../SignatureConfirm/components/SignatureConfirmExtraInfo',
  () => ({
    MessageConfirmExtraInfo: () => null,
  }),
);
jest.mock('../components/DAppAccountList', () => ({
  DAppAccountListStandAloneItem: () => null,
}));
jest.mock('../components/DAppRequestContent', () => ({
  DAppSignMessageContent: () => null,
}));
jest.mock('../components/DAppRequestLayout', () => ({
  DAppRequestLayout: ({ children }: PropsWithChildren) => <>{children}</>,
  DAppRequestFooter: ({
    onConfirm,
  }: {
    onConfirm: (close: () => void) => Promise<void>;
  }) => {
    mockConfirm(onConfirm);
    return null;
  },
}));
jest.mock('../hooks/useRiskDetection', () => ({
  useRiskDetection: () => ({ continueOperate: true }),
}));
jest.mock('./DappOpenModalPage', () => ({
  __esModule: true,
  default: ({ children }: PropsWithChildren) => <>{children}</>,
}));

it('resolves the legacy confirmation with the signature and saves the signing context', async () => {
  const {
    accountId,
    networkId,
    unsignedMessage,
    $sourceInfo: sourceInfo,
  } = mockRequest;
  const history = {
    message: unsignedMessage.message,
    signingContext: {
      method: unsignedMessage.type,
      spaceSwapSignedMessage: '{"message":{"value1":"1","value":"1"}}',
    },
  };
  mockSign.mockResolvedValue({ signature: '0xsigned', history });
  render(<SignMessageModal />);
  const [confirm] = mockConfirm.mock.calls[0];
  await act(async () => confirm(jest.fn()));

  expect(mockSign).toHaveBeenCalledWith({
    accountId,
    networkId,
    unsignedMessage,
  });
  expect(mockResolve).toHaveBeenCalledWith({ result: '0xsigned' });
  expect(mockSave).toHaveBeenCalledWith({
    accountId,
    networkId,
    sourceInfo,
    ...history,
  });
});
