import BigNumber from 'bignumber.js';

import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IGasAccountQuote } from '@onekeyhq/shared/types/fee';
import type {
  IFetchBuildTxResponse,
  IFetchQuoteResult,
  ISwapGasInfo,
  ISwapTxInfo,
} from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

export function isSwapMegafuelSponsored(gasInfo?: ISwapGasInfo) {
  return Boolean(
    gasInfo?.megafuelEligible?.sponsorable || gasInfo?.payer === 'megafuel',
  );
}

// The batch owner handles a definitive first-leg rejection. Retrying a
// single transaction without its quote could silently charge the user.
export class SwapSequenceReviewRequired extends Error {
  constructor(readonly refreshSponsor: boolean) {
    super('Review the updated swap network fee');
  }
}

type ISwapGasAccountDecision = Pick<
  ISwapGasInfo,
  'payer' | 'gasAccountEligible' | 'gasAccountQuote'
>;

export function isSwapGasAccountSponsored(gasInfo?: ISwapGasAccountDecision) {
  return Boolean(
    gasInfo?.gasAccountEligible === true &&
    gasInfo.payer === 'gasAccount' &&
    gasInfo.gasAccountQuote?.quoteId,
  );
}

export function isSwapGasSponsored(gasInfo?: ISwapGasInfo) {
  return Boolean(
    isSwapGasAccountSponsored(gasInfo) || isSwapMegafuelSponsored(gasInfo),
  );
}

export function getSwapGasAccountSequenceQuote(
  fees: ISwapGasAccountDecision[],
) {
  const [approve] = fees;
  if (
    fees.length === 2 &&
    isSwapGasAccountSponsored(approve) &&
    approve.gasAccountQuote?.sequenceLegCount === 2
  ) {
    return approve.gasAccountQuote;
  }
  return undefined;
}

export function getSwapGasAccountDeadline(quote: IGasAccountQuote) {
  const timestamp = Number(quote.expiresAt);
  if (Number.isFinite(timestamp)) {
    return timestamp > 1e12 ? timestamp : timestamp * 1000;
  }
  return Date.parse(quote.expiresAt);
}

// Only the approve can carry a quote. Remove incomplete decisions before
// either the fee badge, the balance check or the signer can consume them.
export function markSwapGasAccountSequenceFunding<T extends ISwapGasInfo>(
  gasInfos: T[],
  requested = true,
): T[] {
  const quote = requested && getSwapGasAccountSequenceQuote(gasInfos);
  if (
    !gasInfos.some(
      (fee) =>
        fee.gasAccountQuote ||
        fee.gasAccountEligible ||
        fee.payer === 'gasAccount' ||
        fee.gasAccountSequenceFunded,
    )
  ) {
    return gasInfos;
  }
  return gasInfos.map((fee, index) => {
    if (quote && index === 0) return fee;
    return {
      ...fee,
      payer: fee.payer === 'gasAccount' ? 'user' : fee.payer,
      gasAccountEligible: undefined,
      gasAccountQuote: undefined,
      gasAccountSequenceFunded: quote ? true : undefined,
    };
  });
}

/**
 * Whether the user does not have to cover this tx's network fee: it is
 * sponsored itself, or it is a later leg of a sponsored sequence.
 */
export function isSwapGasCoveredBySponsor(gasInfo?: ISwapGasInfo) {
  return Boolean(
    isSwapGasSponsored(gasInfo) || gasInfo?.gasAccountSequenceFunded,
  );
}

export function getEvmThorSwapGasLimit({
  networkId,
  buildTx,
  isSponsored,
}: {
  networkId: string;
  buildTx?: IFetchBuildTxResponse;
  isSponsored: boolean;
}) {
  const gasLimit = buildTx?.result.gasLimit;
  if (
    !networkUtils.isEvmNetwork({ networkId }) ||
    !buildTx?.thorSwapCallData ||
    typeof gasLimit !== 'number' ||
    !Number.isSafeInteger(gasLimit) ||
    gasLimit <= 0 ||
    isSponsored
  ) {
    return undefined;
  }
  return String(gasLimit);
}

export function applyEvmThorSwapGasLimit<T extends ISwapGasInfo>({
  networkId,
  buildTx,
  gasInfo,
  isSponsored = isSwapGasSponsored(gasInfo),
}: {
  networkId: string;
  buildTx?: IFetchBuildTxResponse;
  gasInfo: T;
  isSponsored?: boolean;
}): T {
  const gasLimit = getEvmThorSwapGasLimit({ networkId, buildTx, isSponsored });
  if (!gasLimit) {
    return gasInfo;
  }

  // The build-tx limit already includes the provider's safety margin.
  const applyGasLimit = <G extends { gasLimit: string }>(gas?: G) => {
    if (!gas || new BigNumber(gas.gasLimit).gte(gasLimit)) {
      return gas;
    }
    return {
      ...gas,
      gasLimit: String(gasLimit),
      gasLimitForDisplay: String(gasLimit),
    };
  };
  return {
    ...gasInfo,
    gas: applyGasLimit(gasInfo.gas),
    gasEIP1559: applyGasLimit(gasInfo.gasEIP1559),
  };
}

/**
 * Whether the send step may reuse the gas estimated for the review instead of
 * re-estimating. A swap that requests Gas Account at send time always
 * re-estimates for a fresh quote. A cached Gas Account sponsorship must not be
 * reused once this send no longer requests it (for example a custom RPC was
 * enabled after the review): the stale quote would reach a broadcast that
 * cannot honor it, and the native balance precheck would skip the real fee.
 */
export function canReuseSwapReviewGasInfo({
  cachedGasInfo,
  needFetchGas,
  isGasAccountEnabled,
}: {
  cachedGasInfo?: ISwapGasInfo;
  needFetchGas?: boolean;
  isGasAccountEnabled: boolean;
}) {
  return Boolean(
    cachedGasInfo &&
    !needFetchGas &&
    !isGasAccountEnabled &&
    !cachedGasInfo.gasAccountSequenceFunded &&
    !isSwapGasAccountSponsored(cachedGasInfo),
  );
}

/**
 * Whether this swap may ask estimate-fee for Gas Account sponsorship
 * (OK-62562). The backend `gasAccountEnabled` flag on quote / build-tx is only
 * a provider-level pre-check; the wallet backend still decides the real
 * eligibility from the estimate-fee call. Two shapes qualify:
 * - a single swap tx whose allowance already covers the input;
 * - with `allowApproveSequence`, exactly one approve followed by the swap
 *   (OK-68612), estimated as one batch. A reset-approve adds a third tx, which
 *   the backend does not sponsor.
 */
export function isSwapGasAccountCandidate({
  swapInfo,
  quoteResult,
  approveTxCount = 0,
  allowApproveSequence,
}: {
  swapInfo?: ISwapTxInfo;
  quoteResult?: IFetchQuoteResult;
  approveTxCount?: number;
  allowApproveSequence?: boolean;
}) {
  const buildResult = swapInfo?.swapBuildResData?.result;
  if (!buildResult?.gasAccountEnabled) {
    return false;
  }
  if (approveTxCount > 0) {
    return Boolean(allowApproveSequence) && approveTxCount === 1;
  }
  return !quoteResult?.allowanceResult && !buildResult.allowanceResult;
}

/**
 * Whether the direct swap pipeline should request Gas Account sponsorship.
 * Besides the candidate rule above, the direct pipeline broadcasts through the
 * custom RPC when one is enabled (`signAndSendTransaction` without
 * `useDefaultRpc`), so a sponsor quote could never be honored there. Mirror
 * the confirm page, which suppresses sponsorship for `isCustomRpcEnabled`, by
 * not requesting it in the first place. If the lookup itself fails, fall back
 * to user-paid gas instead of failing the whole swap.
 */
export async function shouldRequestSwapGasAccount({
  networkId,
  ...candidate
}: {
  networkId: string;
} & Parameters<typeof isSwapGasAccountCandidate>[0]) {
  if (!isSwapGasAccountCandidate(candidate)) {
    return false;
  }
  try {
    const customRpcInfo =
      await backgroundApiProxy.serviceCustomRpc.getCustomRpcForNetwork(
        networkId,
      );
    return !(customRpcInfo?.rpc && customRpcInfo?.enabled);
  } catch {
    return false;
  }
}
