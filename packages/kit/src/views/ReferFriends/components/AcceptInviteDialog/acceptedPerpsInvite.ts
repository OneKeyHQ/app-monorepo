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
// the link's code, held for the wallet setup that finishes next. Memory of
// this UI runtime only: nothing is stored for Perps before a bind, and a
// restart or another extension window starts without it.
let perpsInviteForNewWallet: { code: string; setupKey?: string } | undefined;

// The latest invite decides: one from another page drops an earlier Perps one.
export function holdPerpsInviteForNewWallet(referralCode: string | undefined) {
  perpsInviteForNewWallet = referralCode ? { code: referralCode } : undefined;
}

// One "Create Wallet" covers one wallet setup: the first setup to ask owns the
// code from then on and is the only one that gets it. A setup after it gets
// none, whatever the first one did with its invite dialog.
export function claimPerpsInviteForWalletSetup(setupKey: string) {
  const held = perpsInviteForNewWallet;
  if (!held) return undefined;
  held.setupKey ??= setupKey;
  return held.setupKey === setupKey ? held.code : undefined;
}

// The `onBound` of that setup's invite dialog: set only when the code it binds
// is the link's code (letter case aside, as the install referral matches a
// bound code), so any other code binds the wallet invite alone.
export function getPerpsInviteOnBound({
  perpsInviteCode,
  referralCode,
  address,
}: {
  perpsInviteCode: string | undefined;
  referralCode: string;
  address: string | undefined;
}): (() => Promise<void>) | undefined {
  if (
    !perpsInviteCode ||
    !address ||
    perpsInviteCode.toLowerCase() !== referralCode.toLowerCase()
  ) {
    return undefined;
  }
  return () =>
    saveAcceptedPerpsInvite({ referralCode: perpsInviteCode, address });
}
