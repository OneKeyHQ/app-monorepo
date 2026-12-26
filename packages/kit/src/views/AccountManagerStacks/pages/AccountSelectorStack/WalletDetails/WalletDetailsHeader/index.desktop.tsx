// The account window's title, with a line under it where what is picked decides for the site in view too.
import { useEffect, useSyncExternalStore } from 'react';
import type { ComponentProps } from 'react';

import { SizableText } from '@onekeyhq/components';
import { accountWindow } from '@onekeyhq/kit/src/views/Discovery/desktop/accountWindow';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { WalletDetailsHeader as SharedHeader } from './index.tsx';

export function WalletDetailsHeader(
  props: ComponentProps<typeof SharedHeader>,
) {
  const opened = useSyncExternalStore(
    accountWindow.subscribe,
    accountWindow.get,
  );
  useEffect(() => () => accountWindow.closed(), []);
  return (
    <>
      <SharedHeader {...props} />
      {opened?.line ? (
        <SizableText
          testID="account-selector-site-note"
          px="$5"
          pb="$2"
          size="$bodyMd"
          color="$textSubdued"
        >
          {opened.line}
        </SizableText>
      ) : null}
    </>
  );
}
