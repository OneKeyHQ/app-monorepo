export const WEB_MODAL_SIZE_TRANSITION =
  'max-width .25s cubic-bezier(0.4, 0, 0.2, 1), max-height .25s cubic-bezier(0.4, 0, 0.2, 1)';

const WEB_MODAL_BOUNCE_IN = `opacity .25s cubic-bezier(0.175, 0.885, 0.32, 1.275), transform .25s cubic-bezier(0.175, 0.885, 0.32, 1.275), ${WEB_MODAL_SIZE_TRANSITION}`;
const WEB_MODAL_EASE_OUT = `opacity .2s cubic-bezier(0, 0, 0.2, 1), transform .2s cubic-bezier(0, 0, 0.2, 1), ${WEB_MODAL_SIZE_TRANSITION}`;

export interface IWebModalAnimatedElement {
  isConnected?: boolean;
  offsetWidth?: number;
  offsetHeight?: number;
  style: {
    opacity?: string;
    transition?: string;
    transform?: string;
    maxWidth?: string;
    maxHeight?: string;
  };
}

// MODAL_ANIMATED_VIEW_REF_LIST is indexed by root route and never cleared on
// unmount, and the root route below may not be a modal at all (FullScreenPush,
// onboarding, ...). Only morph from a slot that is still mounted and laid out,
// otherwise the size would animate from / to 0x0.
export function canMorphFromWebModal(
  element: IWebModalAnimatedElement | undefined,
): element is IWebModalAnimatedElement {
  return (
    !!element &&
    Boolean(element.isConnected) &&
    (element.offsetWidth ?? 0) > 0 &&
    (element.offsetHeight ?? 0) > 0
  );
}

export function syncWebModalNavigationStyles({
  newIndex,
  isGtMd,
  screenHeight,
  backdrop,
  views,
  disableScaleList,
}: {
  newIndex: number;
  isGtMd: boolean;
  screenHeight: number;
  backdrop: IWebModalAnimatedElement | null | undefined;
  views: Array<IWebModalAnimatedElement | undefined>;
  disableScaleList: Array<boolean | undefined>;
}) {
  if (backdrop) {
    backdrop.style.opacity = isGtMd && newIndex >= 1 ? '1' : '0';
  }

  views.forEach((element, index) => {
    if (!element) {
      return;
    }
    const isHidden = newIndex < index;
    const noScale = Boolean(disableScaleList[index]);

    if (isGtMd) {
      element.style.transition = isHidden
        ? WEB_MODAL_EASE_OUT
        : WEB_MODAL_BOUNCE_IN;
      element.style.opacity = isHidden ? '0' : '1';
      const depth = newIndex - index;
      const peekTransform = `translateY(${-30 * depth}px) scale(${1 - 0.05 * depth})`;
      let nextTransform: string;
      if (noScale) {
        // `disableEnterScaleAnimation` only suppresses THIS modal's own
        // enter/exit scale bounce (depth 0). Once it is pushed into the
        // background (depth > 0) it must still shrink with the standard
        // peek scale, otherwise the stacked card looks inconsistent with
        // every other modal (full-width flush peek instead of an inset card).
        nextTransform = isHidden || depth === 0 ? '' : peekTransform;
      } else {
        nextTransform = isHidden ? 'scale(0.95)' : peekTransform;
      }
      element.style.transform = nextTransform;

      // Mirror of the enter morph: a dismissed modal shrinks back to the
      // size of the modal it was stacked on. Same-size stacks are a no-op.
      // Clear the override when the modal is visible again (pop back).
      const underlying = views[index - 1];
      if (isHidden && canMorphFromWebModal(underlying)) {
        element.style.maxWidth = `${underlying.offsetWidth}px`;
        element.style.maxHeight = `${underlying.offsetHeight}px`;
      } else {
        element.style.maxWidth = '';
        element.style.maxHeight = '';
      }
    } else {
      element.style.opacity = '1';
      element.style.transform = `translateY(${isHidden ? screenHeight : 0}px)`;
      element.style.maxWidth = '';
      element.style.maxHeight = '';
    }
  });
}
