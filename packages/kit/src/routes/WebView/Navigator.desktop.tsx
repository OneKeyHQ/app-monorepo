// A website opened over the page lies beside the sidebar, whatever its width and also while it is hidden.
import { useLayoutEffect } from 'react';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { WebViewNavigator as SharedNavigator } from './Navigator.tsx';

const INSET = '[data-testid="webview-overlay-inset"]';

export function WebViewNavigator() {
  useLayoutEffect(() => {
    document
      .querySelector<HTMLElement>(INSET)
      ?.style.setProperty('left', 'var(--ws-now)');
  });
  return <SharedNavigator />;
}
