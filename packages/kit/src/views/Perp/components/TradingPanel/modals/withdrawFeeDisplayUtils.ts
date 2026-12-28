import { BigNumber } from 'bignumber.js';

import {
  type IUsdcWithdrawDestinationConfig,
  type IUsdcWithdrawFeeQuote,
  USDC_WITHDRAW_GAS_RESERVE,
  WITHDRAW_FEE,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';

export function formatUsdcWithdrawFeeText({
  feeQuote,
  reserve,
  includeReserve,
  isReserveEstimate = false,
  baseFee = 0,
  isPreview = false,
}: {
  feeQuote: IUsdcWithdrawFeeQuote | undefined;
  reserve: string | undefined;
  includeReserve: boolean;
  isReserveEstimate?: boolean;
  baseFee?: number;
  isPreview?: boolean;
}) {
  const components = (feeQuote?.components ?? []).filter(
    (component) => !includeReserve || component.kind !== 'hyperEvmGas',
  );
  let total = components.reduce(
    (sum, component) => sum.plus(component.amount),
    new BigNumber(baseFee),
  );
  let isLessThan = components.some(
    (component) => component.kind === 'hyperEvmGas',
  );
  const isEstimate =
    isPreview ||
    (includeReserve && (isReserveEstimate || !reserve)) ||
    components.some(
      (component) => component.kind !== 'hyperEvmGas' && component.isEstimate,
    );

  if (includeReserve) {
    const gas = new BigNumber(reserve ?? USDC_WITHDRAW_GAS_RESERVE);
    total = total.plus(gas);
    isLessThan ||= gas.lte(USDC_WITHDRAW_GAS_RESERVE);
  }
  let prefix = '';
  if (isEstimate) {
    prefix = '≈ ';
  } else if (isLessThan) {
    prefix = '< ';
  }
  return `${prefix}$${total.toFixed(2)}`;
}

// Only a quote returned for this form can confirm the displayed forwarding fee.
// A previous quote and the per-chain fallback are both preview-only.
export function getWithdrawFeeState({
  destination,
  route,
  routeReady,
  quote,
  cachedQuote,
  reserve,
}: {
  destination: IUsdcWithdrawDestinationConfig;
  route: 'bridge' | 'cctp';
  routeReady: boolean;
  quote?: IUsdcWithdrawFeeQuote;
  cachedQuote?: IUsdcWithdrawFeeQuote;
  reserve?: { reserve: string; isEstimate: boolean };
}) {
  const hyperEvm = destination.transferType === 'hyperEvm';
  const cctp = !hyperEvm && route === 'cctp';
  const includeReserve = hyperEvm || cctp;
  const forwarding = cctp
    ? quote?.components.find((item) => item.kind === 'cctpForwarding')
    : undefined;
  const feeConfirmed =
    !cctp || Boolean(forwarding?.amount && !forwarding.isEstimate);
  const ready =
    (hyperEvm || routeReady) &&
    (includeReserve
      ? Boolean(reserve && !reserve.isEstimate)
      : destination.supportsLegacyBridge) &&
    feeConfirmed;
  const displayQuote = cctp ? (quote ?? cachedQuote) : undefined;
  let baseFee = 0;
  if (!hyperEvm && !displayQuote) {
    baseFee = cctp ? destination.fallbackFee : WITHDRAW_FEE;
  }
  const feeText = formatUsdcWithdrawFeeText({
    feeQuote: displayQuote,
    baseFee,
    includeReserve,
    reserve: reserve?.reserve,
    isPreview: !ready,
  });
  return { feeText, ready, cctpFee: forwarding?.amount, feeConfirmed };
}
