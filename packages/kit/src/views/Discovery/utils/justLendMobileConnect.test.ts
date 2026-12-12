/** @jest-environment jsdom */
// cspell:words tronlink
import { JUST_LEND_MOBILE_CONNECT_SCRIPT } from './justLendMobileConnect';

type ITestClick = Pick<
  MouseEvent,
  | 'button'
  | 'cancelable'
  | 'defaultPrevented'
  | 'isTrusted'
  | 'preventDefault'
  | 'stopImmediatePropagation'
  | 'target'
>;

function setup({
  origin = 'https://app.justlend.org',
  topFrame = true,
  hasProvider = true,
} = {}) {
  document.body.innerHTML = `
    <div class="connect-modal-v2 entry-modal-v2">
      <div id="onekey">
        <img data-wallet-id="tron-onekey-tronlink" />
        <span>OneKey &amp; <strong>TronLink</strong></span>
      </div>
      <button id="walletconnect">WalletConnect</button>
    </div>
    <button id="outside">
      <img data-wallet-id="tron-onekey-tronlink" />OneKey &amp; TronLink
    </button>`;
  const request = jest.fn().mockResolvedValue({ code: 200 });
  const addEventListener = jest.fn<
    void,
    ['click', (event: ITestClick) => Promise<void>, boolean]
  >();
  const page = {
    get top(): object | undefined {
      return topFrame ? page : undefined;
    },
    location: { origin },
    $onekey: hasProvider ? { tron: { request } } : undefined,
    addEventListener,
  };

  // Run the same script string the WebView evaluates.
  // eslint-disable-next-line no-new-func, @typescript-eslint/no-implied-eval
  const runScript = new Function('window', JUST_LEND_MOBILE_CONNECT_SCRIPT) as (
    pageWindow: typeof page,
  ) => void;
  runScript(page);
  runScript(page);

  function click(selector: string, overrides: Partial<ITestClick> = {}) {
    const event = {
      target: document.querySelector(selector),
      button: 0,
      cancelable: true,
      defaultPrevented: false,
      isTrusted: true,
      preventDefault: jest.fn(),
      stopImmediatePropagation: jest.fn(),
      ...overrides,
    };
    const result = addEventListener.mock.calls[0]?.[1](event);
    return { event, result };
  }

  return { addEventListener, click, request };
}

describe('JustLend mobile wallet option', () => {
  it('installs once and routes a tap on the relabelled option to OneKey', async () => {
    const { addEventListener, click, request } = setup();
    expect(addEventListener).toHaveBeenCalledTimes(1);
    expect(addEventListener).toHaveBeenCalledWith(
      'click',
      expect.any(Function),
      true,
    );
    const { event, result } = click('#onekey strong');
    await result;
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(event.stopImmediatePropagation).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({ method: 'tron_requestAccounts' });
  });

  it('coalesces taps while authorizing and allows another request after a failure', async () => {
    const { click, request } = setup();
    let rejectRequest = (_error: Error) => {};
    request.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRequest = reject;
        }),
    );
    const firstClick = click('#onekey img');
    const secondClick = click('#onekey');
    await secondClick.result;
    expect(secondClick.event.preventDefault).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
    rejectRequest(new Error('Wallet unavailable'));
    await firstClick.result;
    await click('#onekey').result;
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('leaves other wallet options, other UI and synthetic clicks alone', async () => {
    const { click, request } = setup();
    const clicks = [
      click('#walletconnect'),
      click('#outside img'),
      click('#onekey strong', { isTrusted: false }),
      click('#onekey strong', { defaultPrevented: true }),
    ];
    for (const { event, result } of clicks) {
      await result;
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    document.querySelector('#onekey img')?.removeAttribute('data-wallet-id');
    const unmarkedClick = click('#onekey');
    await unmarkedClick.result;
    expect(unmarkedClick.event.preventDefault).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('applies only to the top frame of the exact HTTPS origin', () => {
    for (const options of [
      { origin: 'https://app.justlend.org.example.com' },
      { origin: 'http://app.justlend.org' },
      { topFrame: false },
    ]) {
      expect(setup(options).addEventListener).not.toHaveBeenCalled();
    }
  });

  it('preserves the website click if the OneKey provider is unavailable', async () => {
    const { click, request } = setup({ hasProvider: false });
    const { event, result } = click('#onekey');
    await result;
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
});
