import { useLayoutEffect, useRef } from 'react';
import type { ReactElement } from 'react';

import { YStack } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export function ExternalOwnerRetainedView({
  scopeKey,
  ownerToken,
  pending,
  pendingContent,
  disableRetainedContent,
  children,
}: {
  scopeKey: string;
  ownerToken?: string;
  pending: boolean;
  pendingContent?: ReactElement;
  disableRetainedContent?: (content: ReactElement) => ReactElement;
  children: ReactElement;
}) {
  const committed = useRef<
    | {
        scopeKey: string;
        ownerToken: string;
        content: ReactElement;
      }
    | undefined
  >(undefined);
  useLayoutEffect(() => {
    if (!pending && ownerToken) {
      committed.current = { scopeKey, ownerToken, content: children };
    }
  }, [children, ownerToken, pending, scopeKey]);

  const previous = committed.current;
  const retain = Boolean(pending && previous?.scopeKey === scopeKey);
  const formKey = retain ? previous?.ownerToken : ownerToken;
  return (
    <>
      <YStack
        key={`${scopeKey}|${formKey ?? ''}`}
        display={retain ? 'none' : 'flex'}
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
        pointerEvents={retain ? 'none' : 'auto'}
        aria-hidden={retain}
      >
        {retain && previous
          ? (disableRetainedContent?.(previous.content) ?? previous.content)
          : children}
      </YStack>
      {retain ? (pendingContent ?? children) : null}
    </>
  );
}
