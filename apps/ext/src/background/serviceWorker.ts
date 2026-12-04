// UI:
// navigator.serviceWorker.register('chrome-extension://{chrome.runtime.id}/js/background.bundle.js');
// navigator.serviceWorker.getRegistration().then( sw => sw.update() )

// BG:
// disable service-worker cache after extension reload.
import platformEnv from '@onekeyhq/shared/src/platformEnv';

function disableCacheInBackground() {
  if (platformEnv.isExtensionBackgroundServiceWorker) {
    const scope = globalThis as typeof globalThis &
      Pick<ServiceWorkerGlobalScope, 'skipWaiting'>;
    scope.addEventListener('install', () => {
      void scope.skipWaiting();
    });
  }
}

export default {
  disableCacheInBackground,
};
