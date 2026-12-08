import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  cancelAnimation,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import {
  Button,
  Haptics,
  IconButton,
  ImpactFeedbackStyle,
  SizableText,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { PackBuybackButton } from './PackBuybackButton';
import { PackOpeningModal } from './PackOpeningModal';
import { checkout } from './renaissCheckout';
import { sellWithToast } from './sellWithToast';
import { showRenaissError } from './showRenaissError';

import type { IRenaissPullPhase } from './renaissCheckout';
import type { useRenaissWallet } from './useRenaissWallet';

type IOrder = Awaited<ReturnType<ReturnType<typeof checkout>['pull']>>;
export function useRenaissOpening(
  wallet: ReturnType<typeof useRenaissWallet>,
  refreshBalance: () => Promise<void>,
) {
  const [entry, setEntry] = useState<{
    order: IOrder;
    api: ReturnType<typeof checkout>;
    pack: IGachaDemoPack;
    identity: string;
  }>();
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<IRenaissPullPhase | 'idle'>('idle');
  const busy = phase !== 'idle';
  const [done, setDone] = useState(false);
  const reduced = useReducedMotion();
  const [saleAmounts, setSaleAmounts] = useState<
    Partial<Record<string, string>>
  >({});
  const lock = useRef(false);
  const paging = useRef(false);
  const pageOffset = useSharedValue(0);
  useEffect(
    () => () => {
      cancelAnimation(pageOffset);
      paging.current = false;
    },
    [entry, pageOffset],
  );
  const run = useCallback(async (action: () => Promise<void>) => {
    if (lock.current || paging.current) return;
    lock.current = true;
    setPhase('processing');
    try {
      await action();
    } catch (e) {
      showRenaissError(e);
    } finally {
      lock.current = false;
      setPhase('idle');
    }
  }, []);
  const open = useCallback(
    (pack: IGachaDemoPack, quantity: number) =>
      run(async () => {
        wallet.check();
        const api = checkout(wallet, pack);
        const order = await api.pull(quantity, setPhase);
        wallet.check();
        void refreshBalance();
        pageOffset.value = 0;
        setIndex(0);
        setDone(reduced);
        setSaleAmounts({});
        setEntry({ order, api, pack, identity: wallet.identity });
      }),
    [pageOffset, reduced, refreshBalance, run, wallet],
  );
  const onTear = useCallback(() => {
    if (!reduced) Haptics.impact(ImpactFeedbackStyle.Light);
  }, [reduced]);
  const onBurst = useCallback(() => Haptics.success(), []);
  const cards = entry?.order.cards;
  const reveal = useCallback(() => setDone(true), []);
  const card =
    entry?.identity === wallet.identity ? entry.order.cards[index] : undefined;
  const cardCount = entry?.order.cards.length ?? 0;
  const finishPageExit = useCallback((target: number) => {
    if (!paging.current) return;
    paging.current = false;
    setIndex(target);
  }, []);
  const enterPage = useCallback(() => {
    if (!paging.current) pageOffset.value = withTiming(0, { duration: 210 });
  }, [pageOffset]);
  const goToCard = useCallback(
    (target: number) => {
      if (
        lock.current ||
        paging.current ||
        target === index ||
        target < 0 ||
        target >= cardCount
      )
        return;
      if (reduced) {
        setIndex(target);
        return;
      }
      paging.current = true;
      pageOffset.value = withTiming(
        Math.sign(index - target),
        { duration: 150 },
        (finished) => {
          if (finished) scheduleOnRN(finishPageExit, target);
        },
      );
    },
    [cardCount, finishPageExit, index, pageOffset, reduced],
  );
  const stepCard = useCallback(
    (direction: -1 | 1) => goToCard(index + direction),
    [goToCard, index],
  );
  const finishOrder = useCallback(async () => {
    if (!entry) return;
    await entry.order.finish();
    setEntry(undefined);
  }, [entry]);
  const close = useCallback(() => run(finishOrder), [finishOrder, run]);
  const keep = useCallback(
    () =>
      run(async () => {
        await finishOrder();
        Toast.success({ title: '保留成功', message: '可在「我的卡册」中查看' });
      }),
    [finishOrder, run],
  );
  const sell = useCallback(
    (amount?: string) =>
      run(async () => {
        if (!entry || !card) return;
        const paid = await sellWithToast(entry.api, card, amount);
        setSaleAmounts((previous) => ({
          ...previous,
          [card.settlementId]: paid,
        }));
        void refreshBalance();
      }),
    [card, entry, refreshBalance, run],
  );
  const saleAmount = card && saleAmounts[card.settlementId];
  const nextPending =
    entry?.order.cards.findIndex(
      (c) => saleAmounts[c.settlementId] === undefined,
    ) ?? -1;
  const resultPager = useMemo(
    () =>
      cardCount > 1 ? (
        <XStack ai="center" bg="$bgStrong" borderRadius="$full">
          <IconButton
            testID="gacha-result-previous"
            accessibilityLabel="上一张"
            icon="ChevronLeftSmallOutline"
            iconSize="$5"
            variant="tertiary"
            hotKey
            m={0}
            width={44}
            height={44}
            disabled={busy || index === 0}
            onPress={() => stepCard(-1)}
          />
          <SizableText
            size="$bodyMdMedium"
            textAlign="center"
            fontVariant={['tabular-nums']}
            accessibilityLiveRegion="polite"
            accessibilityLabel={`第 ${index + 1} 张，共 ${cardCount} 张`}
          >
            {index + 1} / {cardCount}
          </SizableText>
          <IconButton
            testID="gacha-result-next"
            accessibilityLabel="下一张"
            icon="ChevronRightSmallOutline"
            iconSize="$5"
            variant="tertiary"
            hotKey
            m={0}
            width={44}
            height={44}
            disabled={busy || index === cardCount - 1}
            onPress={() => stepCard(1)}
          />
        </XStack>
      ) : null,
    [busy, cardCount, index, stepCard],
  );
  const resultActions = useMemo(
    () =>
      entry && card ? (
        <YStack gap="$2">
          {saleAmount !== undefined ? (
            <Button
              testID="gacha-finish"
              variant="accent"
              size="large"
              onPress={nextPending >= 0 ? () => goToCard(nextPending) : close}
              disabled={busy}
            >
              完成
            </Button>
          ) : (
            <XStack gap="$2">
              <Button
                flex={1}
                minWidth={0}
                pl="$3"
                pr="$3"
                disabled={busy}
                opacity={1}
                size="large"
                testID="gacha-keep"
                onPress={keep}
              >
                保留卡片
              </Button>
              <PackBuybackButton
                key={card.settlementId}
                card={card}
                api={entry.api}
                busy={busy}
                onSell={sell}
              />
            </XStack>
          )}
        </YStack>
      ) : undefined,
    [busy, card, close, entry, goToCard, keep, nextPending, saleAmount, sell],
  );
  const modal =
    entry && card ? (
      <PackOpeningModal
        pack={entry.pack}
        card={card}
        reduced={reduced}
        resultIndex={index}
        pageOffset={pageOffset}
        onPageReady={enterPage}
        onStepCard={cardCount > 1 && !busy ? stepCard : undefined}
        onReveal={reveal}
        onBurst={onBurst}
        onTear={onTear}
        onClose={close}
        showResult={done}
        saleAmount={saleAmount}
        cards={cards}
        resultPager={resultPager}
        result={resultActions}
      />
    ) : undefined;
  return {
    open,
    authorizing: phase === 'authorizing',
    busy: busy || Boolean(card),
    showingResult: Boolean(card && done),
    modal,
  };
}
