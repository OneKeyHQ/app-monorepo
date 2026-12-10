/* eslint-disable onekey/no-app-locale-main-thread -- non-React util consumed by jotai actions */
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import { EActionType, EErrorType } from './types';

import type { IToastConfig } from './types';

const t = (id: ETranslations) => () => appLocale.intl.formatMessage({ id });

export const getPerpsActiveAccountChangedMessage = t(
  ETranslations.active_trading_account_changed__msg,
);
export const getPerpsPositionOrAccountChangedMessage = t(
  ETranslations.position_or_account_changed__msg,
);
export const getPerpsOrderChangedMessage = t(
  ETranslations.order_changed_try_again__msg,
);
export const getPerpsTargetMarketDataChangedMessage = t(
  ETranslations.target_market_data_changed__msg,
);
export const getPerpsOrderNoLongerEligibleForChaseMessage = t(
  ETranslations.order_no_longer_eligible_for_chase__msg,
);
export const getPerpsTokenInfoNotFoundMessage = t(
  ETranslations.perp_token_info_not_found__msg,
);
export const getPerpsTradingNotEnabledMessage = t(
  ETranslations.perp_error_enable,
);

export const ERROR_PATTERNS: Record<EErrorType, string[]> = {
  [EErrorType.INVALID_AGENT]: ['User or API Wallet', 'does not exist'],
};

export const ERROR_MESSAGES: Record<EErrorType, () => string> = {
  [EErrorType.INVALID_AGENT]: t(ETranslations.perp_error_enable),
};

export const TOAST_CONFIGS: Record<EActionType, IToastConfig> = {
  [EActionType.PLACE_ORDER]: {
    loading: t(ETranslations.perp_toast_placing_order),
    successTitle: t(ETranslations.perp_toast_order_submitted),
  },

  [EActionType.ORDER_OPEN]: {
    loading: t(ETranslations.perp_toast_placing_order),
    successTitle: t(ETranslations.perp_toast_order_submitted),
  },

  [EActionType.ORDERS_CLOSE]: {
    loading: t(ETranslations.perp_toast_closing_position),
    successTitle: t(ETranslations.perp_toast_order_submitted),
  },

  [EActionType.LIMIT_ORDER_CLOSE]: {
    loading: t(ETranslations.perp_toast_placing_limit_close),
    successTitle: t(ETranslations.perp_toast_placing_limit_close_submit),
  },

  [EActionType.UPDATE_LEVERAGE]: {
    loading: t(ETranslations.perp_toast_upadating_leverage),
    successTitle: (mode: string) =>
      appLocale.intl.formatMessage(
        {
          id: ETranslations.perp_toast_upadating_leverage_sucess,
        },
        {
          type:
            mode === 'Cross'
              ? appLocale.intl.formatMessage({
                  id: ETranslations.perp_trade_cross,
                })
              : appLocale.intl.formatMessage({
                  id: ETranslations.perp_trade_isolated,
                }),
        },
      ),
    successMessage: (mode: string, leverage: number) =>
      appLocale.intl.formatMessage(
        {
          id: ETranslations.perp_toast_upadating_leverage_sucess_msg,
        },
        {
          mode:
            mode === 'Cross'
              ? appLocale.intl.formatMessage({
                  id: ETranslations.perp_trade_cross,
                })
              : appLocale.intl.formatMessage({
                  id: ETranslations.perp_trade_isolated,
                }),
          leverage,
        },
      ),
  },

  [EActionType.UPDATE_ISOLATED_MARGIN]: {
    loading: t(ETranslations.perp_trading_adjust_margin_update),
    successTitle: t(ETranslations.perp_trading_adjust_margin_updated),
  },

  [EActionType.SET_ACCOUNT_MODE]: {
    loading: t(ETranslations.perp_account_mode_updating__msg),
    successTitle: t(ETranslations.perp_account_mode_updated__msg),
  },

  [EActionType.SET_POSITION_TPSL]: {
    loading: t(ETranslations.perp_toast_setting_tp_sl),
    successTitle: t(ETranslations.perp_toast_setting_tp_sl_sucess),
  },

  [EActionType.CANCEL_ORDER]: {
    loading: (count: number) =>
      appLocale.intl.formatMessage(
        {
          id: ETranslations.perp_toast_canceling_order,
        },
        { count },
      ),
    successTitle: t(ETranslations.perp_toast_canceling_order_sucess),
  },

  [EActionType.MODIFY_ORDER]: {
    loading: t(ETranslations.perp_toast_modifying_order),
    successTitle: t(ETranslations.perp_toast_order_modified),
  },

  [EActionType.WITHDRAW]: {
    loading: t(ETranslations.perp_toast_withdraw_loading),
    successTitle: t(ETranslations.perp_toast_withdraw_success),
    successMessage: (amount: string) =>
      appLocale.intl.formatMessage(
        {
          id: ETranslations.perp_toast_withdraw_success_msg,
        },
        { amount },
      ),
  },
};
