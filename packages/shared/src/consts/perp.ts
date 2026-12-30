import { HYPERLIQUID_REFERRAL_CODE } from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type { IHex } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { presetNetworksMap } from '../config/presetNetworks';
import numberUtils from '../utils/numberUtils';
import timerUtils from '../utils/timerUtils';

export const HYPER_LIQUID_ORIGIN = 'https://app.hyperliquid.xyz';
export const HYPER_LIQUID_WEBVIEW_TRADE_URL = `${HYPER_LIQUID_ORIGIN}/trade?isOneKeyBuiltInPerpView=true`;
export const WEBVIEW_PERP_TRADE_INITIAL_WAIT_MS = 2000;
export const WEBVIEW_PERP_TRADE_REQUEST_TTL_MS = 60_000;

export const PERPS_ROUTE_PATH = '/perps';
export const DEFAULT_PERPS_SLIPPAGE = 0.08;
export const PERP_USER_FUNDING_HISTORY_LIMIT = 2000;
export const HYPERLIQUID_AGENT_CREDENTIAL_PREFIX = 'hyperliquid-agent';
export { HYPERLIQUID_REFERRAL_CODE };
export const HYPERLIQUID_AGENT_TTL_DEFAULT = timerUtils.getTimeDurationMs({
  month: 1,
});
export enum EHyperLiquidAgentName {
  Official = '',
  OneKeyAgent1 = 'OneKeyAgent1',
  OneKeyAgent2 = 'OneKeyAgent2',
  OneKeyAgent3 = 'OneKeyAgent3',
  // Desktop = 'OneKey-Desktop',
  // iOS = 'OneKey-iOS',
  // Android = 'OneKey-Android',
  // Web = 'OneKey-Web',
  // Extension = 'OneKey-Extension',
}
export const HYPER_LIQUID_CUSTOM_LOCAL_STORAGE_V2_PRESET = {
  'hyperliquid.pending_referral_code': {
    value: `"${HYPERLIQUID_REFERRAL_CODE}"`, // 1KGO
    skipIfExists: false,
  },
};

export const FALLBACK_BUILDER_ADDRESS =
  '0x9b12E858dA780a96876E3018780CF0D83359b0bb' as IHex;

export const FALLBACK_MAX_BUILDER_FEE = 50;

export const PERPS_EMPTY_ADDRESS =
  '0x0000000000000000000000000000000000000000' as IHex;

// 'id': 'evm--42161',
export const PERPS_NETWORK_ID: string = presetNetworksMap.arbitrum.id;
export const PERPS_ETH_NETWORK_ID: string = presetNetworksMap.eth.id;
// 'chainId': '42161',
export const PERPS_EVM_CHAIN_ID_NUM: string =
  presetNetworksMap.arbitrum.chainId;
// '0xa4b1'
export const PERPS_EVM_CHAIN_ID_HEX: `0x${string}` = numberUtils.numberToHex(
  PERPS_EVM_CHAIN_ID_NUM,
  {
    prefix0x: true,
  },
) as `0x${string}`;

export const PERPS_USER_FILLS_TIME_RANGE = timerUtils.getTimeDurationMs({
  day: 15,
});

export const PERPS_HISTORY_FILLS_URL = 'https://hypurrscan.io/address/';
export const PERPS_TWAP_HISTORY_URL = `${HYPER_LIQUID_ORIGIN}/twapHistory/`;
export const PERPS_FUNDING_HISTORY_URL = `${HYPER_LIQUID_ORIGIN}/fundingHistory/`;

/**
 * Filtered transaction types in account ledger history
 *
 * These types are not displayed in the Account tab because:
 * - spotTransfer: Spot account transfers, not relevant to Perp account balance
 * - vaultDeposit/vaultWithdraw/vaultDistribution: Vault operations, not direct user actions
 * - vaultLeaderCommission: Vault leader commission, automatic distribution
 * - spotGenesis: System initialization, not user operations
 * - cStakingTransfer: C-Staking transfers, not Perp account operations
 */
export const PERPS_FILTERED_LEDGER_TYPES = new Set<string>([
  'spotTransfer',
  'vaultDistribution',
  'vaultWithdraw',
  'vaultDeposit',
  'spotGenesis',
  'cStakingTransfer',
  'vaultLeaderCommission',
  'rewardsClaim',
]);

// Disable wallet binding on perps page
export const DISABLE_PERPS_WALLET_BIND = false;

// Perps config fetch retry
export const PERPS_CONFIG_FETCH_MAX_RETRIES = 3;
export const PERPS_CONFIG_FETCH_RETRY_INTERVAL_MS = 3000;

// How long a deposit that is still being prepared or sent can keep the next one
// out, so that a request nobody ever answers does not do it for good. Longer
// than the 15 minutes after which WalletConnect ends a request by itself.
export const PERPS_DEPOSIT_IN_FLIGHT_LIMIT_MS = timerUtils.getTimeDurationMs({
  minute: 20,
});

// Product-configured fixed fee for Unifold conversion routes. Keep the value
// outside the UI until the supported-assets response exposes a per-route fee.
export const UNIFOLD_THIRD_PARTY_CONVERSION_FEE_PERCENT = 0.25;
