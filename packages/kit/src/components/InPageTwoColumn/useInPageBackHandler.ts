import { useCallback, useRef } from 'react';

import { useNavigation } from '@react-navigation/native';

import { useBackHandler } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Android's back key and gesture close a page that a tab's layout slides in and
// out the way its own button does. Left to the stack, the page would vanish: its
// screen closes without an animation.
export function useInPageBackHandler(goBack: (() => void) | undefined) {
  const navigation = useNavigation();
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  const handleBack = useCallback(() => {
    if (!goBackRef.current || !navigation.isFocused()) return false;
    goBackRef.current();
    return true;
  }, [navigation]);
  useBackHandler(handleBack, Boolean(platformEnv.isNativeAndroid && goBack));
}
