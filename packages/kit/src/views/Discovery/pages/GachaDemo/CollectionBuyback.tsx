import { useCallback, useEffect, useState } from 'react';

import {
  Button,
  SizableText,
  YStack,
  useDialogInstance,
} from '@onekeyhq/components';
import { useInterval } from '@onekeyhq/kit/src/hooks/useInterval';

import { formatUsdtAmount } from './formatUsdtAmount';
import { showRenaissError } from './showRenaissError';

import type { buyback } from './renaissCheckout';

type IBuyback = ReturnType<typeof buyback>;
type IOffer = NonNullable<Awaited<ReturnType<IBuyback['findOffer']>>>;

export type IQuoteResult =
  | IOffer
  | { kind: 'unknown'; settlementId: string }
  | 'unavailable'
  | 'failed';

export function CollectionBuyback({
  firstRequest,
  requestQuote,
  onSell,
  onClearUnknown,
}: {
  firstRequest: Promise<IQuoteResult>;
  requestQuote: () => Promise<IQuoteResult>;
  onSell: (offer: IOffer, close: () => Promise<void> | void) => Promise<void>;
  onClearUnknown?: (settlementId: string) => Promise<void>;
}) {
  const dialog = useDialogInstance();
  const [selling, setSelling] = useState(false);
  const [request, setRequest] = useState(firstRequest);
  const [result, setResult] = useState<IQuoteResult>();
  const [now, setNow] = useState(Date.now);
  const refresh = useCallback(() => {
    setResult(undefined);
    setRequest(requestQuote());
  }, [requestQuote]);

  useEffect(() => {
    let active = true;
    void request.then((quote) => {
      if (active) {
        setNow(Date.now());
        setResult(quote);
      }
    });
    return () => {
      active = false;
    };
  }, [request]);

  const unknown =
    typeof result === 'object' && 'kind' in result ? result : undefined;
  const offer =
    typeof result === 'object' && !('kind' in result) ? result : undefined;
  const expiresAt = offer ? Date.parse(offer.expiresAt) : 0;
  useInterval(() => setNow(Date.now()), offer ? 1000 : undefined);
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  useEffect(() => {
    if (offer && seconds === 0) refresh();
  }, [offer, seconds, refresh]);
  const available = offer && seconds > 0;
  let label = '获取回购报价中…';
  if (result === 'failed') label = '重新获取回购报价';
  else if (unknown) label = '已确认钱包活动，解除锁定';
  else if (result === 'unavailable') label = '暂无回购报价';
  else if (available)
    label = `卖出 ${formatUsdtAmount(offer.amountInUsdt)} USDT`;

  let buttonTestId = 'gacha-collection-buyback';
  if (result === 'failed') buttonTestId = 'gacha-collection-quote-retry';
  else if (unknown) buttonTestId = 'gacha-collection-clear-unknown';

  return (
    <YStack
      width="100%"
      px="$5"
      pt="$2"
      pb="$4"
      gap="$3"
      borderTopWidth={1}
      borderColor="$borderSubdued"
    >
      {available ? (
        <SizableText
          mt="$1"
          size="$bodySm"
          color="$textSubdued"
          textAlign="center"
          fontVariant={['tabular-nums']}
        >
          当前报价剩余 {Math.floor(seconds / 60)}:
          {String(seconds % 60).padStart(2, '0')}
        </SizableText>
      ) : null}
      {unknown ? (
        <SizableText
          mt="$1"
          size="$bodySm"
          color="$textSubdued"
          textAlign="center"
        >
          上一笔回购提交结果未知，请先查看钱包活动确认结果。
        </SizableText>
      ) : null}
      <Button
        testID={buttonTestId}
        variant={result === 'failed' || unknown ? 'secondary' : 'accent'}
        icon={result === 'failed' ? 'RefreshCwOutline' : undefined}
        size="large"
        minHeight={52}
        borderRadius="$full"
        loading={selling}
        disabled={selling || (!available && result !== 'failed' && !unknown)}
        onPress={async () => {
          if (result === 'failed') {
            refresh();
          } else if (unknown) {
            setSelling(true);
            try {
              await onClearUnknown?.(unknown.settlementId);
              refresh();
            } finally {
              setSelling(false);
            }
          } else if (offer && Date.now() < expiresAt) {
            setSelling(true);
            try {
              await onSell(offer, () => dialog.close());
            } catch (error) {
              showRenaissError(error);
              refresh();
            } finally {
              setSelling(false);
            }
          }
        }}
      >
        {label}
      </Button>
    </YStack>
  );
}
