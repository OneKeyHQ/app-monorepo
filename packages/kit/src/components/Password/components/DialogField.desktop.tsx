// The passcode's field in the dialog (container/PasswordVerifyPromptMount.desktop.tsx). The finger is asked for first, with the
// system's own prompt; the field tells the dialog when it is its turn.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { ComponentProps } from 'react';

import { EPasswordVerifyStatus } from '@onekeyhq/shared/types/password';

import { PassField } from './PassField.desktop';

// Only there in the dialog.
export const TurnContext = createContext<(() => void) | undefined>(undefined);

// The finger is asked for at once; when it was not by then, it will not be.
const GIVE_UP = 600;

export function DialogField(
  props: Omit<ComponentProps<typeof PassField>, 'variant'>,
) {
  const onTurn = useContext(TurnContext);
  const { isEnable, status, onBiologyAuth } = props;
  const [asked, setAsked] = useState<'no' | 'yes' | 'never'>('no');
  const ask = useCallback(() => {
    setAsked('yes');
    return onBiologyAuth();
  }, [onBiologyAuth]);
  useEffect(() => {
    const timer = setTimeout(
      () => setAsked((was) => (was === 'no' ? 'never' : was)),
      GIVE_UP,
    );
    return () => clearTimeout(timer);
  }, []);
  const [wasBusy, setWasBusy] = useState(false);
  if (status.value === EPasswordVerifyStatus.VERIFYING && !wasBusy)
    setWasBusy(true);
  // The finger can't be asked for, was not, or did not do: refused, not known, or its prompt closed.
  const isTurn =
    !isEnable ||
    asked === 'never' ||
    status.value === EPasswordVerifyStatus.ERROR ||
    status.value === EPasswordVerifyStatus.RETRY ||
    (wasBusy && status.value === EPasswordVerifyStatus.DEFAULT);
  useEffect(() => {
    if (isTurn) onTurn?.();
  }, [isTurn, onTurn]);
  return <PassField {...props} variant="dialog" onBiologyAuth={ask} />;
}
