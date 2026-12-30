import { useCallback, useMemo, useRef, useState } from 'react';

import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { getSendTxMessageCommittedText } from '../sendTxMessageUtils';

// A commit is one native round trip; this only runs out when the message holds
// a U+2006 that the user entered, which no commit removes.
const COMMIT_TIMEOUT_MS = 500;
const COMMIT_POLL_MS = 16;

// The iOS pinyin keyboard keeps typed text as marked text until the input
// loses focus, and React Native reports it no differently from committed text.
// So the message may still be composing only while its input is focused on
// iOS; anywhere else it is what the user entered.
export function useSendTxMessageComposition() {
  const [isComposing, setIsComposing] = useState(false);
  const isComposingRef = useRef(false);

  const inputProps = useMemo(() => {
    if (!platformEnv.isNativeIOS) return undefined;
    const setComposing = (value: boolean) => {
      isComposingRef.current = value;
      setIsComposing(value);
    };
    return {
      onFocus: () => setComposing(true),
      // Not onBlur: Form.Field replaces that one with its own.
      onEndEditing: () => setComposing(false),
    };
  }, []);

  // Has the keyboard commit a composing message before it is submitted: a
  // press on a button leaves the focus, and so the composition, as it is.
  // Resolves false when the message did not commit to what it read as while
  // composing; the input is blurred by then and shows what it does hold.
  // Whether the message is sent at all is the caller's to know: a send keeps
  // the mode it started in, whatever the field shows by now.
  const commitComposition = useCallback(async (getMessage: () => string) => {
    if (!isComposingRef.current) return true;
    const committedText = getSendTxMessageCommittedText(getMessage());
    if (getMessage() === committedText) return true;
    dismissKeyboard();
    const deadline = Date.now() + COMMIT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await timerUtils.wait(COMMIT_POLL_MS);
      if (getMessage() === committedText) return true;
    }
    return false;
  }, []);

  return { isComposing, inputProps, commitComposition };
}
