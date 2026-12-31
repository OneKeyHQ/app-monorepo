// The desktop's lock screen and its dialog have a passcode field of their own; anywhere else the passcode is asked for by the
// shared one.
import { useContext } from 'react';
import type { ComponentProps } from 'react';

import { LockField } from '@onekeyhq/kit/src/provider/Container/AppStateLockContainer/desktop/LockField';
import { EPasswordMode } from '@onekeyhq/shared/types/password';

import { DialogField, TurnContext } from './DialogField.desktop';
// @ts-ignore The explicit extension reaches the shared file instead of this one.
import SharedVerify from './PasswordVerify.tsx';

// @ts-ignore The same.
export type { IPasswordVerifyForm } from './PasswordVerify.tsx';

export default function PasswordVerify(
  props: ComponentProps<typeof SharedVerify>,
) {
  const isInDialog = Boolean(useContext(TurnContext));
  if (props.passwordMode !== EPasswordMode.PASSWORD)
    return <SharedVerify {...props} />;
  if (props.inAppStateLock) return <LockField {...props} />;
  return isInDialog ? <DialogField {...props} /> : <SharedVerify {...props} />;
}
