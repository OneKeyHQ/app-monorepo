/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { NormalScene } from '@onekeyhq/shared/src/logger/scopes/signatureRecord/scenes/normal';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type { ISignatureDeviceLookupResult } from '@onekeyhq/shared/types/signatureRecord';

import { SignatureConfirmTestIDs } from '../../SignatureConfirm/testIDs';
import { DAppConnectionTestIDs } from '../testIDs';

import SignMessageModal from './SignMessageModal';

type IFooterProps = {
  onConfirm: (close: () => void) => Promise<void>;
  confirmButtonProps: { disabled: boolean };
};
const mockFooter = jest.fn<void, [IFooterProps]>();
const mockResolve = jest.fn();
const mockSign = jest.fn<Promise<unknown>, [unknown]>();
const mockSave = jest.fn<Promise<void>, [unknown]>();
const mockGetDevice = jest.fn<
  Promise<ISignatureDeviceLookupResult>,
  [{ accountId: string }]
>();
type IMessageSignerLookupArgs = Parameters<NormalScene['messageSignerLookup']>;
const mockMessageSignerLookup = jest.fn<void, IMessageSignerLookupArgs>();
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
    SegmentControl: ({
      exposePressedState,
      value: selected,
      options,
      onChange,
    }: {
      exposePressedState?: boolean;
      value: string;
      options: { value: string; label: string }[];
      onChange: (value: string) => void;
    }) => (
      <>
        {options.map(({ value, label }) => (
          <button
            type="button"
            key={value}
            aria-pressed={exposePressedState ? value === selected : undefined}
            onClick={() => onChange(value)}
          >
            {label}
          </button>
        ))}
      </>
    ),
    Button,
    Empty: ({ buttonProps }: { buttonProps?: Parameters<typeof Button>[0] }) =>
      buttonProps ? (
        <Button {...buttonProps} testID={buttonProps.testID} />
      ) : null,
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
      getMessageSignerDevice: (params: { accountId: string }) =>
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
jest.mock('@onekeyhq/shared/src/logger/logger', () => {
  const { defaultLogger } = jest.requireActual<
    typeof import('@onekeyhq/shared/src/logger/logger')
  >('@onekeyhq/shared/src/logger/logger');
  return {
    defaultLogger: Object.create(defaultLogger, {
      signatureRecord: {
        value: {
          normal: {
            messageSignerLookup: (...args: IMessageSignerLookupArgs) =>
              mockMessageSignerLookup(...args),
          },
        },
      },
    }),
  };
});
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
jest.mock('@onekeyhq/shared/src/utils/messageUtils', () => {
  // jsdom lacks the UTF-8 encoder used by the Ethereum utilities on import.
  const { TextEncoder } =
    jest.requireActual<typeof import('node:util')>('node:util');
  Object.assign(globalThis, { TextEncoder });
  return {
    ...jest.requireActual<
      typeof import('@onekeyhq/shared/src/utils/messageUtils')
    >('@onekeyhq/shared/src/utils/messageUtils'),
    validateTypedSignMessageDataV3V4: jest.fn(),
  };
});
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
  expect(mockMessageSignerLookup).not.toHaveBeenCalled();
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
  const device = Promise.withResolvers<ISignatureDeviceLookupResult>();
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

  await act(async () =>
    device.resolve({ status: 'resolved', vendor: EHardwareVendor.trezor }),
  );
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

it('blocks approval when the parsed signing amount cannot be displayed', async () => {
  mockRequest = {
    ...softwareRequest,
    unsignedMessage: {
      type: EMessageTypesEth.TYPED_DATA_V4,
      message:
        '{"types":{"EIP712Domain":[],"Transfer":[{"name":"amount","type":"uint256"}]},"primaryType":"Transfer","domain":{},"message":{"amount":"5","amount":1e400}}',
    },
  };
  await act(async () => {
    render(<SignMessageModal />);
  });
  expect(footer().confirmButtonProps.disabled).toBe(true);
  expect(screen.queryByRole('textbox')).toBeNull();
  await act(async () => footer().onConfirm(jest.fn()));
  expect(mockSign).not.toHaveBeenCalled();
});

it('shows the external RPC amount unchanged in the summary and expanded message', async () => {
  const forwarded =
    '{"primaryType":"Claim","types":{"EIP712Domain":[],"Claim":[{"name":"amount","type":"uint256"}]},"domain":{},"message":{"amount":9007199254740993}}';
  const unsignedMessage = {
    ...softwareRequest.unsignedMessage,
    message: forwarded.replace('993', '992'),
    payload: ['0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', forwarded],
  };
  mockRequest = {
    ...softwareRequest,
    accountId: 'external--0',
    unsignedMessage,
  };
  await act(async () => {
    render(<SignMessageModal />);
  });
  expect(mockGetDevice).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByTestId(DAppConnectionTestIDs.SignMessageToggleRaw),
  );
  expect(
    screen
      .getAllByRole<HTMLTextAreaElement>('textbox')
      .map((field) => field.value),
  ).toEqual([forwarded, forwarded]);
  const rawButton = screen.getByRole('button', {
    name: 'raw_data__title',
    pressed: false,
  });
  fireEvent.click(rawButton);
  expect(rawButton.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getAllByRole<HTMLTextAreaElement>('textbox')[1].value).toBe(
    unsignedMessage.message,
  );
  fireEvent.click(
    screen.getByTestId(DAppConnectionTestIDs.SignMessageToggleRaw),
  );
  fireEvent.click(
    screen.getByTestId(DAppConnectionTestIDs.SignMessageToggleRaw),
  );
  expect(screen.getAllByRole<HTMLTextAreaElement>('textbox')[1].value).toBe(
    forwarded,
  );
});

it('resolves Keystone for non-domain V4 and keeps the forwarded amount in both views', async () => {
  const message =
    '{"primaryType":"Claim","types":{"EIP712Domain":[],"Claim":[{"name":"amount","type":"uint256"},{"name":"proof","type":"Proof"}],"Proof":[]},"domain":{},"message":{"amount":9007199254740993,"proof":null}}';
  mockRequest = {
    ...domainOnlyRequest,
    unsignedMessage: { ...domainOnlyRequest.unsignedMessage, message },
  };
  mockGetDevice.mockResolvedValueOnce({
    status: 'resolved',
    vendor: EHardwareVendor.keystone,
  });
  await act(async () => {
    render(<SignMessageModal />);
  });
  expect(mockGetDevice).toHaveBeenCalledWith({
    accountId: domainOnlyRequest.accountId,
  });
  fireEvent.click(
    screen.getByTestId(DAppConnectionTestIDs.SignMessageToggleRaw),
  );
  expect(
    screen
      .getAllByRole<HTMLTextAreaElement>('textbox')
      .map((field) => field.value),
  ).toEqual([message, message]);
});

it('shows the same effective Keystone integer in the summary and full message after cleanup', async () => {
  const message =
    '{"types":{"EIP712Domain":[{"name":"amount","type":"uint256"}]},"primaryType":"EIP712Domain","domain":{"amount":9007199254740993},"message":{}}';
  mockRequest = {
    ...domainOnlyRequest,
    unsignedMessage: { ...domainOnlyRequest.unsignedMessage, message },
  };
  mockGetDevice.mockResolvedValueOnce({
    status: 'resolved',
    vendor: EHardwareVendor.keystone,
  });
  await act(async () => {
    render(<SignMessageModal />);
  });
  fireEvent.click(
    screen.getByTestId(DAppConnectionTestIDs.SignMessageToggleRaw),
  );
  const fields = screen.getAllByRole<HTMLTextAreaElement>('textbox');
  expect(fields).toHaveLength(2);
  for (const field of fields) {
    expect(field.value).toContain('9007199254740992');
    expect(field.value).not.toContain('9007199254740993');
  }
});

it.each([EHardwareVendor.keystone, EHardwareVendor.trezor])(
  'waits for %s before displaying an object-valued domain',
  async (vendor) => {
    mockRequest = {
      ...domainOnlyRequest,
      unsignedMessage: {
        ...domainOnlyRequest.unsignedMessage,
        message: JSON.parse(
          domainOnlyRequest.unsignedMessage.message,
        ) as string,
      },
    };
    const device = Promise.withResolvers<ISignatureDeviceLookupResult>();
    mockGetDevice.mockReturnValueOnce(device.promise);
    await act(async () => {
      render(<SignMessageModal />);
    });
    expect(mockGetDevice).toHaveBeenCalledWith({
      accountId: domainOnlyRequest.accountId,
    });
    expect(footer().confirmButtonProps.disabled).toBe(true);
    await act(async () => device.resolve({ status: 'resolved', vendor }));
    expect(readSummary()).toEqual({ name: 'Signed domain' });
    expect(footer().confirmButtonProps.disabled).toBe(false);
  },
);

it.each(['resolved', 'pending'])(
  'waits for the switched account when the previous lookup was %s',
  async (status) => {
    mockRequest = domainOnlyRequest;
    const trezor = Promise.withResolvers<ISignatureDeviceLookupResult>();
    const oneKey = Promise.withResolvers<ISignatureDeviceLookupResult>();
    mockGetDevice
      .mockReturnValueOnce(trezor.promise)
      .mockReturnValueOnce(oneKey.promise);
    const { rerender } = render(<SignMessageModal />);
    const resolveTrezor = () =>
      act(async () =>
        trezor.resolve({ status: 'resolved', vendor: EHardwareVendor.trezor }),
      );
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

    await act(async () =>
      oneKey.resolve({ status: 'resolved', vendor: EHardwareVendor.onekey }),
    );
    expect(footer().confirmButtonProps.disabled).toBe(false);
    expect(readSummary()).toEqual({
      domain: { name: 'Signed domain' },
      message: { name: 'Decoy' },
    });
  },
);

it.each(['missing_device', 'read_failed', 'request_failed'] as const)(
  'keeps confirmation disabled for %s and retries',
  async (failure) => {
    mockRequest = domainOnlyRequest;
    if (failure === 'request_failed') {
      mockGetDevice.mockRejectedValueOnce(
        new Error('synthetic private lookup details'),
      );
    } else {
      mockGetDevice.mockResolvedValueOnce({ status: failure });
    }
    mockGetDevice.mockResolvedValueOnce({
      status: 'resolved',
      vendor: EHardwareVendor.trezor,
    });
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
    expect(mockMessageSignerLookup.mock.calls).toEqual([
      ['initial', failure],
      ['retry', 'resolved'],
    ]);
    expect(footer().confirmButtonProps.disabled).toBe(false);
    expect(readSummary()).toEqual({ name: 'Signed domain' });
  },
);
