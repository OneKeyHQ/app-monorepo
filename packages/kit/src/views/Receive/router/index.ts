import type { IModalFlowNavigatorConfig } from '@onekeyhq/components';
import type { IModalReceiveParamList } from '@onekeyhq/shared/src/routes';
import { EModalReceiveRoutes } from '@onekeyhq/shared/src/routes';

import { LazyLoadPage } from '../../../components/LazyLoadPage';

const ReceiveToken = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/ReceiveToken'),
);
const ReceiveHistory = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/ReceiveHistory'),
);
const CreateInvoice = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/CreateInvoice'),
);
const ReceiveInvoice = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/ReceiveInvoice'),
);

const TokenSelector = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/AssetSelector/pages/TokenSelector'),
);

const AggregateTokenSelector = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/AssetSelector/pages/AggregateTokenSelector'),
);

const ReceiveSelectNetwork = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/ReceiveSelectNetwork'),
);

const DeriveTypesAddress = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/WalletAddress/pages/DeriveTypesAddress'),
);

const BtcAddresses = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/BtcAddresses'),
);

const BtcFindAddress = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/BtcFindAddress'),
);

const BtcCoins = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/BtcCoins'),
);

const ReceiveSelector = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/ReceiveSelector'),
);

const ExchangeOpenRedirect = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/Receive/pages/ExchangeOpenRedirect'),
);

const FiatCryptoBuyModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/FiatCrypto/pages/Buy'),
);

// The Buy page's order entry points (header icon, banner) push these by
// name; without them here the taps are dropped when Buy was entered from
// the Receive selector.
const FiatCryptoHeadlessBuyOrdersModal = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/FiatCrypto/pages/HeadlessBuy/Orders'),
);

const FiatCryptoHeadlessBuyOrderDetailModal = LazyLoadPage(
  () =>
    import('@onekeyhq/kit/src/views/FiatCrypto/pages/HeadlessBuy/OrderDetail'),
);

export const ModalReceiveStack: IModalFlowNavigatorConfig<
  EModalReceiveRoutes,
  IModalReceiveParamList
>[] = [
  {
    name: EModalReceiveRoutes.ReceiveToken,
    component: ReceiveToken,
    // Opened from Earn, it dims the Earn window under it as a window over a
    // page does
    options: ({ route }) =>
      (
        route.params as
          | IModalReceiveParamList[EModalReceiveRoutes.ReceiveToken]
          | undefined
      )?.source === 'earn'
        ? { stackBackdrop: 'separate' }
        : {},
  },
  {
    name: EModalReceiveRoutes.ReceiveHistory,
    component: ReceiveHistory,
  },
  {
    name: EModalReceiveRoutes.CreateInvoice,
    component: CreateInvoice,
  },
  {
    name: EModalReceiveRoutes.ReceiveInvoice,
    component: ReceiveInvoice,
  },
  {
    name: EModalReceiveRoutes.ReceiveSelectToken,
    component: TokenSelector,
  },
  {
    name: EModalReceiveRoutes.ReceiveSelectAggregateToken,
    component: AggregateTokenSelector,
  },
  {
    name: EModalReceiveRoutes.ReceiveSelectNetwork,
    component: ReceiveSelectNetwork,
  },
  {
    name: EModalReceiveRoutes.ReceiveSelectDeriveAddress,
    component: DeriveTypesAddress,
  },
  {
    name: EModalReceiveRoutes.BtcAddresses,
    component: BtcAddresses,
  },
  {
    name: EModalReceiveRoutes.BtcFindAddress,
    component: BtcFindAddress,
  },
  {
    name: EModalReceiveRoutes.BtcCoins,
    component: BtcCoins,
  },
  {
    name: EModalReceiveRoutes.ReceiveSelector,
    component: ReceiveSelector,
  },
  {
    name: EModalReceiveRoutes.BuyModal,
    component: FiatCryptoBuyModal,
  },
  {
    name: EModalReceiveRoutes.HeadlessBuyOrders,
    component: FiatCryptoHeadlessBuyOrdersModal,
  },
  {
    name: EModalReceiveRoutes.HeadlessBuyOrderDetail,
    component: FiatCryptoHeadlessBuyOrderDetailModal,
  },
  {
    name: EModalReceiveRoutes.DeriveTypesAddress,
    component: DeriveTypesAddress,
  },
  {
    name: EModalReceiveRoutes.ExchangeOpenRedirect,
    component: ExchangeOpenRedirect,
  },
];
