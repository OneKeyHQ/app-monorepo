import { EIntercomRoutes } from '@onekeyhq/shared/src/routes/intercom';

jest.mock('@onekeyhq/kit/src/components/LazyLoadPage', () => ({
  LazyLoadPage: () => () => null,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

// The router reads the platform when its module loads.
async function loadRouter(isNative: boolean) {
  let options: Partial<Record<EIntercomRoutes, unknown>> = {};
  await jest.isolateModulesAsync(async () => {
    const { default: platformEnv } =
      await import('@onekeyhq/shared/src/platformEnv');
    platformEnv.isNative = isNative;
    const { IntercomRouter } = await import('./index');
    options = Object.fromEntries(
      IntercomRouter.map((route) => [route.name, route.options]),
    );
  });
  return options;
}

// A page pushed onto the support home draws its header inside the page on web,
// desktop and the extension (see SupportPageHeader). Its navigation bar must
// be off before the lazy page has loaded too, or it shows over the home page
// for that long.
it('keeps the navigation bar of pushed pages off from the first frame on web', async () => {
  const options = await loadRouter(false);
  expect(options[EIntercomRoutes.Conversation]).toEqual({ headerShown: false });
  expect(options[EIntercomRoutes.Help]).toEqual({ headerShown: false });
});

it('leaves pushed pages their navigation bar in the apps', async () => {
  const options = await loadRouter(true);
  expect(options[EIntercomRoutes.Conversation]).toBeUndefined();
  expect(options[EIntercomRoutes.Help]).toBeUndefined();
});
