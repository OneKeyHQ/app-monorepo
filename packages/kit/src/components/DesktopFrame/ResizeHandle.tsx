// The sidebar's right edge: drag it to resize; double-click puts the default width back; with it focused, the arrow keys
// move it 10 (Shift: 40) and Home or End jump to the narrowest or widest. While dragging only the CSS width changes, so
// nothing re-renders; it is kept when the pointer lets go.
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import {
  SIDEBAR_WIDTH,
  WIDTH_RANGE,
  clampWidth,
  frame,
  useFrame,
} from './frame';

const INSTANT = 'data-ws-instant';

// A new width lands at once: what is in the sidebar takes it at once too, so a sliding edge would trail behind it. So does what the keyboard does.
export function atOnce(change: () => void) {
  const root = document.documentElement;
  root.toggleAttribute(INSTANT, true);
  change();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => root.removeAttribute(INSTANT)),
  );
}

// At either end the cursor points the one way the edge can still go, as macOS split views do.
const limitOf = (value: number) => {
  if (value <= WIDTH_RANGE.min) return 'min';
  return value >= WIDTH_RANGE.max ? 'max' : '';
};

function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
  if (event.button !== 0) return;
  event.preventDefault();
  const handle = event.currentTarget;
  const root = document.documentElement;
  // While dragging, the width rides on the sidebar's own container: on the page's root, every move would restyle the whole
  // page (about 2ms a frame, against 0.3ms).
  const scope = handle.parentElement ?? root;
  const startX = event.clientX;
  const startWidth = frame.get().width;
  let next = startWidth;
  let limit = limitOf(startWidth);
  handle.setPointerCapture(event.pointerId);
  root.setAttribute('data-ws-resizing', limit);
  root.toggleAttribute(INSTANT, true);
  const onMove = (moveEvent: PointerEvent) => {
    next = clampWidth(startWidth + moveEvent.clientX - startX);
    scope.style.setProperty('--ws-w', `${next}px`);
    if (limitOf(next) !== limit) {
      limit = limitOf(next);
      root.setAttribute('data-ws-resizing', limit);
    }
  };
  const onEnd = () => {
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onEnd);
    handle.removeEventListener('pointercancel', onEnd);
    root.removeAttribute('data-ws-resizing');
    // The width goes back on the root and the container's copy off in the same frame.
    frame.set({ width: next });
    scope.style.removeProperty('--ws-w');
    root.removeAttribute(INSTANT);
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onEnd);
  handle.addEventListener('pointercancel', onEnd);
}

function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
  const { width } = frame.get();
  const step = event.shiftKey ? 40 : 10;
  const target = {
    ArrowLeft: width - step,
    ArrowRight: width + step,
    Home: WIDTH_RANGE.min,
    End: WIDTH_RANGE.max,
  }[event.key];
  if (target === undefined) return;
  event.preventDefault();
  atOnce(() => frame.set({ width: clampWidth(target) }));
}

const reset = () => atOnce(() => frame.set({ width: SIDEBAR_WIDTH }));

export function ResizeHandle() {
  const { width } = useFrame();
  return (
    <div
      className="ws-resize"
      data-at={limitOf(width) || undefined}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={WIDTH_RANGE.min}
      aria-valuemax={WIDTH_RANGE.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
    />
  );
}
