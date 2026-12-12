import { EarnFundingUnavailableError } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFundingRegistry';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { withStakeFundingConfirmation } from './fundedStakeConfirmation';

import type { IStakeFundingGuard } from './fundedStakeConfirmation';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

type INavigation = Parameters<
  typeof withStakeFundingConfirmation
>[0]['navigationToTxConfirm'];
type IConfirmation = Parameters<INavigation>[0];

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

async function open(
  guard: IStakeFundingGuard,
  params: Partial<IConfirmation> = {},
) {
  let confirmation: IConfirmation | undefined;
  const navigate = withStakeFundingConfirmation({
    guard,
    onFundingError: jest.fn(),
    navigationToTxConfirm: async (value) => {
      confirmation = value;
    },
  });
  await navigate({ encodedTx: '0x', ...params });
  if (!confirmation) throw new OneKeyLocalError('confirmation not opened');
  return confirmation;
}

describe('the deposit confirmation that spends a funded receipt', () => {
  it('frees the receipt when the confirmation closes with nothing sent', async () => {
    const guard = createGuard();
    const onCancel = jest.fn();
    const confirmation = await open(guard, { onCancel });
    confirmation.onCancel?.();
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    expect(guard.onUncertain).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  // STK-02: a failed attempt is not a reason to refuse the next one
  it('lets a failed attempt try again on the same confirmation', async () => {
    const guard = createGuard();
    const onSafePreSendFail = jest.fn();
    const confirmation = await open(guard, { onSafePreSendFail });
    await confirmation.onBeforeSend?.({ unsignedTxs: [] });
    confirmation.onSafePreSendFail?.(new OneKeyLocalError('wrong password'));
    expect(onSafePreSendFail).toHaveBeenCalledTimes(1);
    await confirmation.onBeforeSend?.({ unsignedTxs: [] });
    expect(guard.beforeSend).toHaveBeenCalledTimes(2);
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    expect(guard.onUncertain).not.toHaveBeenCalled();
    // Nothing went out, so closing frees the receipt
    confirmation.onSafePreSendFail?.(new OneKeyLocalError('fee unavailable'));
    confirmation.onCancel?.();
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
  });

  it('keeps the receipt on record when a send ended without a result', async () => {
    const guard = createGuard();
    const confirmation = await open(guard);
    await confirmation.onBeforeSend?.({ unsignedTxs: [] });
    confirmation.onConfirmationFail?.(new OneKeyLocalError('timeout'));
    confirmation.onCancel?.();
    expect(guard.onUncertain).toHaveBeenCalledTimes(1);
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
  });

  it('closes the page when a send of this deposit is already on its way', async () => {
    const guard = createGuard();
    jest
      .mocked(guard.beforeSend)
      .mockRejectedValue(new EarnFundingUnavailableError('claimed'));
    const onCancel = jest.fn();
    const confirmation = await open(guard, { onCancel });
    const error = await Promise.resolve()
      .then(() => confirmation.onBeforeSend?.({ unsignedTxs: [] }))
      .then(
        () => undefined,
        (reason: unknown) => reason,
      );
    expect(error).toBeInstanceOf(BeforeSendAbortError);
    expect((error as BeforeSendAbortError).onAbort()).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
  });

  it('frees the receipt when the confirmation never opened', async () => {
    const guard = createGuard();
    const navigate = withStakeFundingConfirmation({
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async () => {
        throw new OneKeyLocalError('closed before the send');
      },
    });
    await expect(navigate({ encodedTx: '0x' })).rejects.toThrow(
      'closed before the send',
    );
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
  });

  it('leaves approvals and wraps to their own task', async () => {
    const guard = createGuard();
    const inner = jest.fn(async () => undefined);
    const navigate = withStakeFundingConfirmation({
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: inner,
    });
    const params = { approvesInfo: [{}] } as unknown as IConfirmation;
    await navigate(params);
    expect(inner).toHaveBeenCalledWith(params);
  });

  // PR-30: the deposit the wallet sent reaches the funding guard, with the
  // nonce it was signed with, before the page records it as accepted
  it('hands the sent deposit to the funding guard before the page', async () => {
    const guard = createGuard();
    const heard: string[] = [];
    jest.mocked(guard.onSent).mockImplementation(() => {
      heard.push('guard');
    });
    const confirmation = await open(guard, {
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
    confirmation.onSuccess?.(sent);
    expect(guard.onSent).toHaveBeenCalledWith(sent);
    expect(heard).toEqual(['guard', 'page']);
    // A sent deposit keeps its receipt whatever closes the page
    confirmation.onCancel?.();
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    expect(guard.onUncertain).not.toHaveBeenCalled();
  });
});
