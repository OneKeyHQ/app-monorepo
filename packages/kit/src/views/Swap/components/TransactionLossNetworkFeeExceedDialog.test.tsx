import { createIntl } from 'react-intl';

import { Dialog } from '@onekeyhq/components';
import en from '@onekeyhq/shared/src/locale/json/en_US.json';
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';

import { showNetworkFeeExceedDialog } from './TransactionLossNetworkFeeExceedDialog';

jest.mock('@onekeyhq/components', () => ({
  Dialog: { confirm: jest.fn() },
  SizableText: 'span',
  YStack: 'div',
}));

const intl = createIntl({ locale: 'en', messages: en });

function openWarning(
  protocol = EProtocolOfExchange.LIMIT,
  review = { isConfirmingNetworkFee: false },
) {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  const isReviewCurrent = jest.fn(() => true);
  showNetworkFeeExceedDialog({
    intl,
    protocol,
    review,
    percentage: '68.88',
    isReviewCurrent,
    onConfirm,
    onCancel,
  });
  const [dialog] = jest.mocked(Dialog.confirm).mock.lastCall!;
  return { dialog, isReviewCurrent, onConfirm, onCancel };
}

it.each([
  [EProtocolOfExchange.LIMIT, true],
  [EProtocolOfExchange.SWAP, true],
  [EProtocolOfExchange.LIMIT, false],
] as const)(
  'waits for exit before continuing %s (review current: %s)',
  async (protocol, current) => {
    const { dialog, isReviewCurrent, onConfirm, onCancel } =
      openWarning(protocol);
    expect(dialog.description).toContain('68.88%');
    await dialog.onConfirm?.({
      close: jest.fn(),
      preventClose: jest.fn(),
      getForm: jest.fn(),
      isExist: () => true,
    });
    dialog.onCloseStart?.();
    expect(onConfirm).not.toHaveBeenCalled();
    isReviewCurrent.mockReturnValue(current);
    void dialog.onClose?.({ flag: 'confirm' });
    expect(onConfirm).toHaveBeenCalledTimes(current ? 1 : 0);
    expect(onCancel).toHaveBeenCalledTimes(current ? 0 : 1);
  },
);

it('resumes the quote when the warning is dismissed without confirmation', () => {
  const { dialog, onConfirm, onCancel } = openWarning();
  void dialog.onClose?.();
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onCancel).toHaveBeenCalledTimes(1);
});

it('keeps one warning per review through dismissal and allows retry after cancel', () => {
  jest.mocked(Dialog.confirm).mockClear();
  const review = { isConfirmingNetworkFee: false };
  const first = openWarning(EProtocolOfExchange.LIMIT, review);
  first.dialog.onCloseStart?.();
  const second = openWarning(EProtocolOfExchange.LIMIT, review);
  expect(Dialog.confirm).toHaveBeenCalledTimes(1);
  void first.dialog.onClose?.();
  expect(first.onCancel).toHaveBeenCalledTimes(1);
  expect(second.onCancel).not.toHaveBeenCalled();

  const retry = openWarning(EProtocolOfExchange.LIMIT, review);
  expect(Dialog.confirm).toHaveBeenCalledTimes(2);
  void retry.dialog.onClose?.({ flag: 'confirm' });
  expect(retry.onConfirm).toHaveBeenCalledTimes(1);
  expect(review.isConfirmingNetworkFee).toBe(false);
});
