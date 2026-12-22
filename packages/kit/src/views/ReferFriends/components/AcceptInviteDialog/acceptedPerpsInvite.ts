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

// A Perps invite no wallet could take, after the user chose "Create Wallet":
// the link's code, held until the invite dialog of the wallet created next
// binds it. Memory of this UI runtime only: nothing is stored for Perps
// before a bind, and a restart or another extension window starts without it.
let perpsInviteForNewWallet: string | undefined;

// The latest invite decides: one from another page drops an earlier Perps one.
export function holdPerpsInviteForNewWallet(referralCode: string | undefined) {
  perpsInviteForNewWallet = referralCode || undefined;
}

// The `onBound` for the new wallet's bind: set only when the code it binds is
// the held link code (letter case aside, as the install referral matches a
// bound code), so any other code binds the wallet invite alone.
export function getHeldPerpsInviteOnBound({
  referralCode,
  address,
}: {
  referralCode: string;
  address: string | undefined;
}): (() => Promise<void>) | undefined {
  const heldCode = perpsInviteForNewWallet;
  if (
    !heldCode ||
    !address ||
    heldCode.toLowerCase() !== referralCode.toLowerCase()
  ) {
    return undefined;
  }
  return async () => {
    // One "Create Wallet" covers one wallet.
    if (perpsInviteForNewWallet === heldCode) {
      perpsInviteForNewWallet = undefined;
    }
    await saveAcceptedPerpsInvite({ referralCode: heldCode, address });
  };
}
