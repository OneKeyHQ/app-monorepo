import { EModalSettingRoutes } from '@onekeyhq/shared/src/routes';

let mockIsDev = true;
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isDev() {
      return mockIsDev;
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/LazyLoadPage', () => ({
  LazyLoadPage: () => () => null,
}));
jest.mock('../../AddressBook/router', () => ({ ModalAddressBookRouter: [] }));

const galleries = [
  EModalSettingRoutes.SettingDevPerpGalleryModal,
  EModalSettingRoutes.SettingDevCryptoGalleryModal,
  EModalSettingRoutes.SettingDevHardwarePathTestModal,
  EModalSettingRoutes.SettingDevCloudBackupGalleryModal,
  EModalSettingRoutes.SettingDevAuthGalleryModal,
  EModalSettingRoutes.SettingDevKeylessWalletGallery,
  EModalSettingRoutes.SettingDevStorageGalleryModal,
];

afterEach(() => jest.restoreAllMocks());
it.each([
  ['development', true, true],
  ['production', true, false],
  ['development', false, false],
] as const)(
  'exports the actual registry for NODE_ENV=%s / isDev=%s',
  (environment, dev, allowed) => {
    mockIsDev = dev;
    jest.replaceProperty(process.env, 'NODE_ENV', environment);
    let registry: typeof import('./basicModalSettingRouter').BasicModalSettingStack =
      [];
    jest.isolateModules(() => {
      const { keylessMigrationGalleryRouter } = jest.requireActual<
        typeof import('../../../routes/Modal/keylessMigrationGalleryRouter')
      >('../../../routes/Modal/keylessMigrationGalleryRouter');
      const { fullScreenPushRouterPathConfig } = jest.requireActual<
        typeof import('../../../routes/routerPathConfig')
      >('../../../routes/routerPathConfig');
      const galleryPath = fullScreenPushRouterPathConfig.find(
        (route) => route.name === 'KeylessMigrationGallery',
      );
      if (allowed) {
        expect(keylessMigrationGalleryRouter).toMatchObject([
          {
            name: 'KeylessMigrationGallery',
            children: [
              {
                name: 'component-KeylessMigration',
                options: { headerShown: false },
              },
            ],
          },
        ]);
        expect(galleryPath?.children).toEqual([
          { name: 'component-KeylessMigration' },
        ]);
      } else {
        expect(keylessMigrationGalleryRouter).toEqual([]);
        expect(galleryPath).toBeUndefined();
      }
      registry = jest.requireActual<typeof import('./basicModalSettingRouter')>(
        './basicModalSettingRouter',
      ).BasicModalSettingStack;
    });
    const names = registry.map(({ name }) => name);
    expect(names).not.toContain('SettingDevKeylessMigrationGallery');
    for (const name of galleries) expect(names.includes(name)).toBe(allowed);
    expect(names).toContain(
      EModalSettingRoutes.SettingDevDesktopApiProxyTestModal,
    );
  },
);
