/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { SignatureConfirmTestIDs } from '../../SignatureConfirm/testIDs';
import { DAppConnectionTestIDs } from '../testIDs';

import SignMessageModal from './SignMessageModal';

type IFooterProps = {
  onConfirm: (close: () => void) => Promise<void>;
  confirmButtonProps: { disabled: boolean };
};
type IDeviceVendor = { vendor?: EHardwareVendor } | null;

const mockFooter = jest.fn<void, [IFooterProps]>();
const mockResolve = jest.fn();
const mockSign = jest.fn<Promise<unknown>, [unknown]>();
const mockSave = jest.fn<Promise<void>, [unknown]>();
const mockGetDevice = jest.fn<
  Promise<IDeviceVendor>,
  [{ accountId: string }]
>();
const softwareRequest = {
  networkId: 'evm--1',
  accountId: 'hd-1--0',
  unsignedMessage: {
    type: EMessageTypesEth.TYPED_DATA_V4,
    message: '{"message":{"value":"1","extra":"2"}}',
  },
  $sourceInfo: { id: 'test', origin: 'https://example.test' },
};
let mockRequest = softwareRequest;

const domainOnlyRequest = {
  networkId: 'evm--12345',
  accountId: 'hw-1--0',
  unsignedMessage: {
    type: EMessageTypesEth.TYPED_DATA_V4,
    message: JSON.stringify({
      types: { EIP712Domain: [{ name: 'name', type: 'string' }] },
      primaryType: 'EIP712Domain',
      domain: { name: 'Signed domain' },
      message: { name: 'Decoy' },
    }),
  },
  $sourceInfo: softwareRequest.$sourceInfo,
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const { Fragment, useMemo } =
    jest.requireActual<typeof import('react')>('react');
  const Button = ({
    children,
    onPress,
    testID,
  }: PropsWithChildren<{ onPress: () => void; testID: string }>) => (
    <button type="button" onClick={onPress} data-testid={testID}>
      {children}
    </button>
  );
  return {
    Page: { Header: () => null, Body: Fragment, Footer: Fragment },
    Badge: () => null,
    Button,
    Empty: ({ buttonProps }: { buttonProps: Parameters<typeof Button>[0] }) => (
      <Button {...buttonProps} testID={buttonProps.testID} />
    ),
    TextAreaInput: ({ value }: { value: string }) => (
      <textarea readOnly value={value} />
    ),
    Divider: () => null,
    SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
    YGroup: Fragment,
    XStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
    YStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: () =>
      useMemo(() => ({ resolve: jest.fn(), reset: jest.fn() }), []),
    useNetInfo: () => ({}),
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
    serviceAccount: {
      getAccountDeviceSafe: (params: { accountId: string }) =>
        mockGetDevice(params),
    },
    serviceNetwork: {
      getNetwork: jest
        .fn()
        .mockResolvedValue({ name: 'Ethereum', impl: 'evm' }),
    },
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
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/shared/src/utils/messageUtils', () => ({
  isEvmSoftwareMessageSigner: () => false,
  prepareEvmSoftwareMessageForConfirmation: ({
    unsignedMessage,
  }: {
    unsignedMessage: typeof mockRequest.unsignedMessage;
  }) => unsignedMessage,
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
jest.mock('../components/DAppRequestContent', () =>
  jest.requireActual<
    typeof import('../components/DAppRequestContent/DAppSignMessageContent')
  >('../components/DAppRequestContent/DAppSignMessageContent'),
);
jest.mock('../../SignatureConfirm/components/SignatureConfirmLoading', () => ({
  SignatureConfirmLoading: () => null,
}));
jest.mock('../components/DAppRequestLayout', () => ({
  DAppRequestLayout: ({ children }: PropsWithChildren) => <>{children}</>,
  DAppRequestFooter: (props: IFooterProps) => {
    mockFooter(props);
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

beforeEach(() => {
  jest.clearAllMocks();
  mockGetDevice.mockReset();
  mockRequest = softwareRequest;
});

const footer = () => mockFooter.mock.lastCall![0];
const readSummary = (): unknown =>
  JSON.parse((screen.getByRole('textbox') as HTMLTextAreaElement).value);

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
      signedPayload: '{"message":{"value":"1"}}',
    },
  };
  mockSign.mockResolvedValue({ signature: '0xsigned', history });
  await act(async () => {
    render(<SignMessageModal />);
  });
  await act(async () => footer().onConfirm(jest.fn()));

  expect(mockSign).toHaveBeenCalledWith({
    accountId,
    networkId,
    unsignedMessage,
  });
  expect(mockResolve).toHaveBeenCalledWith({ result: '0xsigned' });
  expect(mockGetDevice).not.toHaveBeenCalled();
  expect(mockSave).toHaveBeenCalledWith({
    accountId,
    networkId,
    sourceInfo,
    ...history,
  });
});

it('does not save history or resolve the dApp if typed-data signing fails', async () => {
  const error = new Error('missing value for field value');
  mockSign.mockRejectedValueOnce(error);
  await act(async () => {
    render(<SignMessageModal />);
  });
  await act(async () => {
    await expect(footer().onConfirm(jest.fn())).rejects.toBe(error);
  });

  expect(mockSign).toHaveBeenCalledTimes(1);
  expect(mockResolve).not.toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
});

it('waits for the device and shows the signed Trezor domain and the full request', async () => {
  mockRequest = domainOnlyRequest;
  const device = Promise.withResolvers<IDeviceVendor>();
  mockGetDevice.mockReturnValueOnce(device.promise);
  await act(async () => {
    render(<SignMessageModal />);
  });

  expect(mockGetDevice).toHaveBeenCalledWith({
    accountId: domainOnlyRequest.accountId,
  });
  expect(footer().confirmButtonProps.disabled).toBe(true);
  expect(screen.queryByRole('textbox')).toBeNull();
  await act(async () => footer().onConfirm(jest.fn()));
  expect(mockSign).not.toHaveBeenCalled();

  await act(async () => device.resolve({ vendor: EHardwareVendor.trezor }));
  expect(footer().confirmButtonProps.disabled).toBe(false);
  expect(readSummary()).toEqual({ name: 'Signed domain' });
  fireEvent.click(
    screen.getByTestId(DAppConnectionTestIDs.SignMessageToggleRaw),
  );
  const [, raw] = screen.getAllByRole<HTMLTextAreaElement>('textbox');
  expect(JSON.parse(raw.value)).toEqual(
    JSON.parse(domainOnlyRequest.unsignedMessage.message),
  );
  mockSign.mockResolvedValueOnce({ signature: '0xsigned', history: {} });
  await act(async () => footer().onConfirm(jest.fn()));
  expect(mockSign).toHaveBeenCalledWith({
    accountId: domainOnlyRequest.accountId,
    networkId: domainOnlyRequest.networkId,
    unsignedMessage: domainOnlyRequest.unsignedMessage,
  });
});

it.each(['resolved', 'pending'])(
  'waits for the switched account when the previous lookup was %s',
  async (status) => {
    mockRequest = domainOnlyRequest;
    const trezor = Promise.withResolvers<IDeviceVendor>();
    const oneKey = Promise.withResolvers<IDeviceVendor>();
    mockGetDevice
      .mockReturnValueOnce(trezor.promise)
      .mockReturnValueOnce(oneKey.promise);
    const { rerender } = render(<SignMessageModal />);
    const resolveTrezor = () =>
      act(async () => trezor.resolve({ vendor: EHardwareVendor.trezor }));
    if (status === 'resolved') {
      await resolveTrezor();
      expect(readSummary()).toEqual({ name: 'Signed domain' });
    }
    mockRequest = { ...domainOnlyRequest, accountId: 'hw-2--0' };
    rerender(<SignMessageModal />);
    if (status === 'pending') {
      await resolveTrezor();
    }
    expect(mockGetDevice).toHaveBeenLastCalledWith({ accountId: 'hw-2--0' });
    expect(footer().confirmButtonProps.disabled).toBe(true);
    expect(screen.queryByRole('textbox')).toBeNull();

    // Older OneKey device records need not contain a vendor.
    await act(async () => oneKey.resolve({}));
    expect(footer().confirmButtonProps.disabled).toBe(false);
    expect(readSummary()).toEqual({ name: 'Decoy' });
  },
);

it.each(['missing device', 'lookup rejection'])(
  'keeps confirmation disabled for %s and retries',
  async (failure) => {
    mockRequest = domainOnlyRequest;
    if (failure === 'missing device') {
      mockGetDevice.mockResolvedValueOnce(null);
    } else {
      mockGetDevice.mockRejectedValueOnce(new Error('Device lookup failed'));
    }
    mockGetDevice.mockResolvedValueOnce({ vendor: EHardwareVendor.trezor });
    await act(async () => {
      render(<SignMessageModal />);
    });

    expect(footer().confirmButtonProps.disabled).toBe(true);
    expect(screen.queryByRole('textbox')).toBeNull();
    await act(async () => footer().onConfirm(jest.fn()));
    expect(mockSign).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(
        screen.getByTestId(SignatureConfirmTestIDs.MessageSignerRetry),
      );
    });
    expect(mockGetDevice).toHaveBeenCalledTimes(2);
    expect(footer().confirmButtonProps.disabled).toBe(false);
    expect(readSummary()).toEqual({ name: 'Signed domain' });
  },
);
