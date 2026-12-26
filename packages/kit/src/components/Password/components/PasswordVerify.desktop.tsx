// PROTO(unlock) — dev-only: the new lock screen's passcode field. Delete this file with
// packages/kit/src/components/ProtoUnlock; everywhere else it is the shared one.
import type { ComponentProps } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EPasswordMode } from '@onekeyhq/shared/types/password';

import { Field } from '../../ProtoUnlock/Field';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import CurrentVerify from './PasswordVerify.tsx';

export type { IPasswordVerifyForm } from '../../ProtoUnlock/Field';

export default function PasswordVerify(
  props: ComponentProps<typeof CurrentVerify>,
) {
  return platformEnv.isDev &&
    props.inAppStateLock &&
    props.passwordMode === EPasswordMode.PASSWORD ? (
    <Field {...props} />
  ) : (
    <CurrentVerify {...props} />
  );
}
