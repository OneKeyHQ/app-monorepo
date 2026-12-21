/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import axios from 'axios';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
} from '@onekeyhq/shared/types/swap/twapTypes';

import { TwapOrderExplorerButton } from './TwapOrderExplorerButton';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('@onekeyhq/components', () => ({
  IconButton: ({
    title,
    hotKey,
    onPress,
  }: {
    title: string;
    hotKey?: boolean;
    onPress: () => void;
  }) => (
    <button type="button" data-hot-key={hotKey} onClick={onPress}>
      {title}
    </button>
  ),
}));

describe('TWAP order explorer', () => {
  const validEventId = '1'.repeat(75);
  const explorerButton = () =>
    screen.getByRole('button', {
      name: ETranslations.global_view_in_blockchain_explorer,
    });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['evm--1', ''],
    ['evm--42161', '/arb1'],
    ['evm--8453', '/base'],
  ] as const)(
    'opens the whole TWAP order on CoW Explorer for %s without issuing network lookups',
    (networkId, prefix) => {
      const postSpy = jest.spyOn(axios, 'post');
      render(
        <TwapOrderExplorerButton
          order={{ networkId, cowEventId: validEventId }}
        />,
      );
      expect(postSpy).not.toHaveBeenCalled();
      expect(openUrlExternal).not.toHaveBeenCalled();
      const button = explorerButton();
      expect(button.dataset.hotKey).toBe('true');
      fireEvent.click(button);
      expect(postSpy).not.toHaveBeenCalled();
      expect(openUrlExternal).toHaveBeenCalledWith(
        `https://explorer.cow.fi${prefix}/twap/${validEventId}`,
      );
    },
  );

  it.each([undefined, '', 'invalid'] as const)(
    'falls back to lastState.cowEventId when top-level cowEventId is %j',
    (topLevel) => {
      render(
        <TwapOrderExplorerButton
          order={{
            networkId: 'evm--42161',
            cowEventId: topLevel,
            lastState: { cowEventId: validEventId } as ISwapTwapOrderState,
          }}
        />,
      );
      fireEvent.click(explorerButton());
      expect(openUrlExternal).toHaveBeenCalledWith(
        `https://explorer.cow.fi/arb1/twap/${validEventId}`,
      );
    },
  );

  it.each<[string, Pick<ISwapTwapLocalOrder, 'networkId' | 'cowEventId'>]>([
    ['missing event ID', { networkId: 'evm--1' }],
    ['unsupported network', { networkId: 'evm--10', cowEventId: validEventId }],
    [
      'path traversal event ID',
      { networkId: 'evm--1', cowEventId: '../orders/invalid' },
    ],
    ['short event ID', { networkId: 'evm--1', cowEventId: '12345' }],
  ])('stays hidden and makes no network request for %s', (_label, order) => {
    const postSpy = jest.spyOn(axios, 'post');
    render(<TwapOrderExplorerButton order={order} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(postSpy).not.toHaveBeenCalled();
  });
});
