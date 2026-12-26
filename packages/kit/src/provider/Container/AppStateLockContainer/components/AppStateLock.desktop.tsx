// PROTO(unlock) — dev-only: the new lock screen. Delete this file with
// packages/kit/src/components/ProtoUnlock; the shipped one stays in AppStateLock.tsx.
import type { ComponentProps } from 'react';

import { ProtoLock } from '@onekeyhq/kit/src/components/ProtoUnlock';
import { useUnlock } from '@onekeyhq/kit/src/components/ProtoUnlock/store';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import CurrentLock from './AppStateLock.tsx';

export default function AppStateLock(
  props: ComponentProps<typeof CurrentLock>,
) {
  const { run } = useUnlock();
  return platformEnv.isDev ? (
    <ProtoLock key={run} {...props} />
  ) : (
    <CurrentLock {...props} />
  );
}
