import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  claimPerpsInviteForWalletSetup,
  getPerpsInviteOnBound,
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

  it('gives the held code to the first wallet setup that asks, and to no other', () => {
    holdPerpsInviteForNewWallet('R7EKUT');

    expect(claimPerpsInviteForWalletSetup('setup-1')).toBe('R7EKUT');
    expect(claimPerpsInviteForWalletSetup('setup-2')).toBeUndefined();
    // The owner still has it: its page may ask again, and its dialog retries.
    expect(claimPerpsInviteForWalletSetup('setup-1')).toBe('R7EKUT');
    expect(claimPerpsInviteForWalletSetup('setup-2')).toBeUndefined();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });

  it('gives nothing to a wallet setup without a held invite', () => {
    expect(claimPerpsInviteForWalletSetup('setup-1')).toBeUndefined();
  });

  it('covers the next wallet setup again after another "Create Wallet"', () => {
    holdPerpsInviteForNewWallet('R7EKUT');
    expect(claimPerpsInviteForWalletSetup('setup-1')).toBe('R7EKUT');

    holdPerpsInviteForNewWallet('R7EKUT');
    expect(claimPerpsInviteForWalletSetup('setup-2')).toBe('R7EKUT');
    expect(claimPerpsInviteForWalletSetup('setup-1')).toBeUndefined();
  });

  it('drops a held Perps invite when the next invite is from another page', () => {
    holdPerpsInviteForNewWallet('R7EKUT');
    holdPerpsInviteForNewWallet(undefined);

    expect(claimPerpsInviteForWalletSetup('setup-1')).toBeUndefined();
  });
});

describe('the bind callback of a wallet setup that owns a Perps invite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stores the link code under the address the new wallet bound', async () => {
    const onBound = getPerpsInviteOnBound({
      perpsInviteCode: 'R7EKUT',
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
  });

  it('matches the link code in any letter case and stores the link code', async () => {
    await getPerpsInviteOnBound({
      perpsInviteCode: 'R7EKUT',
      referralCode: 'r7ekut',
      address: '0xabc',
    })?.();

    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledTimes(1);
    expect(mockSetAcceptedPerpsInviteCode).toHaveBeenCalledWith({
      address: '0xabc',
      referralCode: 'R7EKUT',
    });
  });

  it('gives no callback for another code, without a link code or without an address', () => {
    expect(
      getPerpsInviteOnBound({
        perpsInviteCode: 'R7EKUT',
        referralCode: 'OTHER1',
        address: '0xabc',
      }),
    ).toBeUndefined();
    expect(
      getPerpsInviteOnBound({
        perpsInviteCode: undefined,
        referralCode: 'R7EKUT',
        address: '0xabc',
      }),
    ).toBeUndefined();
    expect(
      getPerpsInviteOnBound({
        perpsInviteCode: 'R7EKUT',
        referralCode: 'R7EKUT',
        address: undefined,
      }),
    ).toBeUndefined();
    expect(mockSetAcceptedPerpsInviteCode).not.toHaveBeenCalled();
  });
});
