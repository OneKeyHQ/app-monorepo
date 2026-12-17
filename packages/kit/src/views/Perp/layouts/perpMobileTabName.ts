export enum ETabName {
  Positions = 'Positions',
  OpenOrders = 'OpenOrders',
  Balances = 'Balances',
  SwapProOpenOrders = 'SwapProOpenOrders',
  SwapOrderHistory = 'SwapOrderHistory',
}

// Info panel tabs shown under the mobile Perps trading form, in order.
export const PERP_MOBILE_INFO_TABS = [
  ETabName.Positions,
  ETabName.OpenOrders,
  ETabName.Balances,
] as const;

export type IPerpMobileInfoTab = (typeof PERP_MOBILE_INFO_TABS)[number];

export function getMobileInfoPanelTab(tab: string): IPerpMobileInfoTab {
  if (tab === 'Balances') return ETabName.Balances;
  if (tab === 'OpenOrders') return ETabName.OpenOrders;
  return ETabName.Positions;
}
