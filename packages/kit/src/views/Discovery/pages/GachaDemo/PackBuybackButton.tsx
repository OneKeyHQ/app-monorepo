import { useCallback, useEffect } from 'react';

import { Button, SizableText } from '@onekeyhq/components';

import { formatUsdtAmount } from './formatUsdtAmount';
import { useLoadable } from './useLoadable';

import type { IRenaissCard, buyback } from './renaissCheckout';

export function PackBuybackButton({
  api,
  card,
  busy,
  onSell,
}: {
  api: ReturnType<typeof buyback>;
  card: IRenaissCard;
  busy: boolean;
  onSell: (amount?: string) => Promise<void>;
}) {
  const load = useCallback(
    (signal: AbortSignal) => api.offerForReview(card, signal),
    [api, card],
  );
  const { data: quote, failed, retry } = useLoadable(load);
  const offer =
    quote && quote !== 'pending' && quote !== 'unknown' ? quote : undefined;
  useEffect(() => {
    if (!offer) return;
    const timeout = setTimeout(
      retry,
      Math.min(
        2_147_483_647,
        Math.max(0, Date.parse(offer.expiresAt) - Date.now() + 1),
      ),
    );
    return () => clearTimeout(timeout);
  }, [offer, retry]);

  if (failed)
    return (
      <Button
        testID="gacha-quote-retry"
        icon="RefreshCwOutline"
        flex={1}
        minWidth={0}
        pl="$3"
        pr="$3"
        size="large"
        disabled={busy}
        onPress={retry}
      >
        重新获取报价
      </Button>
    );
  if (quote === 'pending')
    return (
      <Button
        testID="gacha-resume-sale"
        flex={1}
        minWidth={0}
        pl="$3"
        pr="$3"
        size="large"
        disabled={busy}
        onPressLoadingEnabled
        onPress={() => onSell().finally(retry)}
      >
        查看卖出进度
      </Button>
    );
  if (quote === 'unknown')
    return (
      <Button
        testID="gacha-clear-unknown-buyback"
        variant="secondary"
        flex={1}
        minWidth={0}
        pl="$3"
        pr="$3"
        size="large"
        disabled={busy}
        onPressLoadingEnabled
        onPress={async () => {
          await api.clearUnknown(card.settlementId);
          retry();
        }}
      >
        解除回购锁定
      </Button>
    );

  const available = offer && Date.parse(offer.expiresAt) >= Date.now();
  const amount = available ? formatUsdtAmount(offer.amountInUsdt) : undefined;
  const quoteStatus = quote === null ? '暂无回购报价' : '获取报价中…';
  return (
    <Button
      testID="gacha-sell"
      size="large"
      flex={1}
      minWidth={0}
      pl="$3"
      pr="$3"
      childrenAsText={!available}
      accessibilityLabel={amount ? `卖出 ${amount} USDT` : undefined}
      variant="accent"
      disabled={busy || !available}
      opacity={available ? 1 : undefined}
      onPress={async () => {
        if (offer && Date.parse(offer.expiresAt) >= Date.now())
          await onSell(offer.amountInUsdt).finally(retry);
      }}
    >
      {amount ? (
        <SizableText
          size="$bodyLgMedium"
          color="$textInverse"
          flexShrink={1}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {`卖出 $${amount}`}
        </SizableText>
      ) : (
        quoteStatus
      )}
    </Button>
  );
}
