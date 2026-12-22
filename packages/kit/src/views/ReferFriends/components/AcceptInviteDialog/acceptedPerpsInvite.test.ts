import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  getHeldPerpsInviteOnBound,
  holdPerpsInviteForNewWallet,
  saveAcceptedPerpsInvite,
} from './acceptedPerpsInvite';

const mockSetAcceptedPerpsInviteCode = jest.fn<
  Promise<void>,
  [{ address: string; referralCode: string }]
>(async () => undefined);
const mockErrorLog = jest.fn<void, [string]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      setAcceptedPerpsInviteCode: (params: {
        address: string;
        referralCode: string;
      }) => mockSetAcceptedPerpsInviteCode(params),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (line: string) => mockErrorLog(line) } },
  },
}));

describe('saveAcceptedPerpsInvite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stores the code for the bound address', async () => {
    await saveAcceptedPerpsInvite({ referralCode: 'R7EKUT', address: '0xabc' });

    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: '0xabc',
      referralCode: 'R7EKUT',
    });
    expect(mockErrorLog).not.toHaveBeenCalled();
  });

  it('logs only the error kind when the write fails, without throwing', async () => {
    mockSetAcceptedPerpsInviteCode.mockRejectedValueOnce(
      new OneKeyLocalError('storage full for R7EKUT'),
    );

    await expect(
      saveAcceptedPerpsInvite({ referralCode: 'R7EKUT', address: '0xabc' }),
    ).resolves.toBeUndefined();

    expect(mockErrorLog).toHaveBeenCalledTimes(1);
    const line = String(mockErrorLog.mock.calls[0][0]);
    expect(line).toContain('Failed to save the accepted Perps invite');
    expect(line).toContain('OneKeyLocalError');
    expect(line).not.toContain('R7EKUT');
    expect(line).not.toContain('storage full');
  });
});

describe('a Perps invite held for a new wallet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    holdPerpsInviteForNewWallet(undefined);
  });

  it('stores the link code once, under the address the new wallet bound', async () => {
    holdPerpsInviteForNewWallet('R7EKUT');

    const onBound = getHeldPerpsInviteOnBound({
      referralCode: 'R7EKUT',
      address: '0xabc',
    });
    // Asking for the callback stores nothing: only a bind runs it.
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
    await onBound?.();

    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: '0xabc',
      referralCode: 'R7EKUT',
    });
    // One "Create Wallet" covers one wallet.
    expect(
      getHeldPerpsInviteOnBound({ referralCode: 'R7EKUT', address: '0xdef' }),
    ).toBeUndefined();
  });

  it('matches the link code in any letter case and stores the link code', async () => {
    holdPerpsInviteForNewWallet('R7EKUT');

    await getHeldPerpsInviteOnBound({
      referralCode: 'r7ekut',
      address: '0xabc',
    })?.();

    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: '0xabc',
      referralCode: 'R7EKUT',
    });
  });

  it('gives no callback for another code and keeps the link code held', () => {
    holdPerpsInviteForNewWallet('R7EKUT');

    expect(
      getHeldPerpsInviteOnBound({ referralCode: 'OTHER1', address: '0xabc' }),
    ).toBeUndefined();
    expect(
      getHeldPerpsInviteOnBound({ referralCode: 'R7EKUT', address: '0xabc' }),
    ).toBeDefined();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('gives no callback without a held invite or without an address', () => {
    expect(
      getHeldPerpsInviteOnBound({ referralCode: 'R7EKUT', address: '0xabc' }),
    ).toBeUndefined();

    holdPerpsInviteForNewWallet('R7EKUT');
    expect(
      getHeldPerpsInviteOnBound({ referralCode: 'R7EKUT', address: undefined }),
    ).toBeUndefined();
  });

  it('drops a held Perps invite when the next invite is from another page', () => {
    holdPerpsInviteForNewWallet('R7EKUT');
    holdPerpsInviteForNewWallet(undefined);

    expect(
      getHeldPerpsInviteOnBound({ referralCode: 'R7EKUT', address: '0xabc' }),
    ).toBeUndefined();
  });
});
