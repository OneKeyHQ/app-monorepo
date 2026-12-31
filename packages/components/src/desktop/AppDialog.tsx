// The desktop's dialog that asks one thing and may be left: a title with an × beside it, what is asked, and its button in a
// <DialogFoot>, from wherever in it that button is worked out. One that has to be answered is an alert dialog, which this is not.
// It is in the app's own overlay, above every dialog and the hardware stage and under the lock, which also keeps the focus in
// and gives it back.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { OverlayView } from '@onekeyfe/react-native-native-overlay';
import { createPortal } from 'react-dom';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { Glyph } from './Glyph';
import { Button } from './ui/button';

import type {
  IOverlayAnimation,
  IOverlayRequestDismissReason,
} from '@onekeyfe/react-native-native-overlay';

const ANIMATION: IOverlayAnimation = {
  // The card moves by itself (dialogCss.ts), as it may come later than what is behind it.
  enter: { type: 'none' },
  exit: { type: 'none' },
  backdrop: {
    motion: {
      type: 'timing',
      timing: { durationMs: 150, easing: [0, 0, 0.58, 1] },
    },
  },
};
const BACKDROP = { color: 'var(--bgBackdrop)', dismissOnPress: true };

const FootContext = createContext<HTMLElement | null | undefined>(undefined);

// What is at the foot of the dialog it is in.
export function DialogFoot({ children }: { children: ReactNode }) {
  const foot = useContext(FootContext);
  // A button that is nowhere to be seen would be hard to find out about.
  if (foot === undefined)
    throw new OneKeyLocalError('DialogFoot is not in an AppDialog');
  return foot && createPortal(children, foot);
}

// As high as what is in it, said in pixels: only from one number to another can CSS go smoothly, and from wherever it is when
// that changes again on the way.
function DialogBody({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const insideRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let was = 0;
    // It is told before anything is painted, so what has come is never seen over the foot.
    const observer = new ResizeObserver(([{ borderBoxSize }]) => {
      const body = ref.current;
      const high = borderBoxSize[0].blockSize;
      if (!body || high === was) return;
      body.toggleAttribute('data-shrinks', high < was);
      body.style.height = `${high}px`;
      was = high;
    });
    if (insideRef.current) observer.observe(insideRef.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="ws-dialog-body">
      <div ref={insideRef}>{children}</div>
    </div>
  );
}

export function AppDialog({
  title,
  isOpen,
  onClose,
  onGone,
  waiting,
  children,
}: {
  title: string;
  isOpen: boolean;
  // By the × or Escape. A click beside it does nothing, or what was typed would be lost by it.
  onClose: () => void;
  // It has left the screen.
  onGone?: () => void;
  // It is not its turn yet: only what is behind it is there, darkened. Escape or a click then must lead out of that.
  waiting?: { onSkip: () => void };
  children: ReactNode;
}) {
  const isWaiting = Boolean(waiting);
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (isWaiting) return undefined;
    const focus = () =>
      (ref.current?.querySelector('input') ?? ref.current)?.focus();
    focus();
    // The overlay takes the focus itself when it is on top again, as after the lock, and when what is beside the card is clicked.
    const overlay = ref.current?.closest('[data-onekey-overlay-entry]');
    const onFocus = (event: Event) => {
      if (event.target === overlay) focus();
    };
    overlay?.addEventListener('focusin', onFocus);
    return () => overlay?.removeEventListener('focusin', onFocus);
  }, [isWaiting]);
  const onDismiss = useCallback(
    (reason: IOverlayRequestDismissReason) => {
      if (waiting) waiting.onSkip();
      else if (reason === 'back') onClose();
    },
    [waiting, onClose],
  );
  return (
    <OverlayView
      visible={isOpen}
      level="secure"
      animation={ANIMATION}
      backdrop={BACKDROP}
      dismissOnBackPress
      onRequestDismiss={onDismiss}
      onClose={onGone}
    >
      <div
        ref={ref}
        className="ws-dialog"
        data-ws-reset=""
        role="dialog"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-waiting={isWaiting ? '' : undefined}
        data-leaving={isOpen ? undefined : ''}
      >
        <header className="ws-dialog-head">
          <h2 id={titleId}>{title}</h2>
          {/* A plain button of the desktop's own: it has the DOM's test id. */}
          {/* oxlint-disable-next-line onekey/require-testid */}
          <Button
            data-testid="dialog-close"
            className="ws-dialog-close"
            variant="ghost"
            size="icon-sm"
            aria-label="Close"
            onClick={onClose}
          >
            <Glyph name="close" />
          </Button>
        </header>
        <FootContext.Provider value={foot}>
          <DialogBody>{children}</DialogBody>
        </FootContext.Provider>
        <footer ref={setFoot} className="ws-dialog-foot" />
      </div>
    </OverlayView>
  );
}
