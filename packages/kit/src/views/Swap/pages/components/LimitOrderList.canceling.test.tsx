/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ProviderJotaiContextSwap } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import type { IFetchLimitOrderRes } from '@onekeyhq/shared/types/swap/types';
import { ESwapLimitOrderStatus } from '@onekeyhq/shared/types/swap/types';

import LimitOrderList from './LimitOrderList';

const mockOrder = {
  orderId: '0x1234567890',
  createdAt: 1,
  status: ESwapLimitOrderStatus.OPEN,
} as IFetchLimitOrderRes;
let mockFinishCancel: (() => void) | undefined;
let mockConfirm: (() => Promise<void>) | undefined;

jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: ({ onConfirm }: { onConfirm: () => Promise<void> }) => {
      mockConfirm = onConfirm;
      return { close: async () => undefined };
    },
  },
  SectionList: ({
    sections,
    renderItem,
  }: {
    sections: { data: unknown[] }[];
    renderItem: (info: { item: unknown; index: number }) => ReactNode;
  }) =>
    sections.flatMap(({ data }) =>
      data.map((item, index) => (
        <div key={index}>{renderItem({ item, index })}</div>
      )),
    ),
  useMedia: () => ({}),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () =>
  jest.requireActual<
    typeof import('../../../../states/jotai/contexts/swap/atoms')
  >('../../../../states/jotai/contexts/swap/atoms'),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useInAppNotificationAtom: () => [{ swapLimitOrders: [mockOrder] }],
  useSwapLimitOrdersLoadingAtom: () => [false],
}));
jest.mock('../../hooks/useSwapLocalDataVisibility', () => ({
  useSwapLimitOrdersLocalDataVisibility: () => ({
    shouldShowSwapLocalData: true,
    shouldShowSwapLimitOrders: true,
  }),
}));
jest.mock('../../hooks/useSwapBuiltTx', () => ({
  useSwapBuildTx: () => ({
    cancelLimitOrder: () =>
      new Promise<void>((resolve) => {
        mockFinishCancel = resolve;
      }),
  }),
}));
jest.mock('./LimitOrderCancelDialog', () => () => null);
jest.mock('../../components/LimitOrderListItem', () => ({
  __esModule: true,
  default: ({
    item,
    cancelLoading,
    onCancel,
  }: {
    item: IFetchLimitOrderRes;
    cancelLoading?: boolean;
    onCancel: (item: IFetchLimitOrderRes) => void;
  }) => (
    <button type="button" onClick={() => onCancel(item)}>
      {cancelLoading ? 'canceling' : 'cancel'}
    </button>
  ),
}));

const labels = () =>
  screen.getAllByRole('button').map((button) => button.textContent);

it('shows a cancel in progress in every list of the order', async () => {
  render(
    <ProviderJotaiContextSwap>
      <LimitOrderList type="open" onClickCell={jest.fn()} />
      <LimitOrderList type="open" onClickCell={jest.fn()} />
    </ProviderJotaiContextSwap>,
  );
  fireEvent.click(screen.getAllByRole('button')[0]);
  await act(async () => {
    void mockConfirm?.();
  });
  expect(labels()).toEqual(['canceling', 'canceling']);
  await act(async () => mockFinishCancel?.());
  expect(labels()).toEqual(['cancel', 'cancel']);
});
