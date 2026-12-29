import type { IModalFlowNavigatorConfig } from '@onekeyhq/components';
import { LazyLoadPage } from '@onekeyhq/kit/src/components/LazyLoadPage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EIntercomRoutes } from '@onekeyhq/shared/src/routes/intercom';
import type { IIntercomParamList } from '@onekeyhq/shared/src/routes/intercom';

const SupportHome = LazyLoadPage(() => import('../pages/SupportHome'));
const SupportMessages = LazyLoadPage(() => import('../pages/SupportMessages'));
const SupportHelp = LazyLoadPage(() => import('../pages/SupportHelp'));
const SupportConversation = LazyLoadPage(
  () => import('../pages/SupportConversation'),
);

// On web, desktop and the extension these pages draw their header inside the
// page (SupportPageHeader). The navigation bar is off from the route's first
// frame, so it does not show while the lazy page loads either.
const pushedPageOptions = platformEnv.isNative
  ? undefined
  : { headerShown: false };

export const IntercomRouter: IModalFlowNavigatorConfig<
  EIntercomRoutes,
  IIntercomParamList
>[] = [
  {
    name: EIntercomRoutes.Home,
    component: SupportHome,
    modalContentMaxWidth: 420,
    modalContentMaxHeight: 740,
  },
  {
    name: EIntercomRoutes.Messages,
    component: SupportMessages,
    modalContentMaxWidth: 420,
    modalContentMaxHeight: 740,
  },
  {
    name: EIntercomRoutes.Help,
    component: SupportHelp,
    options: pushedPageOptions,
    modalContentMaxWidth: 420,
    modalContentMaxHeight: 740,
  },
  {
    name: EIntercomRoutes.Conversation,
    component: SupportConversation,
    options: pushedPageOptions,
    modalContentMaxWidth: 420,
    modalContentMaxHeight: 740,
  },
];
