/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render } from '@testing-library/react';
import { createIntl } from 'react-intl';

import type { ISizableTextProps } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { UTXOListItem } from './UTXOListItem';

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children: ReactNode }) => <>{children}</>;
  return {
    XStack: Box,
    YStack: Box,
    Checkbox: () => null,
    SizableText: ({
      children,
      numberOfLines,
      adjustsFontSizeToFit,
      ellipsizeMode,
    }: ISizableTextProps) => (
      <span
        data-lines={numberOfLines}
        data-fit={adjustsFontSizeToFit}
        data-ellipsis={ellipsizeMode}
      >
        {children}
      </span>
    ),
  };
});

it('fits the shortened DOGE address on one line only for iOS coin selection', () => {
  const original = platformEnv.isNativeIOS;
  const props = {
    item: {
      address: 'D5wNuTxC000000000000000000006MZwrk',
      value: '195926067',
      txid: 'tx',
      vout: 0,
      confirmations: 1,
      height: 1,
      path: '',
      globalIndex: 0,
      prevOutPubkey: '',
      txPubkey: '',
    },
    index: 0,
    decimals: 8,
    symbol: 'DOGE',
    intl: createIntl({ locale: 'en' }),
  };
  try {
    platformEnv.isNativeIOS = true;
    const { getByText, rerender } = render(<UTXOListItem {...props} />);
    const address = () => getByText('D5wNuTxC...6MZwrk').dataset;
    expect(address().lines).toBe('1');
    expect(address().fit).toBe('true');
    expect(address().ellipsis).toBe('middle');
    expect(getByText('1.95926067 DOGE').dataset.fit).toBeUndefined();
    rerender(<UTXOListItem {...props} readOnly />);
    expect(address().lines).toBeUndefined();
    platformEnv.isNativeIOS = false;
    rerender(<UTXOListItem {...props} />);
    expect(address().lines).toBeUndefined();
  } finally {
    platformEnv.isNativeIOS = original;
  }
});
