// PROTO(wide-sidebar) — the app's account picture, drawn on the spot. The app's own waits for a worker to send it, which
// the system slows down while the window is covered: the place then stayed grey for seconds. One takes about 0.4 ms.
import createAvatar from 'ethereum-blockies-base64';

import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { AccountAvatar } from '../AccountAvatar';

import type { IAccountAvatarProps } from '../AccountAvatar';

const drawn = new Map<string, string>();
const draw = (id: string) => {
  const uri = drawn.get(id) ?? createAvatar(id);
  drawn.set(id, uri);
  return uri;
};

export function WhoAvatar({
  account,
  dbAccount,
  indexedAccount,
  ...props
}: IAccountAvatarProps) {
  const single = account ?? dbAccount;
  // The same one the app draws it from.
  const id = (
    indexedAccount?.idHash ??
    indexedAccount?.id ??
    single?.address ??
    ''
  ).replaceAll(':', '');
  // An external wallet's account shows that wallet's own logo.
  const isExternal =
    !indexedAccount &&
    single &&
    accountUtils.isExternalAccount({ accountId: single.id });
  if (!id || isExternal) {
    return (
      <AccountAvatar
        {...props}
        account={account}
        dbAccount={dbAccount}
        indexedAccount={indexedAccount}
      />
    );
  }
  return <AccountAvatar {...props} src={draw(id)} />;
}
