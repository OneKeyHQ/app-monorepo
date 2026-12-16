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
    SegmentControl: ({ onChange }: { onChange: (value: string) => void }) => (
      <button type="button" onClick={() => onChange('raw')}>
        Raw Data
      </button>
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
  fireEvent.click(screen.getByRole('button', { name: 'Raw Data' }));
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

it('shows only declared typed fields in Overview and keeps all content in Raw Data', () => {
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
      messageSpoof: 'omitted',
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

  expect(screen.getByText('Envelope')).toBeTruthy();
  expect(screen.getByText('recipient')).toBeTruthy();
  expect(screen.getByText('0x1234…5678')).toBeTruthy();
  expect(screen.queryByText(/Spoof/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Raw Data' }));
  expect(screen.getByText(source, { normalizer: (text) => text })).toBeTruthy();
  fireEvent.click(screen.getByTestId('signature-signed-text-detail-copy'));
  expect(mockCopyText).toHaveBeenLastCalledWith(source);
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
