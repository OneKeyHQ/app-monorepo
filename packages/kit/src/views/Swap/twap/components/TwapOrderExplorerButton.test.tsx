/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import axios from 'axios';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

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
          order={{
            networkId,
            twapSupportUrl: `https://explorer.cow.fi${prefix}/twap/${validEventId}`,
          }}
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

  it.each([
    undefined,
    '',
    'data:text/plain,unsafe',
    'https://explorer.cow.fi@invalid.test/twap/123',
    'https://explorer.cow.fi/../twap/123',
    'https://explorer.cow.fi/orders/123',
    'https://evil.test/twap/123',
    'http://explorer.cow.fi/twap/123',
  ])('hides unsafe or absent order links %s', (twapSupportUrl) => {
    const order = {
      networkId: 'evm--1',
      cowEventId: validEventId,
      twapSupportUrl,
    };
    const postSpy = jest.spyOn(axios, 'post');
    render(<TwapOrderExplorerButton order={order} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(postSpy).not.toHaveBeenCalled();
  });
});
