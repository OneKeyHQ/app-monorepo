/** @jest-environment jsdom */
import type { PropsWithChildren, ReactElement } from 'react';

import { act, render } from '@testing-library/react';
import { createIntl } from 'react-intl';

import type { IDialogShowProps } from '@onekeyhq/components';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import {
  ORDER_CHANGE_CONFIRM_DELAY_MS,
  showOrderChangeConfirmDialog,
} from './OrderChangeConfirmModal';

type IFooterProps = Pick<
  IDialogShowProps,
  'onConfirm' | 'onCancelText' | 'confirmButtonProps'
>;

const ACCOUNT = '0x1111111111111111111111111111111111112222';
const mockDialogShow = jest.fn<unknown, [IDialogShowProps]>();
const mockFooter = jest.fn<null, [IFooterProps]>(() => null);

function mockContainer({ children }: PropsWithChildren) {
  return <div>{children}</div>;
}

jest.mock('react-intl', () => {
  const actual = jest.requireActual<typeof import('react-intl')>('react-intl');
  const messages = jest.requireActual<Record<string, string>>(
    '@onekeyhq/shared/src/locale/json/en_US.json',
  );
  const intl = actual.createIntl({ locale: 'en', messages });
  return { ...actual, useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: (props: IDialogShowProps) => mockDialogShow(props),
    Footer: (props: IFooterProps) => mockFooter(props),
  },
  XStack: mockContainer,
  YStack: mockContainer,
  SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { accountName: 'Account #1' } }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: ACCOUNT }],
  useSpotPairDisplayMapAtom: () => [{}],
  useSpotPairDisplayNameMapAtom: () => [{}],
}));
jest.mock('../../hooks/usePerpsAccountScopedCacheAddress', () => ({
  useIsPerpsAccountSelectionResolved: () => true,
}));
jest.mock('../../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: mockContainer,
}));
jest.mock('../../utils/l2BookFreshness', () => ({
  isPerpsBboInteractive: () => true,
}));

const intl = createIntl({ locale: 'en', messages: enMessages });

const limitOrder = {
  coin: 'BTC',
  oid: 42,
  side: 'A',
  limitPx: '95000',
  sz: '0.5',
  origSz: '0.5',
  orderType: 'Limit',
  isTrigger: false,
  isPositionTpsl: false,
  reduceOnly: false,
  triggerPx: '0',
} as unknown as IPerpsFrontendOrder;

function showDialog(
  options: Partial<Parameters<typeof showOrderChangeConfirmDialog>[0]> = {},
) {
  const callbacks = {
    onConfirm: jest.fn<Promise<void>, [() => boolean]>(async () => {}),
    onCancel: jest.fn(),
  };
  showOrderChangeConfirmDialog({
    intl,
    order: limitOrder,
    accountAddress: ACCOUNT,
    szDecimals: 5,
    isSpot: false,
    ...callbacks,
    ...options,
  });
  const props = mockDialogShow.mock.lastCall?.[0];
  expect(props).toBeDefined();
  const { container } = render(props?.renderContent as ReactElement);
  return { props: props as IDialogShowProps, content: container, ...callbacks };
}

function lastFooter() {
  const props = mockFooter.mock.lastCall?.[0];
  expect(props).toBeDefined();
  return props as IFooterProps;
}

function pressConfirm() {
  const confirm = lastFooter().onConfirm as (instance: {
    isExist: () => boolean;
  }) => Promise<void>;
  return confirm({ isExist: () => true });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
});

it('shows the account, the order and its old and new price', () => {
  const { props, content } = showDialog({ newPrice: '96000' });

  expect(props.title).toBe('Modify Order');
  expect(content.textContent).toContain('AccountAccount #1 (0x1111...2222)');
  expect(content.textContent).toContain('AssetBTC');
  expect(content.textContent).toContain('DirectionShort');
  expect(content.textContent).toContain('TypeLimit');
  expect(content.textContent).toContain('Size0.5 BTC');
  expect(content.textContent).toContain('Price$95,000→$96,000');
  expect(lastFooter().onCancelText).toBeUndefined();
});

it('shows the exact size and prices a spot order in its quote token', () => {
  const { content } = showDialog({
    newPrice: '2.6',
    isSpot: true,
    quoteName: 'HYPE',
    szDecimals: 0,
    order: {
      ...limitOrder,
      coin: 'PURR/HYPE',
      sz: '0.12345',
      limitPx: '2.5',
    } as IPerpsFrontendOrder,
  });

  expect(content.textContent).toContain('Size0.12345 PURR');
  expect(content.textContent).toContain('Price2.5 HYPE→2.6 HYPE');
  expect(content.textContent).not.toContain('$');
});

it('names the DEX of an order that is not on the main DEX', () => {
  const onNamedDex = showDialog({
    newPrice: '0.31',
    szDecimals: 0,
    order: {
      ...limitOrder,
      coin: 'para:STX',
      sz: '100',
      limitPx: '0.3',
    } as IPerpsFrontendOrder,
  });
  expect(onNamedDex.content.textContent).toContain('AssetSTX (para)Direction');
  expect(onNamedDex.content.textContent).toContain('Size100 STX');

  const onMainDex = showDialog({
    newPrice: '0.31',
    szDecimals: 0,
    order: {
      ...limitOrder,
      coin: 'STX',
      sz: '100',
      limitPx: '0.3',
    } as IPerpsFrontendOrder,
  });
  expect(onMainDex.content.textContent).toContain('AssetSTXDirection');
});

it('shows both prices a limit TP/SL amendment moves', () => {
  const { content } = showDialog({
    newPrice: '90000',
    order: {
      ...limitOrder,
      orderType: 'Stop Limit',
      isTrigger: true,
      reduceOnly: true,
      side: 'A',
      triggerPx: '91000',
      limitPx: '90500',
    } as IPerpsFrontendOrder,
  });

  expect(content.textContent).toContain('DirectionClose Long');
  expect(content.textContent).toContain('Trigger Price$91,000→$90,000');
  expect(content.textContent).toContain('Execution Price$90,500→$90,000');
});

it('names the cancellation and offers Back instead of Cancel', () => {
  const { props, content } = showDialog();

  expect(props.title).toBe('Cancel Order');
  expect(content.textContent).toContain('Price$95,000');
  expect(content.textContent).not.toContain('→');
  expect(lastFooter().onCancelText).toBe('Back');
});

it('keeps the confirm button disabled for a moment after opening', () => {
  jest.useFakeTimers();
  showDialog({ newPrice: '96000' });

  expect(lastFooter().confirmButtonProps?.disabled).toBe(true);
  act(() => {
    jest.advanceTimersByTime(ORDER_CHANGE_CONFIRM_DELAY_MS - 1);
  });
  expect(lastFooter().confirmButtonProps?.disabled).toBe(true);
  act(() => {
    jest.advanceTimersByTime(1);
  });
  expect(lastFooter().confirmButtonProps?.disabled).toBe(false);
});

it('reports a dismissal only when the confirm button was not pressed', async () => {
  const dismissed = showDialog();
  dismissed.props.onCloseStart?.();
  await dismissed.props.onClose?.();
  expect(dismissed.onCancel).toHaveBeenCalledTimes(1);
  expect(dismissed.onConfirm).not.toHaveBeenCalled();

  const confirmed = showDialog();
  // The dialog only confirms through its footer button.
  expect(confirmed.props.onConfirm).toBeUndefined();
  await pressConfirm();
  await pressConfirm();
  const isOpen = confirmed.onConfirm.mock.calls[0][0];
  expect(isOpen()).toBe(true);
  confirmed.props.onCloseStart?.();
  expect(isOpen()).toBe(false);
  await confirmed.props.onClose?.({ flag: 'confirm' });
  expect(confirmed.onConfirm).toHaveBeenCalledTimes(1);
  expect(confirmed.onCancel).not.toHaveBeenCalled();
});
