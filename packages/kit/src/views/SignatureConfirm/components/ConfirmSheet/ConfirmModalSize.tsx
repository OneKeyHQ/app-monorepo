import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { useMedia } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { LayoutChangeEvent } from 'react-native';

// Desktop and web: the confirmation's modal is 440 wide and as tall as its content, 640 at most (the modal itself also
// stops at 90 % of the window, and the rows scroll under the fixed button).
const MODAL_WIDTH = 440;
const MODAL_MAX_HEIGHT = 640;
// Until the page has measured itself, the modal opens at about the height of the confirmation's skeleton (S1.1).
const OPENING_HEIGHT = 340;
// The modal's header (HeaderView) is 52 high on desktop and web.
const HEADER_HEIGHT = 52;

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
  onFooterLayout: (event: LayoutChangeEvent) => void;
};

const ConfirmModalContext = createContext<IConfirmModal | undefined>(undefined);

// The page a site's request lands on shows the confirmation's skeleton and measures it; the confirmation that replaces it
// in the same modal starts from that height, so the modal eases once, from the skeleton to the request.
let openingHandoff: { requestId: string | number; height: number } | undefined;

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
    if (isOpening && isMeasured && requestId) {
      openingHandoff = { requestId, height };
    }
  }, [height, isMeasured, isOpening, requestId]);
  const headerProps = useMemo(
    () => (isActive ? getModalHeaderProps(height) : undefined),
    [height, isActive],
  );
  const scrollProps = useMemo(
    () =>
      isMeasuring
        ? {
            onContentSizeChange: (_width: number, next: number) =>
              setContentHeight(keepIfSame(next)),
          }
        : undefined,
    [isMeasuring],
  );
  const onFooterLayout = useCallback((event: LayoutChangeEvent) => {
    setFooterHeight(keepIfSame(event.nativeEvent.layout.height));
  }, []);
  const contextValue = useMemo(
    () => (isMeasuring ? { isActive, onFooterLayout } : undefined),
    [isActive, isMeasuring, onFooterLayout],
  );
  // The page keeps the modal's width while the modal eases to it from the one it was pushed over (a send's form), so its
  // lines are laid out once instead of again as the modal narrows.
  const bodyProps = useMemo(
    () =>
      isActive
        ? ({
            width: '100%',
            maxWidth: MODAL_WIDTH,
            alignSelf: 'center',
          } as const)
        : undefined,
    [isActive],
  );
  return { headerProps, scrollProps, contextValue, bodyProps };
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

// The confirmation's footer in the desktop modal: it reports its height, and on the new page its button runs across.
export function useConfirmModalFooterProps(isNewLayout: boolean) {
  const modal = useContext(ConfirmModalContext);
  return useMemo(() => {
    if (!modal) {
      return undefined;
    }
    if (!modal.isActive || !isNewLayout) {
      return { onLayout: modal.onFooterLayout };
    }
    return {
      onLayout: modal.onFooterLayout,
      $gtMd: { flexDirection: 'column', alignItems: 'stretch' } as const,
      buttonContainerProps: { $gtMd: { ml: 0 } },
    };
  }, [isNewLayout, modal]);
}
