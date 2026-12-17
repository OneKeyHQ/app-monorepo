/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { TokenSupplementaryInfo } from './TokenSupplementaryInfo';

const mockCopyText = jest.fn();
let mockAddress: string;
let mockNetworkId: string;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    DashText: Container,
    SizableText: Container,
    XStack: Container,
    YStack: Container,
    Tooltip: () => null,
    Popover: () => null,
    InteractiveIcon: ({
      testID,
      onPress,
    }: {
      testID: string;
      onPress: () => void;
    }) => (
      <button
        type="button"
        aria-label={testID}
        data-testid={testID}
        onClick={onPress}
      />
    ),
    useClipboard: () => ({ copyText: mockCopyText }),
  };
});

jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openBlockExplorerUrl: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { dex: { actions: { dexCopyCA: jest.fn() } } },
}));

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: { shortenAddress: ({ address }: { address: string }) => address },
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

jest.mock('../../hooks/BtcMetadataContext', () => ({
  useBtcMetadataContext: () => undefined,
}));

jest.mock('../../hooks/useTokenDetail', () => ({
  useTokenDetail: () => ({
    isNative: true,
    networkId: mockNetworkId,
    tokenDetail: { address: mockAddress },
  }),
}));

jest.mock('../TokenSecurityAlert/TokenSecurityAlert', () => ({
  TokenSecurityAlert: () => null,
}));

test('hides the Overview address for native ETH even when the quote omits isNative', () => {
  mockNetworkId = 'evm--1';
  mockAddress = '0x0000000000000000000000000000000000000000';
  render(<TokenSupplementaryInfo columns={2} variant="overview" />);

  expect(screen.queryByText(ETranslations.global_contract_address)).toBeNull();
  expect(screen.queryByTestId('token-mobile-overview-copy-address')).toBeNull();
});

test('copies the real SUI coin type in Overview even when the quote omits isNative', () => {
  mockNetworkId = 'sui--mainnet';
  mockAddress = '0x2::sui::SUI';
  render(<TokenSupplementaryInfo columns={2} variant="overview" />);

  expect(screen.getByText(mockAddress)).toBeTruthy();
  fireEvent.click(screen.getByTestId('token-mobile-overview-copy-address'));
  expect(mockCopyText).toHaveBeenLastCalledWith(mockAddress);
});
