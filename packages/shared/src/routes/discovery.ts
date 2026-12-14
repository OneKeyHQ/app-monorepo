export enum EDiscoveryModalRoutes {
  GachaAllPacks = 'GachaAllPacks',
  GachaCollection = 'GachaCollection',
  GachaPack = 'GachaPack',
  GachaDemo = 'GachaDemo',
  MobileTabList = 'MobileTabList',
  SearchModal = 'SearchModal',
  BookmarkListModal = 'BookmarkListModal',
  HistoryListModal = 'HistoryListModal',
}

export const MAX_GACHA_PACK_QUANTITY = 10;

export type IGachaDemoPack = {
  id?: string;
  onChainPackId?: string;
  slug: string;
  name: string;
  price: string;
};

export type IDiscoveryModalParamList = {
  [EDiscoveryModalRoutes.GachaDemo]:
    | { selectedSlug?: string; quantity?: number }
    | undefined;
  [EDiscoveryModalRoutes.GachaAllPacks]: { packs: IGachaDemoPack[] };
  [EDiscoveryModalRoutes.GachaCollection]: undefined;
  [EDiscoveryModalRoutes.GachaPack]: {
    pack: IGachaDemoPack;
    openOnEntry?: boolean;
    quantity?: number;
  };
  [EDiscoveryModalRoutes.MobileTabList]: undefined;
  [EDiscoveryModalRoutes.SearchModal]: {
    tabId?: string;
    useCurrentWindow?: boolean;
    url: string;
  };
  [EDiscoveryModalRoutes.BookmarkListModal]: undefined;
  [EDiscoveryModalRoutes.HistoryListModal]: undefined;
};
