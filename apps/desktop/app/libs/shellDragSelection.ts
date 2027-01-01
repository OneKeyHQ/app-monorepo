export function installShellDragSelection(document: Document) {
  const view = document.defaultView;
  if (!view) return;

  let pressed: EventTarget | null = null;
  const reset = () => {
    pressed = null;
  };
  document.addEventListener(
    'pointerdown',
    (event) => {
      // Shift-click extends the existing selection, even into padding.
      pressed = event.button === 0 && !event.shiftKey ? event.target : null;
    },
    true,
  );
  document.addEventListener('pointerup', reset, true);
  document.addEventListener('pointercancel', reset, true);
  view.addEventListener('blur', reset);

  document.addEventListener('selectstart', (event) => {
    const { target } = event;
    // Chromium targets the text node for a press on glyphs, but the
    // element for a press in its padding or other empty space.
    if (
      target !== pressed ||
      !(target instanceof view.HTMLElement) ||
      target.isContentEditable ||
      target.closest('input, textarea, select')
    ) {
      return;
    }

    event.preventDefault();
    // Cancelling selectstart also cancels clearing the previous selection.
    document.getSelection()?.removeAllRanges();
  });
}
