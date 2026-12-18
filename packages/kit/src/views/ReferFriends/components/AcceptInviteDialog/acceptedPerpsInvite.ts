import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

// The Perps account check signs the stored referral code without asking, so a
// code from a Perps invite link is stored only here: after the user accepted
// the invite, and only for the wallet that accepted it.
export async function saveAcceptedPerpsInvite({
  referralCode,
  walletId,
}: {
  referralCode: string;
  walletId: string;
}) {
  try {
    await backgroundApiProxy.simpleDb.perp.setAcceptedInviteReferralCode({
      walletId,
      referralCode,
    });
  } catch (error) {
    // The wallet invite is bound either way; Perps then binds its default.
    const { name, className, code } = toPlainErrorObject(error);
    defaultLogger.app.error.log(
      `Failed to save the accepted Perps invite: ${JSON.stringify({
        name,
        className,
        code,
      })}`,
    );
  }
}
