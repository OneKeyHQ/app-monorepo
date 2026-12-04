export function installShellTextSelection(document: Document) {
  document.addEventListener(
    'selectstart',
    (event) => {
      // Chromium starts document-wide Select All on the body. Field-level
      // selection and drags starting on content target their own elements.
      if (event.cancelable && event.target === document.body) {
        event.preventDefault();
      }
    },
    { capture: true },
  );
}
