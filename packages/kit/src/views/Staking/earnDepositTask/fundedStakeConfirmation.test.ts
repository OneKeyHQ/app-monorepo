import { createIntl } from 'react-intl';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { withStakeFundingConfirmation } from './fundedStakeConfirmation';

import type { IStakeFundingGuard } from './fundedStakeConfirmation';

function createGuard() {
  return {
    beforeSend: jest.fn(async () => undefined),
    onSafeCancel: jest.fn(async () => undefined),
    onUncertain: jest.fn(async () => undefined),
    onNotStarted: jest.fn(async () => undefined),
    onAccepted: jest.fn(async () => undefined),
    onSent: jest.fn(),
  } as unknown as IStakeFundingGuard;
}

const messages: Record<string, string> = {
  [ETranslations.privacy_error_pending_send__msg]: 'Pending send',
  [ETranslations.privacy_error_review_expired__msg]: 'Review expired',
};
const intl = createIntl({ locale: 'en', messages });

// CR #6 (STK-06): a second entry into a funded confirmation shows a
// translated reason instead of a raw English error
describe('entering a funded stake confirmation a second time', () => {
  it('asks to wait while the first confirmation holds the funded receipt', async () => {
    const guard = createGuard();
    const navigate = withStakeFundingConfirmation({
      guard,
      intl,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async () => undefined,
    });
    await navigate({ encodedTx: '0x' });
    await expect(navigate({ encodedTx: '0x' })).rejects.toThrow('Pending send');
  });

  it('asks for a new review once the funded receipt was released', async () => {
    const guard = createGuard();
    const navigate = withStakeFundingConfirmation({
      guard,
      intl,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async () => {
        throw new OneKeyLocalError('closed before the send');
      },
    });
    await expect(navigate({ encodedTx: '0x' })).rejects.toThrow(
      'closed before the send',
    );
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    await expect(navigate({ encodedTx: '0x' })).rejects.toThrow(
      'Review expired',
    );
  });
});

// PR-30: the deposit the wallet sent reaches the funding guard, with the
// nonce it was signed with, before the page records it as accepted
it('hands the sent deposit to the funding guard before the page', async () => {
  const guard = createGuard();
  const heard: string[] = [];
  jest.mocked(guard.onSent).mockImplementation(() => {
    heard.push('guard');
  });
  type INavigation = Parameters<
    typeof withStakeFundingConfirmation
  >[0]['navigationToTxConfirm'];
  let confirmation: Parameters<INavigation>[0] | undefined;
  const navigate = withStakeFundingConfirmation({
    guard,
    intl,
    onFundingError: jest.fn(),
    navigationToTxConfirm: async (params) => {
      confirmation = params;
    },
  });
  await navigate({
    encodedTx: '0x',
    onSuccess: () => {
      heard.push('page');
    },
  });
  const sent = [
    {
      signedTx: { txid: 'deposit-tx', rawTx: '', encodedTx: null },
      decodedTx: { nonce: 4 },
    } as ISendTxOnSuccessData,
  ];
  confirmation?.onSuccess?.(sent);
  expect(guard.onSent).toHaveBeenCalledWith(sent);
  expect(heard).toEqual(['guard', 'page']);
});
