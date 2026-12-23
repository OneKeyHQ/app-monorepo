import type { IModalFlowNavigatorConfig } from '@onekeyhq/components';
import { LazyLoadPage } from '@onekeyhq/kit/src/components/LazyLoadPage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IAccountManagerStacksParamList } from '@onekeyhq/shared/src/routes';
import { EAccountManagerStacksRoutes } from '@onekeyhq/shared/src/routes/accountManagerStacks';

const AccountSelectorStackPage = LazyLoadPage(
  () => import('../pages/AccountSelectorStack/AccountSelectorStackV2'),
  undefined,
  undefined,
  false,
);

const ExportPrivateKeys = LazyLoadPage(
  () => import('../pages/ExportKeys/ExportPrivateKeys'),
);

const BatchCreateAccountForm = LazyLoadPage(
  () => import('../pages/BatchCreateAccount/BatchCreateAccountForm'),
);

const BatchCreateAccountPreview = LazyLoadPage(
  () => import('../pages/BatchCreateAccount/BatchCreateAccountPreview'),
);

const HardwareHomeScreenModal = LazyLoadPage(
  () => import('../pages/HardwareHomeScreen/HardwareHomeScreenModal'),
);

const HardwareThemeDemoModal = LazyLoadPage(
  () => import('../pages/HardwareHomeScreen/HardwareThemeDemoModal'),
);

const PageResolveSameWallets = LazyLoadPage(
  () => import('../pages/PageResolveSameWallets'),
);

const BotWalletManager = LazyLoadPage(
  () => import('../pages/BotWalletManager'),
);

const PrivacyNetworks = LazyLoadPage(() => import('../pages/PrivacyNetworks'));

export const AccountManagerStacks: IModalFlowNavigatorConfig<
  EAccountManagerStacksRoutes,
  IAccountManagerStacksParamList
>[] = [
  {
    name: EAccountManagerStacksRoutes.AccountSelectorStack,
    component: AccountSelectorStackPage,
    options: ({ route }) => ({
      headerShown: false,
      // Opened from a window that asks for it, it dims that window as a
      // window over a page does
      ...((
        route.params as
          | IAccountManagerStacksParamList[EAccountManagerStacksRoutes.AccountSelectorStack]
          | undefined
      )?.dimWindowUnder
        ? { stackBackdrop: 'separate' as const }
        : undefined),
    }),
    // Web-only. This screen visually behaves like a popover; the default
    // modal `scale(0.95) -> 1` bouncy enter animation makes avatars,
    // right-edge action buttons, and other row content appear to jump
    // outward during the overshoot. Disable scale so it only fades in.
    disableEnterScaleAnimation: true,
  },
  {
    name: EAccountManagerStacksRoutes.ExportPrivateKeysPage,
    component: ExportPrivateKeys,
  },
  {
    name: EAccountManagerStacksRoutes.BatchCreateAccountForm,
    component: BatchCreateAccountForm,
  },
  {
    name: EAccountManagerStacksRoutes.BatchCreateAccountPreview,
    component: BatchCreateAccountPreview,
  },
  {
    name: EAccountManagerStacksRoutes.HardwareHomeScreenModal,
    component: HardwareHomeScreenModal,
  },
  ...(platformEnv.isDev && platformEnv.isWeb
    ? [
        {
          name: EAccountManagerStacksRoutes.HardwareThemeDemoModal,
          component: HardwareThemeDemoModal,
          modalContentMaxHeight: 544,
        },
      ]
    : []),
  {
    name: EAccountManagerStacksRoutes.PageResolveSameWallets,
    component: PageResolveSameWallets,
  },
  {
    name: EAccountManagerStacksRoutes.BotWalletManager,
    component: BotWalletManager,
  },
  {
    name: EAccountManagerStacksRoutes.PrivacyNetworks,
    component: PrivacyNetworks,
  },
];
