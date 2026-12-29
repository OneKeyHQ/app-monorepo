import { ETranslations } from '@onekeyhq/shared/src/locale';

export enum ETabName {
  Positions = 'Positions',
  OpenOrders = 'OpenOrders',
  Balances = 'Balances',
  SwapProOpenOrders = 'SwapProOpenOrders',
  SwapOrderHistory = 'SwapOrderHistory',
}

export const tabNameToTranslationKey: Record<
  ETabName,
  | ETranslations.perp_position_title
  | ETranslations.perp_open_orders_title
  | ETranslations.perp_holdings_tokens
  | ETranslations.Limit_open_order
  | ETranslations.Limit_order_history
> = {
  [ETabName.Positions]: ETranslations.perp_position_title,
  [ETabName.OpenOrders]: ETranslations.perp_open_orders_title,
  [ETabName.Balances]: ETranslations.perp_holdings_tokens,
  [ETabName.SwapProOpenOrders]: ETranslations.Limit_open_order,
  [ETabName.SwapOrderHistory]: ETranslations.Limit_order_history,
};
