import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';

import { StyleSheet } from 'react-native';

import { useMedia } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Desktop and web: the confirmation lays itself out across the desktop modal, which keeps the size every desktop modal
// has (640 × 640, at most 90 % of the window) however the confirmation opens, a site's request or a send's form going
// on to it. The rows scroll under the fixed button.

// In the desktop modal, the footer's button is the window's own: a 38 pill (the medium button), at least 120 wide.
export const CONFIRM_WIDE_BUTTON_PX = 14;
export const CONFIRM_WIDE_BUTTON = {
  h: 38,
  minWidth: 120,
  px: CONFIRM_WIDE_BUTTON_PX,
} as const;

// In the desktop modal, the page's lines are one device pixel on any screen: a border under 1 px rounds up to one. With
// no lines between its rows, the two that part its groups (under the amount, above the details) read a step darker.
export const CONFIRM_WIDE_LINE = {
  borderTopWidth: 0.5,
  borderTopColor: '$neutral5',
} as const;

// On a small screen the page's lines are the thinnest the screen draws. On the web StyleSheet's hairline is 1 px, two
// device pixels on most screens, so there they are as thin as the modal's.
export const CONFIRM_HAIRLINE_WIDTH = platformEnv.isNative
  ? StyleSheet.hairlineWidth
  : CONFIRM_WIDE_LINE.borderTopWidth;

// The same line standing on its own: a bar on native, where iOS can drop a one-sided hairline border, and a border on the
// web, where a bar that thin can fall between two pixels.
export const CONFIRM_HAIRLINE = platformEnv.isNative
  ? ({ height: CONFIRM_HAIRLINE_WIDTH, bg: '$borderSubdued' } as const)
  : ({
      borderTopWidth: CONFIRM_HAIRLINE_WIDTH,
      borderTopColor: '$borderSubdued',
    } as const);

const MODAL_HEADER_PROPS = {
  // A click outside does nothing: leaving is ✕ or Reject.
  dismissOnOverlayPress: false,
  // The title leans left, as the window's other pages.
  headerTitleAlign: 'left' as const,
};

type IConfirmModal = {
  // The new page lays itself out across the desktop modal (its rows, values and footer).
  isActive: boolean;
};

const ConfirmModalContext = createContext<IConfirmModal | undefined>(undefined);

// The confirmation in the desktop modal on desktop and web, with the new layout's dev setting on.
export function useConfirmModalSize(isEnabled: boolean) {
  const { gtMd } = useMedia();
  const isActive = isEnabled && !platformEnv.isNative && gtMd;
  const contextValue = useMemo(
    () => (isActive ? { isActive } : undefined),
    [isActive],
  );
  return {
    headerProps: isActive ? MODAL_HEADER_PROPS : undefined,
    contextValue,
    isWide: isActive,
  };
}

export function ConfirmModalSizeProvider({
  value,
  children,
}: {
  value: IConfirmModal | undefined;
  children: ReactNode;
}) {
  return (
    <ConfirmModalContext.Provider value={value}>
      {children}
    </ConfirmModalContext.Provider>
  );
}

// On the confirmation's page in the desktop modal: its rows, values and footer lay themselves out across it.
export function useIsConfirmWide() {
  return Boolean(useContext(ConfirmModalContext)?.isActive);
}

// In the desktop modal, a row's value sits far from its label, so it reads a step stronger to hold the line together.
export function useConfirmValueSize() {
  return useIsConfirmWide() ? ('$bodyMdMedium' as const) : ('$bodyMd' as const);
}

// The confirmation's footer in the desktop modal: on the new page its button sits at the bottom right, where a send's
// form keeps its Next, and what SignGuard says sits at its left.
export function useConfirmModalFooterProps(isNewLayout: boolean) {
  const modal = useContext(ConfirmModalContext);
  return useMemo(
    () =>
      modal?.isActive && isNewLayout
        ? ({
            pt: '$4',
            buttonContainerProps: {
              $gtMd: {
                ml: 0,
                flex: 1,
                justifyContent: 'flex-end',
                alignItems: 'center',
              },
            },
          } as const)
        : undefined,
    [isNewLayout, modal],
  );
}
