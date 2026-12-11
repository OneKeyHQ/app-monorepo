import {
  buildWaysOutFirstFrameKey,
  keepFirstFrame,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFirstFrameCache';
import type { IStakeTransactionConfirmation } from '@onekeyhq/shared/types/staking';

/**
 * Where a vault's ways are kept: another vault, or another coin, of the same
 * protocol can offer other ways (WD-07)
 */
export function buildWithdrawWaysOutKey({
  networkId,
  providerName,
  symbol,
  vault,
}: {
  networkId: string;
  providerName: string;
  symbol: string;
  vault?: string;
}) {
  return [
    buildWaysOutFirstFrameKey({ networkId, providerName }),
    symbol.toLowerCase(),
    vault?.toLowerCase() ?? '',
  ].join(':');
}

/** Keep only the shape needed for a placeholder, without account data. */
export function keepWithdrawWaysOutShape({
  networkId,
  providerName,
  symbol,
  vault,
  confirmation,
}: {
  networkId: string;
  providerName: string;
  symbol: string;
  // The vault the quote was asked for, when the protocol sends one
  vault?: string;
  confirmation?: IStakeTransactionConfirmation;
}) {
  const boxes = confirmation?.withdrawPath?.data?.confirmBoxes;
  if (!boxes?.length) return;
  keepFirstFrame(
    buildWithdrawWaysOutKey({ networkId, providerName, symbol, vault }),
    boxes.map((box) => ({
      title: { text: '' },
      description: { text: '' },
      subtitle: box.subtitle?.text ? { text: ' ' } : undefined,
      subtitleDescription: box.subtitleDescription?.text
        ? { text: ' ' }
        : undefined,
    })),
  );
}
