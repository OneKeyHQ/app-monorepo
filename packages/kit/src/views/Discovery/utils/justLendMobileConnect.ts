// cspell:words tronlink
// The injected provider relabels this wallet option but leaves its TronLink click
// handler in place. Use its icon marker to identify the relabelled option.
export const JUST_LEND_MOBILE_CONNECT_SCRIPT = String.raw`
;(function () {
  if (window.top !== window || window.location.origin !== 'https://app.justlend.org' ||
      window.__onekeyJustLendConnectInstalled) {
    return;
  }
  window.__onekeyJustLendConnectInstalled = true;

  const modalSelector = 'div.connect-modal-v2.entry-modal-v2';
  const iconSelector = '[data-wallet-id="tron-onekey-tronlink"]';
  let requestingAccounts = false;

  window.addEventListener('click', async (event) => {
    if (!event.isTrusted || !event.cancelable || event.defaultPrevented ||
        event.button !== 0 || !(event.target instanceof Element)) {
      return;
    }
    const modal = event.target.closest(modalSelector);
    const provider = window.$onekey?.tron;
    if (!modal || typeof provider?.request !== 'function') {
      return;
    }

    let option = event.target;
    while (option && option !== modal) {
      if (option.textContent.replace(/\s/g, '') === 'OneKey&TronLink' &&
          option.querySelector(iconSelector)) {
        break;
      }
      option = option.parentElement;
    }
    if (!option || option === modal) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    if (requestingAccounts) {
      return;
    }
    requestingAccounts = true;
    try {
      // The provider supplies the account state and the TronLink-compatible reply.
      await provider.request({ method: 'tron_requestAccounts' });
    } catch {
      // Keep the page in place so a later user click can retry.
    } finally {
      requestingAccounts = false;
    }
  }, true);
})();
true;
`;
