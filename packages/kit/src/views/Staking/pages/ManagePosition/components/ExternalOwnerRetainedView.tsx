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
  fill,
  children,
}: {
  scopeKey: string;
  ownerToken?: string;
  pending: boolean;
  pendingContent?: ReactElement;
  disableRetainedContent?: (content: ReactElement) => ReactElement;
  // Takes its parent's height, as the page it wraps would: a window's
  // columns scroll inside a bound they would otherwise outgrow
  fill?: boolean;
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
        flex={fill && !retain ? 1 : undefined}
        minHeight={fill && !retain ? 0 : undefined}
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
