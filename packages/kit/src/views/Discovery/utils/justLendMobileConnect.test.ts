import { JUST_LEND_MOBILE_PROVIDER_SCRIPT } from './justLendMobileConnect';

const officialOrigin = 'https://app.justlend.org';
const oneKeyTron = { isOneKey: true, request: jest.fn() };

function setup({ origin = officialOrigin, topFrame = true } = {}) {
  const page = {
    top: {} as object,
    location: { origin },
    $onekey: { tron: oneKeyTron } as { tron: unknown } | undefined,
    tron: undefined as unknown,
  };
  if (topFrame) page.top = page;

  // Evaluate the same script the native WebView injects.
  // eslint-disable-next-line no-new-func, @typescript-eslint/no-implied-eval
  const evaluate = new Function('window', JUST_LEND_MOBILE_PROVIDER_SCRIPT) as (
    pageWindow: typeof page,
  ) => void;
  return { page, inject: () => evaluate(page) };
}

describe('JustLend mobile TRON provider discovery', () => {
  it('exposes the existing OneKey provider without requesting an account', () => {
    const { page, inject } = setup();
    inject();
    inject();
    expect(page.tron).toBe(oneKeyTron);
    expect(oneKeyTron.request).not.toHaveBeenCalled();
  });

  it('preserves a provider already exposed on window.tron', () => {
    const { page, inject } = setup();
    const existing = { request: jest.fn() };
    page.tron = existing;
    inject();
    expect(page.tron).toBe(existing);
  });

  it('can retry after the native provider initializes', () => {
    const { page, inject } = setup();
    page.$onekey = undefined;
    inject();
    expect(page.tron).toBeUndefined();
    page.$onekey = { tron: oneKeyTron };
    inject();
    expect(page.tron).toBe(oneKeyTron);
  });

  it('requires the injected OneKey TRON provider', () => {
    const { page, inject } = setup();
    page.$onekey = { tron: { request: jest.fn() } };
    inject();
    expect(page.tron).toBeUndefined();
  });

  it.each([
    { origin: 'http://app.justlend.org' },
    { origin: 'https://app.justlend.org.example.com' },
    { origin: 'https://app.justlend.org:444' },
    { topFrame: false },
  ])('leaves the provider unchanged for %o', (options) => {
    const { page, inject } = setup(options);
    inject();
    expect(page.tron).toBeUndefined();
  });
});
