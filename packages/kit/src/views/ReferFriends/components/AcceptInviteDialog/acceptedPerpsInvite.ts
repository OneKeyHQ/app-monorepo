import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

// The Perps account check signs its referral code without asking, so a code
// from a Perps invite link is stored only here: once the user accepted the
// invite and the server bound it, and only for the wallet that accepted it,
// keyed by the address the invite was bound with.
export async function saveAcceptedPerpsInvite({
  referralCode,
  address,
}: {
  referralCode: string;
  address: string;
}) {
  try {
    await backgroundApiProxy.serviceReferralCode.setAcceptedPerpsInviteCode({
      address,
      referralCode,
    });
  } catch (error) {
    // The wallet invite is bound either way; Perps then binds the server
    // code or its default.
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
