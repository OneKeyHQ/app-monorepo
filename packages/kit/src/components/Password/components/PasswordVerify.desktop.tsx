// The desktop's lock screen has a passcode field of its own; anywhere else the passcode is asked for by the shared one.
import type { ComponentProps } from 'react';

import { LockField } from '@onekeyhq/kit/src/provider/Container/AppStateLockContainer/desktop/LockField';
import { EPasswordMode } from '@onekeyhq/shared/types/password';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import SharedVerify from './PasswordVerify.tsx';

// @ts-ignore The same.
export type { IPasswordVerifyForm } from './PasswordVerify.tsx';

export default function PasswordVerify(
  props: ComponentProps<typeof SharedVerify>,
) {
  return props.inAppStateLock &&
    props.passwordMode === EPasswordMode.PASSWORD ? (
    <LockField {...props} />
  ) : (
    <SharedVerify {...props} />
  );
}
