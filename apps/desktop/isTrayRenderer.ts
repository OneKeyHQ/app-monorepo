export function isTrayRenderer() {
  return (
    typeof globalThis.location !== 'undefined' &&
    new URLSearchParams(globalThis.location.search).get('render') === 'tray'
  );
}
