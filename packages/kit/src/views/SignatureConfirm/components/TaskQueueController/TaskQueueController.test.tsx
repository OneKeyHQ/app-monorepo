/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/SignatureConfirm/components/TaskQueueController/TaskQueueController.test.tsx

The arrows of a queue of requests move between them without leaving one. A
request can be come back to long after it was built, so it is refreshed like
the one that is brought up when a request is left.
*/
import type { ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { LinkedDeck } from '@onekeyhq/kit/src/hooks/useLinkedList';
import type { IHasId } from '@onekeyhq/kit/src/hooks/useLinkedList';

import TaskQueueController from './TaskQueueController';

type IRefreshParams = { unsignedTx: IUnsignedTxPro };
const mockRefreshExpiringUnsignedTx = jest.fn<
  Promise<IUnsignedTxPro>,
  [IRefreshParams]
>();
// What the page is told, in order.
const mockPage: unknown[] = [];

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('@onekeyhq/components', () => ({
  IconButton: ({
    icon,
    onPress,
    disabled,
  }: {
    icon: string;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button
      data-testid={icon}
      disabled={disabled}
      onClick={onPress}
      type="button"
    >
      {icon}
    </button>
  ),
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm', () => {
  const actions = {
    current: {
      updateDecodedTxsInit: (init: boolean) =>
        mockPage.push(`decodedTxsInit:${String(init)}`),
      updateUnsignedTxs: (unsignedTxs: unknown) => mockPage.push(unsignedTxs),
    },
  };
  return {
    useSendTxStatusAtom: () => [{ isSubmitting: false }],
    useSignatureConfirmActions: () => actions,
  };
});
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {},
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSend: {
      refreshExpiringUnsignedTx: (params: IRefreshParams) =>
        mockRefreshExpiringUnsignedTx(params),
    },
  },
}));

function tx(uuid: string) {
  return {
    id: uuid,
    uuid,
    accountId: "hd-1--m/44'/195'/0'/0/0",
    networkId: 'tron--0x2b6653dc',
    encodedTx: { txID: `stale-${uuid}` },
  } as unknown as IUnsignedTxPro & IHasId;
}
const rebuiltFrom = (queuedTx: IUnsignedTxPro) =>
  ({
    ...queuedTx,
    encodedTx: { txID: `fresh-${queuedTx.uuid ?? ''}` },
  }) as unknown as IUnsignedTxPro;

beforeEach(() => {
  mockPage.length = 0;
  mockRefreshExpiringUnsignedTx
    .mockReset()
    .mockImplementation(async ({ unsignedTx }) => rebuiltFrom(unsignedTx));
});

describe('TaskQueueController', () => {
  it('shows the request an arrow moves to as it was built again, and holds the button back meanwhile', async () => {
    const first = tx('tx-1');
    const second = tx('tx-2');
    const taskQueue = new LinkedDeck<IUnsignedTxPro & IHasId>([first, second]);
    const { rerender } = render(<TaskQueueController taskQueue={taskQueue} />);

    fireEvent.click(screen.getByTestId('ChevronRightSmallSolid'));
    await waitFor(() => expect(mockPage).toHaveLength(2));
    expect(mockPage).toEqual(['decodedTxsInit:false', [rebuiltFrom(second)]]);

    // Back at a request that was shown before: built again as well. The
    // page draws the arrows again when the request it shows changes.
    rerender(<TaskQueueController taskQueue={taskQueue} />);
    fireEvent.click(screen.getByTestId('ChevronLeftSmallSolid'));
    await waitFor(() => expect(mockPage).toHaveLength(4));
    expect(mockPage.slice(2)).toEqual([
      'decodedTxsInit:false',
      [rebuiltFrom(first)],
    ]);
    expect(taskQueue.size).toBe(2);
  });

  it('draws nothing without a queue', () => {
    const { container } = render(<TaskQueueController taskQueue={undefined} />);
    expect(container.innerHTML).toBe('');
  });
});
