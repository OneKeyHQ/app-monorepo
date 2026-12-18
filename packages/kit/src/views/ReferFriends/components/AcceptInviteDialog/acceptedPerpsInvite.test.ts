import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { saveAcceptedPerpsInvite } from './acceptedPerpsInvite';

const mockSetAcceptedInviteReferralCode = jest.fn<
  Promise<void>,
  [{ walletId: string; referralCode: string }]
>(async () => undefined);
const mockErrorLog = jest.fn<void, [string]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: {
      perp: {
        setAcceptedInviteReferralCode: (params: {
          walletId: string;
          referralCode: string;
        }) => mockSetAcceptedInviteReferralCode(params),
      },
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

  it('stores the code for the wallet', async () => {
    await saveAcceptedPerpsInvite({ referralCode: 'R7EKUT', walletId: 'hd-1' });

    expect(mockSetAcceptedInviteReferralCode).toHaveBeenCalledWith({
      walletId: 'hd-1',
      referralCode: 'R7EKUT',
    });
    expect(mockErrorLog).not.toHaveBeenCalled();
  });

  it('logs only the error kind when the write fails, without throwing', async () => {
    mockSetAcceptedInviteReferralCode.mockRejectedValueOnce(
      new OneKeyLocalError('storage full for R7EKUT'),
    );

    await expect(
      saveAcceptedPerpsInvite({ referralCode: 'R7EKUT', walletId: 'hd-1' }),
    ).resolves.toBeUndefined();

    expect(mockErrorLog).toHaveBeenCalledTimes(1);
    const line = String(mockErrorLog.mock.calls[0][0]);
    expect(line).toContain('Failed to save the accepted Perps invite');
    expect(line).toContain('OneKeyLocalError');
    expect(line).not.toContain('R7EKUT');
    expect(line).not.toContain('storage full');
  });
});
