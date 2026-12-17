/** @jest-environment jsdom */

import type { PropsWithChildren, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { showSignTextDetailDialog } from './SignTextDetailDialog';

const mockShow = jest.fn<void, [{ renderContent: ReactNode }]>();
const mockCopyText = jest.fn<void, [string]>();

jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Badge: Container,
    Dialog: {
      show: (props: { renderContent: ReactNode }) => mockShow(props),
    },
    Divider: Container,
    IconButton: ({
      onPress,
      testID,
    }: {
      onPress: () => void;
      testID: string;
    }) => (
      <button
        type="button"
        aria-label={testID}
        data-testid={testID}
        onClick={onPress}
      />
    ),
    ScrollView: Container,
    SegmentControl: ({
      exposePressedState,
      value: selected,
      onChange,
      options,
    }: {
      onChange: (value: string) => void;
      exposePressedState?: boolean;
      value: string;
      options: { value: string; label: string }[];
    }) => (
      <>
        {options.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={exposePressedState ? value === selected : undefined}
            onClick={() => onChange(value)}
          >
            {value === 'raw' ? 'Raw Data' : label}
          </button>
        ))}
      </>
    ),
    SizableText: Container,
    XStack: Container,
    YStack: Container,
    useClipboard: () => ({ copyText: mockCopyText }),
  };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));

it('renders and copies the original signed text from Raw Data', () => {
  const source = '  {\r\n\t"id":9007199254740993, "limit":1e400\r\n}\n';
  const item = {
    title: 'example.com',
    networkId: 'evm--1',
    address: '0x1234567890abcdef1234567890abcdef12345678',
    createdAt: 1_700_000_000_000,
    contentType: 'json',
    message: source,
  } as ISignedMessage;
  showSignTextDetailDialog(item);
  render(mockShow.mock.calls[0][0].renderContent);

  expect(screen.getByText('9007199254740993')).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'settings.sign_text' }),
  ).toBeNull();
  const rawButton = screen.getByRole('button', {
    name: 'Raw Data',
    pressed: false,
  });
  fireEvent.click(rawButton);
  expect(rawButton.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(source, { normalizer: (text) => text })).toBeTruthy();
  fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
  expect(mockCopyText).toHaveBeenCalledWith(source);
});

it('shows sibling business fields and exact non-allowance values in the default Overview', () => {
  mockShow.mockClear();
  const tokenId = '1461501637330902918203684832716283019655932542975';
  const item = {
    title: 'example.com',
    networkId: 'evm--1',
    address: '0x1234567890abcdef1234567890abcdef12345678',
    createdAt: 1_700_000_000_000,
    contentType: 'json',
    message: `{"message":{"tokenId":${tokenId}},"nonce":19}`,
  } as ISignedMessage;
  showSignTextDetailDialog(item);
  render(mockShow.mock.calls[0][0].renderContent);

  expect(screen.getByText('tokenId')).toBeTruthy();
  expect(screen.getByText(tokenId)).toBeTruthy();
  expect(screen.getByText('nonce')).toBeTruthy();
  expect(screen.getByText('19')).toBeTruthy();
});

it.each([
  [EMessageTypesEth.TYPED_DATA_V3, false],
  [EMessageTypesEth.TYPED_DATA_V4, false],
  [EMessageTypesEth.PERSONAL_SIGN, true],
] as const)(
  'shows the fields signed by %s and keeps all content in Raw Data',
  (method, showsAllFields) => {
    mockShow.mockClear();
    const source = JSON.stringify({
      primaryType: 'Envelope',
      types: {
        EIP712Domain: [],
        Envelope: [{ name: 'items', type: 'Item[1][]' }],
        Item: [{ name: 'recipient', type: 'address' }],
      },
      domain: { domainSpoof: 'omitted' },
      message: {
        items: [
          [
            {
              recipient: '0x1234567890abcdef1234567890abcdef12345678',
              nestedSpoof: 'omitted',
            },
          ],
        ],
        amount: '12345',
      },
      topLevelSpoof: 'omitted',
    });
    showSignTextDetailDialog({
      title: 'example.com',
      networkId: 'evm--1',
      address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      createdAt: 1_700_000_000_000,
      contentType: 'json',
      message: source,
      signingContext: method ? { method } : undefined,
      network: { impl: 'evm' },
    } as ISignedMessage);
    expect(mockShow).toHaveBeenCalledWith(
      expect.objectContaining({
        boundedSheetLayout: true,
        fixedHeaderFooterHeight: 'auto',
        showFooter: false,
      }),
    );
    render(mockShow.mock.calls[0][0].renderContent);

    expect(screen.getAllByText('Envelope').length).toBeGreaterThan(0);
    expect(screen.getAllByText('recipient')).toHaveLength(
      showsAllFields ? 2 : 1,
    );
    expect(screen.getByText('0x1234…5678')).toBeTruthy();
    if (showsAllFields) {
      expect(screen.getByText('amount')).toBeTruthy();
      expect(screen.getByText('12345')).toBeTruthy();
      expect(screen.getAllByText(/Spoof/)).toHaveLength(3);
    } else {
      expect(screen.queryByText('amount')).toBeNull();
      expect(screen.queryByText(/Spoof/)).toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Raw Data' }));
    expect(
      screen.getByText(source, { normalizer: (text) => text }),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
    expect(mockCopyText).toHaveBeenLastCalledWith(source);
  },
);

it('can display and copy oversized JSON without mounting structured rows', () => {
  mockShow.mockClear();
  const source = JSON.stringify({ rows: Array<number>(520).fill(123) });
  showSignTextDetailDialog({
    title: 'example.com',
    networkId: 'evm--1',
    address: '0x1234567890abcdef1234567890abcdef12345678',
    createdAt: 1_700_000_000_000,
    contentType: 'json',
    message: source,
  } as ISignedMessage);
  render(mockShow.mock.calls[0][0].renderContent);

  expect(screen.queryAllByText('123')).toHaveLength(0);
  expect(screen.getByText(source, { normalizer: (text) => text })).toBeTruthy();
  fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
  expect(mockCopyText).toHaveBeenLastCalledWith(source);
});

it.each([
  [EMessageTypesEth.TYPED_DATA_V4, 0, 1],
  [EMessageTypesEth.PERSONAL_SIGN, 1, 2],
] as const)(
  'projects the effective payload for %s and copies the original request',
  (method, aliasCount, valueCount) => {
    mockShow.mockClear();
    const request = {
      primaryType: 'Claim',
      types: { Claim: [{ name: 'value', type: 'uint256' }] },
      message: { value1: '9007199254740993' },
    };
    const source = JSON.stringify(request, null, 2);
    showSignTextDetailDialog({
      title: 'example.com',
      networkId: 'evm--1',
      address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      createdAt: 1_700_000_000_000,
      contentType: 'json',
      message: source,
      network: { impl: 'evm' },
      signingContext: {
        method,
        signedPayload: JSON.stringify({
          ...request,
          message: { ...request.message, value: request.message.value1 },
        }),
      },
    } as ISignedMessage);
    render(mockShow.mock.calls[0][0].renderContent);
    expect(screen.getAllByText('value')).toHaveLength(1 + aliasCount);
    expect(screen.queryAllByText('value1')).toHaveLength(aliasCount);
    expect(screen.getAllByText('9007199254740993')).toHaveLength(valueCount);
    fireEvent.click(screen.getByRole('button', { name: 'Raw Data' }));
    expect(
      screen.getByText(source, { normalizer: (text) => text }),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
    expect(mockCopyText).toHaveBeenLastCalledWith(source);
  },
);

it('shows the hashed V4 number after null-struct fallback and copies the original request', () => {
  mockShow.mockClear();
  const types = {
    EIP712Domain: [],
    Claim: [
      { name: 'value', type: 'uint256' },
      { name: 'exact', type: 'uint256' },
      { name: 'proof', type: 'Proof' },
    ],
    Proof: [],
  };
  const source = ` {"types":${JSON.stringify(types)},"primaryType":"Claim","domain":{},"message":{"value":1.00000000000000001,"exact":"9007199254740993","proof":null}}\n`;
  showSignTextDetailDialog({
    title: 'example.com',
    networkId: 'evm--1',
    address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    createdAt: 1_700_000_000_000,
    contentType: 'json',
    message: source,
    network: { impl: 'evm' },
    signingContext: {
      method: EMessageTypesEth.TYPED_DATA_V4,
      signedPayload: source.replace('1.00000000000000001', '1'),
    },
  } as ISignedMessage);
  render(mockShow.mock.calls[0][0].renderContent);

  expect(screen.getByText('1')).toBeTruthy();
  expect(screen.getByText('9007199254740993')).toBeTruthy();
  expect(screen.queryByText('1.00000000000000001')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Raw Data' }));
  expect(screen.getByText(source, { normalizer: (text) => text })).toBeTruthy();
  fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
  expect(mockCopyText).toHaveBeenLastCalledWith(source);
});

it.each([
  [EMessageTypesEth.TYPED_DATA_V3, 'json', '9007199254740993'],
  [EMessageTypesEth.TYPED_DATA_V4, 'json', '9007199254740993'],
  [EMessageTypesEth.PERSONAL_SIGN, 'text', '0x68656c6c6f'],
  [EMessageTypesEth.TYPED_DATA_V4, 'json', '{invalid effective JSON'],
] as const)(
  'shows the forwarded %s data and retains the original request',
  (method, contentType, displayValue) => {
    mockShow.mockClear();
    const message = 'original request';
    const signedPayload =
      contentType === 'json' && !displayValue.startsWith('{')
        ? `{"types":{"EIP712Domain":[],"Claim":[{"name":"value","type":"uint256"}]},"primaryType":"Claim","domain":{},"message":{"value":${displayValue}}}`
        : displayValue;
    showSignTextDetailDialog({
      title: 'example.com',
      networkId: 'evm--1',
      address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      createdAt: 1_700_000_000_000,
      contentType,
      message,
      network: { impl: 'evm' },
      signingContext: { method, signedPayload },
    } as ISignedMessage);
    render(mockShow.mock.calls[0][0].renderContent);
    expect(screen.getByText(displayValue)).toBeTruthy();
    fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
    expect(mockCopyText).toHaveBeenLastCalledWith(signedPayload);
    fireEvent.click(screen.getByRole('button', { name: 'settings.sign_text' }));
    expect(
      screen.getByText(signedPayload, { normalizer: (text) => text }),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
    expect(mockCopyText).toHaveBeenLastCalledWith(signedPayload);
    fireEvent.click(screen.getByRole('button', { name: 'Raw Data' }));
    expect(screen.getByText(message)).toBeTruthy();
    fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
    expect(mockCopyText).toHaveBeenLastCalledWith(message);
  },
);

it('keeps legacy EVM addresses in the original text and only copies the account or whole request', () => {
  mockShow.mockClear();
  const recipient = '0x1234567890abcdef1234567890abcdef12345678';
  const address = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const source = JSON.stringify({
    primaryType: 'Claim',
    types: { Claim: [{ name: 'recipient', type: 'address' }] },
    domain: { verifyingContract: recipient },
    message: { recipient, nested: { recipient } },
  });
  showSignTextDetailDialog({
    title: 'example.com',
    networkId: 'evm--1',
    address,
    createdAt: 1_700_000_000_000,
    contentType: 'json',
    message: source,
    network: { impl: 'evm' },
  } as ISignedMessage);
  render(mockShow.mock.calls[0][0].renderContent);
  expect(
    screen.getByText(JSON.stringify(JSON.parse(source), null, 2), {
      normalizer: (text) => text,
    }),
  ).toBeTruthy();
  expect(
    screen.queryAllByTestId('signature-signed-text-detail-copy-value'),
  ).toHaveLength(0);
  fireEvent.click(
    screen.getByTestId('signature-signed-text-detail-copy-address'),
  );
  expect(mockCopyText).toHaveBeenLastCalledWith(address);
  fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
  expect(mockCopyText).toHaveBeenLastCalledWith(source);
});

it.each([
  [EMessageTypesEth.TYPED_DATA_V3, 'domain_only'],
  [EMessageTypesEth.TYPED_DATA_V4, 'domain_only'],
  [EMessageTypesEth.TYPED_DATA_V3, undefined],
  [EMessageTypesEth.TYPED_DATA_V4, undefined],
] as const)(
  'shows %s history with recorded domain scope %s',
  (method, typedDataScope) => {
    mockShow.mockClear();
    const contract = '0x1234567890abcdef1234567890abcdef12345678';
    const spoof = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const source = JSON.stringify({
      primaryType: 'EIP712Domain',
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'verifyingContract', type: 'address' },
        ],
      },
      domain: {
        name: 'Signed Domain',
        verifyingContract: contract,
        recipient: spoof,
      },
      message: { name: 'Unsigned Message', verifyingContract: spoof },
    });
    showSignTextDetailDialog({
      title: 'example.com',
      networkId: 'evm--1',
      address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      createdAt: 1_700_000_000_000,
      contentType: 'json',
      message: source,
      network: { impl: 'evm' },
      signingContext: { method, typedDataScope },
    } as ISignedMessage);
    render(mockShow.mock.calls[0][0].renderContent);
    if (typedDataScope) {
      expect(screen.getByText('Signed Domain')).toBeTruthy();
      expect(screen.queryByText('Unsigned Message')).toBeNull();
      expect(screen.queryByText('message')).toBeNull();
      expect(screen.queryByText('recipient')).toBeNull();
      fireEvent.click(
        screen.getByTestId('signature-signed-text-detail-copy-value'),
      );
      expect(mockCopyText).toHaveBeenLastCalledWith(contract);
      fireEvent.click(screen.getByRole('button', { name: 'Raw Data' }));
    } else {
      expect(
        screen.queryAllByTestId('signature-signed-text-detail-copy-value'),
      ).toHaveLength(0);
      expect(screen.queryByRole('button', { name: 'Overview' })).toBeNull();
    }
    expect(screen.getByText(source)).toBeTruthy();
    fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
    expect(mockCopyText).toHaveBeenLastCalledWith(source);
  },
);

it('copies only declared addresses when several types share the same hex value', () => {
  mockShow.mockClear();
  const hex = '0x1234567890abcdef1234567890abcdef12345678';
  const types = [
    'address',
    'uint160',
    'uint256',
    'int256',
    'bytes20',
    'bytes',
    'string',
    'bytes20[]',
    'address[]',
  ];
  const fields = types.map((type, index) => ({ name: `field${index}`, type }));
  showSignTextDetailDialog({
    title: 'example.com',
    networkId: 'evm--1',
    address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    createdAt: 1_700_000_000_000,
    contentType: 'json',
    message: JSON.stringify({
      primaryType: 'Claim',
      types: { Claim: fields },
      message: Object.fromEntries(
        fields.map(({ name, type }) => [
          name,
          type.endsWith('[]') ? [hex] : hex,
        ]),
      ),
    }),
    network: { impl: 'evm' },
    signingContext: { method: EMessageTypesEth.TYPED_DATA_V4 },
  } as ISignedMessage);
  render(mockShow.mock.calls[0][0].renderContent);

  expect(screen.getAllByText(hex)).toHaveLength(7);
  expect(screen.getAllByText('0x1234…5678')).toHaveLength(2);
  const buttons = screen.getAllByTestId(
    'signature-signed-text-detail-copy-value',
  );
  expect(buttons).toHaveLength(2);
  for (const button of buttons) {
    fireEvent.click(button);
    expect(mockCopyText).toHaveBeenLastCalledWith(hex);
  }
});
