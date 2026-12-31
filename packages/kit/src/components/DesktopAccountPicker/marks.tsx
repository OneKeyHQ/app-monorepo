// What there is to say of a wallet beside its name: what kind it is, then how it is now. Its picture is left alone. The kinds
// are grey and solid, how it is has a color and is outlined, so the two are not taken for each other.
import { EFirmwareType } from '@onekeyfe/hd-shared';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useWalletLocalSecretEnvelopeIssue } from '../LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import { getWalletAvatarProvider } from '../WalletAvatar/getWalletAvatarProvider';

import { isNotBackedUp } from './walletKind';
import { useWords } from './words';

import type { IGroup } from './types';
import type { IWords } from './words';

type IStatus = { tone: 'bad' | 'care' | 'here'; says: string };
type IKind = {
  id: 'google' | 'apple' | 'bitcoin' | 'qrSolid';
  says: string;
};

// Only the worst is said. The rest is over its accounts, with what can be done (Notices.tsx).
function useStatus(
  group: IGroup,
  connected: boolean,
  words: IWords,
): IStatus | undefined {
  const { wallet } = group;
  const unreadable = useWalletLocalSecretEnvelopeIssue({ walletId: wallet.id });
  if (unreadable) return { tone: 'bad', says: words.walletUnavailable };
  if (wallet.deprecated) {
    return { tone: 'care', says: words.deviceReset };
  }
  if (isNotBackedUp(group)) return { tone: 'care', says: words.notBackedUp };
  return connected ? { tone: 'here', says: words.connected } : undefined;
}

function kindsOf({ wallet }: IGroup, words: IWords) {
  const kinds: IKind[] = [];
  if (wallet.isKeyless) {
    kinds.push(
      getWalletAvatarProvider(wallet) === EOAuthSocialLoginProvider.Google
        ? { id: 'google', says: 'Google' }
        : { id: 'apple', says: 'Apple' },
    );
  }
  if (wallet.firmwareTypeAtCreated === EFirmwareType.BitcoinOnly) {
    kinds.push({ id: 'bitcoin', says: words.bitcoinOnly });
  }
  if (accountUtils.isQrWallet({ walletId: wallet.id })) {
    kinds.push({ id: 'qrSolid', says: words.qrCode });
  }
  return kinds;
}

const SIGNS: Record<IStatus['tone'], IGlyph> = {
  bad: 'stopped',
  care: 'attention',
  here: 'plug',
};
export function useMarks(group: IGroup, connected: boolean) {
  const words = useWords();
  const status = useStatus(group, connected, words);
  const kinds = kindsOf(group, words);
  return {
    // In words, for who points at it or listens.
    said: [...kinds, ...(status ? [status] : [])].map(({ says }) => says),
    marks:
      kinds.length || status ? (
        <span
          className="tw:flex tw:shrink-0 tw:items-center tw:gap-1"
          aria-hidden
        >
          {kinds.map(({ id }) => (
            <Glyph
              key={id}
              name={id}
              className="ws-pick-kind tw:size-3.5 tw:shrink-0"
            />
          ))}
          {status ? (
            <span
              data-tone={status.tone}
              className="ws-pick-sign tw:flex tw:shrink-0"
            >
              <Glyph name={SIGNS[status.tone]} className="tw:size-4" />
            </span>
          ) : null}
        </span>
      ) : null,
  };
}
