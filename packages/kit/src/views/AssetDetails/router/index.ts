import type { IModalFlowNavigatorConfig } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalAssetDetailsParamList } from '@onekeyhq/shared/src/routes/assetDetails';
import { EModalAssetDetailRoutes } from '@onekeyhq/shared/src/routes/assetDetails';

import { LazyLoadPage } from '../../../components/LazyLoadPage';

const NFTDetails = LazyLoadPage(() => import('../pages/NFTDetails'));
const HistoryDetails = LazyLoadPage(
  () => import('../pages/HistoryDetails/HistoryDetails'),
);
const TokenDetails = LazyLoadPage(() => import('../pages/TokenDetails'));
const UTXODetails = LazyLoadPage(() => import('../pages/UTXODetails'));
const MarketDetail = LazyLoadPage(() =>
  platformEnv.isNative
    ? import('../pages/NativeMarketDetail')
    : import('../pages/MarketDetail'),
);
const MarketChart = LazyLoadPage(() => import('../pages/MarketChart'));
const DeFiProtocolDetails = LazyLoadPage(
  () => import('../pages/DeFiProtocolDetails'),
);
const DeFiProtocolAction = LazyLoadPage(
  () => import('../pages/DeFiProtocolAction'),
);
const KytRiskDetail = LazyLoadPage(() => import('../pages/KytRiskDetail'));
const HistoryFilter = LazyLoadPage(
  () => import('../../Home/components/HistoryFilter/HistoryFilterPage'),
);
const HistoryFilterTokens = LazyLoadPage(
  () => import('../../Home/components/HistoryFilter/HistoryFilterTokensPage'),
);

export const ModalAssetDetailsStack: IModalFlowNavigatorConfig<
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList
>[] = [
  {
    name: EModalAssetDetailRoutes.TokenDetails,
    component: TokenDetails,
  },
  {
    name: EModalAssetDetailRoutes.DeFiProtocolDetails,
    component: DeFiProtocolDetails,
  },
  {
    name: EModalAssetDetailRoutes.DeFiProtocolAction,
    component: DeFiProtocolAction,
  },
  {
    name: EModalAssetDetailRoutes.MarketDetail,
    component: MarketDetail,
  },
  {
    name: EModalAssetDetailRoutes.MarketChart,
    component: MarketChart,
  },
  {
    name: EModalAssetDetailRoutes.NFTDetails,
    component: NFTDetails,
  },
  {
    name: EModalAssetDetailRoutes.HistoryDetails,
    component: HistoryDetails,
  },
  {
    name: EModalAssetDetailRoutes.UTXODetails,
    component: UTXODetails,
  },
  {
    name: EModalAssetDetailRoutes.KytRiskDetail,
    component: KytRiskDetail,
  },
  {
    name: EModalAssetDetailRoutes.HistoryFilter,
    component: HistoryFilter,
  },
  {
    name: EModalAssetDetailRoutes.HistoryFilterTokens,
    component: HistoryFilterTokens,
  },
];
