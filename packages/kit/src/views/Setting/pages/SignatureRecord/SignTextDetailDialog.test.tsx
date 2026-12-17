/** @jest-environment jsdom */

import type { PropsWithChildren, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { ISignedMessage } from '@onekeyhq/shared/types/signatureRecord';

import { showSignTextDetailDialog } from './SignTextDetailDialog';

const mockShow = jest.fn<void, [{ renderContent: ReactNode }]>();
const mockCopyText = jest.fn<void, [string]>();

jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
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
    networkId: 'sol--101',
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
    networkId: 'sol--101',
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
  ['evm--1', 'evm'],
  ['cfx--1029', 'cfx'],
  ['evm--12345', 'sol'],
  ['cfx--1029', 'sol'],
  ['evm--12345', undefined],
] as const)(
  'keeps %s addresses (catalog %s) in the original text and only copies the account or whole request',
  (networkId, impl) => {
    mockShow.mockClear();
    const recipient = '0x1234567890abcdef1234567890abcdef12345678';
    const address = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const source = JSON.stringify({
      primaryType: 'Claim',
      types: {
        [networkId.startsWith('cfx--') ? 'CIP23Domain' : 'EIP712Domain']: [
          { name: 'name', type: 'string' },
        ],
        Claim: [{ name: 'recipient', type: 'address' }],
      },
      domain: { name: 'Example', extra: recipient },
      message: { recipient, nested: { recipient } },
    });
    showSignTextDetailDialog({
      title: 'example.com',
      networkId,
      address,
      createdAt: 1_700_000_000_000,
      contentType: 'json',
      message: source,
      network: impl ? { impl } : undefined,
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
  },
);

it('shows the complete stored EVM request and copies it verbatim in both views', () => {
  mockShow.mockClear();
  const source =
    ' {"primaryType":"Permit","message":{"amount":9007199254740993,"amount":1.00e-5}} ';
  showSignTextDetailDialog({
    title: 'example.com',
    networkId: 'evm--1',
    network: { impl: 'evm' },
    address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    createdAt: 1_700_000_000_000,
    contentType: 'json',
    message: source,
  } as ISignedMessage);
  const { container } = render(mockShow.mock.calls[0][0].renderContent);
  expect(container.textContent).toContain('9007199254740993');
  expect(container.textContent).toContain('1.00e-5');
  fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
  expect(mockCopyText).toHaveBeenLastCalledWith(source);
  fireEvent.click(screen.getByRole('button', { name: 'Raw Data' }));
  expect(screen.getByText(source, { normalizer: (text) => text })).toBeTruthy();
  fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
  expect(mockCopyText).toHaveBeenLastCalledWith(source);
});
