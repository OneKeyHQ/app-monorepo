/* oxlint-disable import-js/order */
// fix missing setimmediate on react-dom
// eslint-disable-next-line import-js/order
import 'setimmediate';

// eslint-disable-next-line import-js/order
import { createRoot } from 'react-dom/client';

import { SentryErrorBoundaryFallback } from '@onekeyhq/kit/src/components/ErrorBoundary';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  initSentry,
  withSentryHOC,
} from '@onekeyhq/shared/src/modules3rdParty/sentry';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { loadStandaloneApproval } from '@onekeyhq/shared/src/utils/extensionApproval';

import App from '../App';

initSentry();

const WithSentryHOC = withSentryHOC(App, SentryErrorBoundaryFallback);

function renderApp() {
  const root = globalThis.document.querySelector('#root');
  if (!root) throw new OneKeyLocalError('No root element found!');
  const render = () => createRoot(root).render(<WithSentryHOC />);
  if (platformEnv.isExtensionUiStandaloneWindow) {
    void loadStandaloneApproval(globalThis.location.hash).then(render, () => {
      globalThis.window.close();
    });
    return;
  }
  render();
}

export default renderApp;
