import { getDialogInstances } from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';

import { hasBlockingUpdateOverlay } from './updateDetailsHost';

type IEscapeHandler = (isTop: () => boolean) => void;
const handlers = new Map<IDialogInstance, IEscapeHandler>();
let suppressKeyUp = false;

function stopListeningIfIdle() {
  if (handlers.size) return;
  if (suppressKeyUp) return;
  globalThis.removeEventListener('keydown', onKeyDown, true);
  globalThis.removeEventListener('keyup', onKeyUp, true);
  globalThis.removeEventListener('blur', onBlur);
}

function onBlur() {
  suppressKeyUp = false;
  stopListeningIfIdle();
}

function onKeyUp(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !suppressKeyUp) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  onBlur();
}

function getTopDialog() {
  return getDialogInstances()
    .filter((instance) => instance.isExist())
    .at(-1);
}

function onKeyDown(event: KeyboardEvent) {
  if (
    event.key !== 'Escape' ||
    event.isComposing ||
    event.keyCode === 229 ||
    hasBlockingUpdateOverlay(true)
  ) {
    return;
  }
  const top = getTopDialog();
  const close = top && handlers.get(top);
  if (!close && !suppressKeyUp) return;

  event.preventDefault();
  event.stopImmediatePropagation();
  if (!suppressKeyUp && close) {
    suppressKeyUp = true;
    close(() => getTopDialog() === top && !hasBlockingUpdateOverlay(true));
  }
}

export function registerDesktopUpdateDialogEscape(
  instance: IDialogInstance,
  close: IEscapeHandler,
) {
  handlers.set(instance, close);
  // Window capture runs before the overlay's document capture handler.
  globalThis.addEventListener('keydown', onKeyDown, true);
  globalThis.addEventListener('keyup', onKeyUp, true);
  globalThis.addEventListener('blur', onBlur);
  return () => {
    handlers.delete(instance);
    stopListeningIfIdle();
  };
}
