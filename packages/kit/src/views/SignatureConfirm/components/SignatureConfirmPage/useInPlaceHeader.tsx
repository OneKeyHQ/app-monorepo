import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { overlayStore } from '@onekeyfe/react-native-native-overlay';
import {
  useNavigation,
  useNavigationState,
  useRoute,
} from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  SizableText,
  glassBarItem,
  useBackHandler,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SIGNATURE_CONFIRM_TITLE_ALIGN } from './SignatureConfirmHeaderTitle';
import { SignGuardHeaderLeftButton, SignGuardPushTitle } from './SignGuardPush';

// The header's left button as each platform draws it: iOS 26 takes a modal's left button from its own items, not
// headerLeft.
export function getHeaderLeftProps(button: ReactElement) {
  return platformEnv.isNativeIOS26Plus
    ? { unstable_headerLeftItems: () => [glassBarItem(button)] }
    : { headerLeft: () => button };
}

// A menu or a dialog over the page takes Esc for itself. It goes as the key goes down, so as the key comes up the modal,
// which closes then, would find nothing over it and close the request too: the key's way up ends here. (The modal's own
// way to tell is a capture on the window, which the app's resize wrapper drops.)
export function useOverlayTakesEsc(isEnabled: boolean) {
  useEffect(() => {
    if (platformEnv.isNative || !isEnabled || typeof document === 'undefined') {
      return undefined;
    }
    let isTaken = false;
    const onKeyDown = (event: KeyboardEvent) => {
      // The overlays' own listener comes first, and prevents what they take. A key held down repeats after they have gone.
      if (event.key === 'Escape' && event.defaultPrevented) {
        isTaken = true;
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isTaken) {
        isTaken = false;
        event.stopImmediatePropagation();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keyup', onKeyUp, true);
    };
  }, [isEnabled]);
}

// A page pushed in place of the request goes back as its ‹ does. With a keyboard, Esc does; on the request it closes
// and rejects, as the modal already does, and a dialog or menu over the page takes Esc first. Android's back, the
// gesture or the key, does too (A2.1).
export function useInPlaceBack({
  isInPlace,
  goBack,
}: {
  isInPlace: boolean;
  goBack: () => void;
}) {
  useEffect(() => {
    if (platformEnv.isNative || !isInPlace || typeof document === 'undefined') {
      return undefined;
    }
    const handleKey = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        overlayStore.resolveBack().kind !== 'pass'
      ) {
        return;
      }
      // Kept from the modal, whose own Esc would close the request.
      event.stopPropagation();
      if (event.type === 'keyup') {
        goBack();
      }
    };
    // On the document, ahead of the modal's own listener on the window: the window's listeners lose their capture flag
    // to the app's resize wrapper, so a capture there would run after the modal's.
    document.addEventListener('keydown', handleKey, true);
    document.addEventListener('keyup', handleKey, true);
    return () => {
      document.removeEventListener('keydown', handleKey, true);
      document.removeEventListener('keyup', handleKey, true);
    };
  }, [goBack, isInPlace]);
  const handleBack = useCallback(() => {
    goBack();
    return true;
  }, [goBack]);
  useBackHandler(handleBack, platformEnv.isNativeAndroid && isInPlace);
}

// The header of a page whose other pages open in place of the request (the network fee's choices, its data…): the
// request's own title, and, over a page pushed in its place, that page's with ‹ back to the request.
export function useInPlaceHeader({
  isEnabled,
  renderRequestTitle,
  pushedPage,
}: {
  isEnabled: boolean;
  renderRequestTitle: () => ReactNode;
  // Depth 2 is a page pushed over another (the choices' custom fields).
  pushedPage?: { title: string; onBack: () => void; depth?: number };
}) {
  const intl = useIntl();
  const navigation = useNavigation();
  const route = useRoute();
  // Pushed over another page of its stack (a send's form in the desktop modal), the request's own left button is ‹ back
  // to that page; opened on its own, it is ✕.
  const isOverPage = useNavigationState(
    (state) =>
      (state?.routes.findIndex((item) => item.key === route.key) ?? 0) > 0,
  );
  const isInPlace = Boolean(pushedPage);
  const backRef = useRef(pushedPage?.onBack);
  backRef.current = pushedPage?.onBack;
  // Back to the request from a page pushed in its place, or from the request to the page under it.
  const goBack = useCallback(() => {
    if (backRef.current) {
      backRef.current();
      return;
    }
    navigation.goBack();
  }, [navigation]);
  // Before the page's own Esc, which would otherwise go back as well.
  useOverlayTakesEsc(isEnabled);
  useInPlaceBack({ isInPlace, goBack });
  // Header options stay set once given, so once a page has opened in place the left button is always stated: the
  // request's own button (‹ over a page, else ✕) comes back explicitly as that page closes.
  const [hasOpened, setHasOpened] = useState(false);
  if (isInPlace && !hasOpened) {
    setHasOpened(true);
  }
  const pushedTitle = pushedPage?.title;
  const depth = isInPlace ? (pushedPage?.depth ?? 1) : 0;
  return useMemo(() => {
    if (!isEnabled) {
      return undefined;
    }
    // The title is always the same switch, so the site's mark and the change to a pushed page's title both animate. It
    // sits centered over the site on the phone, and leans left in a modal.
    const titleProps = {
      headerTitle: () => (
        <SignGuardPushTitle
          depth={depth}
          request={renderRequestTitle()}
          details={<SizableText size="$headingLg">{pushedTitle}</SizableText>}
        />
      ),
      headerTitleAlign: SIGNATURE_CONFIRM_TITLE_ALIGN,
    };
    if (!hasOpened) {
      return titleProps;
    }
    return {
      ...titleProps,
      ...getHeaderLeftProps(
        <SignGuardHeaderLeftButton
          isBack={isInPlace || isOverPage}
          backLabel={intl.formatMessage({ id: ETranslations.global_back })}
          closeLabel={intl.formatMessage({ id: ETranslations.global_close })}
          onBack={goBack}
          onClose={() => navigation.goBack()}
        />,
      ),
    };
  }, [
    depth,
    goBack,
    hasOpened,
    intl,
    isEnabled,
    isInPlace,
    isOverPage,
    navigation,
    pushedTitle,
    renderRequestTitle,
  ]);
}
