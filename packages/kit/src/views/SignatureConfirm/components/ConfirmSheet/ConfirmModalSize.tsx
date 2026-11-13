import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { useNavigation, useRoute } from '@react-navigation/core';

import { useMedia } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';

import type { NavigationProp, ParamListBase } from '@react-navigation/core';
import type { LayoutChangeEvent } from 'react-native';

// Desktop and web: the confirmation's modal is 440 wide and as tall as its content, 640 at most (the modal itself also
// stops at 90 % of the window, and the rows scroll under the fixed button).
const MODAL_WIDTH = 440;
const MODAL_MAX_HEIGHT = 640;
// Until the page has measured itself, the modal opens at about the height of the confirmation's skeleton (S1.1), which
// has no Show more line (44 high).
const OPENING_HEIGHT = 296;
// The modal's header (HeaderView) is 52 high on desktop and web.
const HEADER_HEIGHT = 52;
// In a window already open, the footer's button is the window's own: a 38 pill (the medium button), at least 120 wide.
export const CONFIRM_WIDE_BUTTON = {
  h: 38,
  minWidth: 120,
  px: '$3.5',
} as const;

function getModalHeaderProps(height: number) {
  return {
    modalContentMaxWidth: MODAL_WIDTH,
    modalContentMaxHeight: height,
    // A click outside does nothing: leaving is ✕ or Reject.
    dismissOnOverlayPress: false,
  };
}

type IConfirmModal = {
  isActive: boolean;
  // The page lays itself out across a window already open (its rows, values and footer).
  isWide: boolean;
  onFooterLayout: (event: LayoutChangeEvent) => void;
};

const ConfirmModalContext = createContext<IConfirmModal | undefined>(undefined);

// The page a site's request lands on shows the confirmation's skeleton and measures it; the confirmation that replaces it
// in the same modal starts from that height, so the modal eases once, from the skeleton to the request.
let openingHandoff: { requestId: string | number; height: number } | undefined;

// Whether the confirmation goes into a window that is already open: after another page in its modal (a send's form), or
// over another modal. It keeps that window's size then; only a request opened on its own sizes its window to itself.
// Read once, as the page opens: the window doesn't change size under it.
function useOpensInOpenWindow() {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const route = useRoute();
  const [isInOpenWindow] = useState(() => {
    const stackIndex =
      navigation
        .getState()
        ?.routes.findIndex((item) => item.key === route.key) ?? 0;
    if (stackIndex > 0) {
      return true;
    }
    let root = navigation;
    let parent = root.getParent<NavigationProp<ParamListBase>>();
    while (parent) {
      root = parent;
      parent = root.getParent<NavigationProp<ParamListBase>>();
    }
    const modals = root
      .getState()
      ?.routes.filter(
        (item) =>
          item.name === ERootRoutes.Modal ||
          item.name === ERootRoutes.iOSFullScreen,
      );
    return (modals?.length ?? 0) > 1;
  });
  return isInOpenWindow;
}

function keepIfSame(next: number) {
  return (current: number | undefined) =>
    current !== undefined && Math.abs(current - next) < 1 ? current : next;
}

// The confirmation's modal size on desktop and web, with the new layout's dev setting on. Its height is the header, the
// content and the footer, each measured on its own, so the modal easing to a new height never feeds back into what it
// measures.
export function useConfirmModalSize(
  isEnabled: boolean,
  {
    requestId,
    isOpening,
  }: {
    // The site's request, shared by the page it lands on and the confirmation that replaces it.
    requestId?: string | number;
    isOpening?: boolean;
  } = {},
) {
  const { gtMd } = useMedia();
  const isMeasuring = !platformEnv.isNative && gtMd;
  const isActive = isEnabled && isMeasuring;
  const isInOpenWindow = useOpensInOpenWindow();
  const isWide = isActive && isInOpenWindow;
  const [contentHeight, setContentHeight] = useState<number>();
  const [footerHeight, setFooterHeight] = useState<number>();
  const [startHeight] = useState(() =>
    !isOpening && requestId && openingHandoff?.requestId === requestId
      ? openingHandoff.height
      : OPENING_HEIGHT,
  );
  const isMeasured = contentHeight !== undefined && footerHeight !== undefined;
  const height =
    contentHeight !== undefined && footerHeight !== undefined
      ? Math.min(
          MODAL_MAX_HEIGHT,
          Math.ceil(HEADER_HEIGHT + contentHeight + footerHeight),
        )
      : startHeight;
  useEffect(() => {
    if (isOpening && isMeasured && requestId && !isWide) {
      openingHandoff = { requestId, height };
    }
  }, [height, isMeasured, isOpening, isWide, requestId]);
  const headerProps = useMemo(() => {
    if (!isActive) {
      return undefined;
    }
    // In a window already open, the page keeps the window's size and its title leans left, as the window's other pages.
    return isWide
      ? {
          dismissOnOverlayPress: false,
          headerTitleAlign: 'left' as const,
        }
      : getModalHeaderProps(height);
  }, [height, isActive, isWide]);
  const scrollProps = useMemo(
    () =>
      isMeasuring && !isWide
        ? {
            onContentSizeChange: (_width: number, next: number) =>
              setContentHeight(keepIfSame(next)),
          }
        : undefined,
    [isMeasuring, isWide],
  );
  const onFooterLayout = useCallback((event: LayoutChangeEvent) => {
    setFooterHeight(keepIfSame(event.nativeEvent.layout.height));
  }, []);
  const contextValue = useMemo(
    () => (isMeasuring ? { isActive, isWide, onFooterLayout } : undefined),
    [isActive, isMeasuring, isWide, onFooterLayout],
  );
  // The page keeps the modal's width while the modal eases to it from the one it was pushed over (a send's form), so its
  // lines are laid out once instead of again as the modal narrows.
  const bodyProps = useMemo(
    () =>
      isActive && !isWide
        ? ({
            width: '100%',
            maxWidth: MODAL_WIDTH,
            alignSelf: 'center',
          } as const)
        : undefined,
    [isActive, isWide],
  );
  return { headerProps, scrollProps, contextValue, bodyProps, isWide };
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

// On the confirmation's page in a window already open: its rows, values and footer lay themselves out across it.
export function useIsConfirmWide() {
  return Boolean(useContext(ConfirmModalContext)?.isWide);
}

// The confirmation's footer in the desktop modal: it reports its height, and on the new page its button runs across. In a
// window already open, the button sits at the bottom right, where the page before kept its own (a send's Next), and what
// SignGuard says sits at its left.
export function useConfirmModalFooterProps(isNewLayout: boolean) {
  const modal = useContext(ConfirmModalContext);
  return useMemo(() => {
    if (!modal) {
      return undefined;
    }
    if (!modal.isActive || !isNewLayout) {
      return { onLayout: modal.onFooterLayout };
    }
    if (modal.isWide) {
      return {
        onLayout: modal.onFooterLayout,
        pt: '$4',
        buttonContainerProps: {
          $gtMd: {
            ml: 0,
            flex: 1,
            justifyContent: 'flex-end',
            alignItems: 'center',
          },
        },
      } as const;
    }
    return {
      onLayout: modal.onFooterLayout,
      $gtMd: { flexDirection: 'column', alignItems: 'stretch' } as const,
      buttonContainerProps: { $gtMd: { ml: 0 } },
    };
  }, [isNewLayout, modal]);
}
