import { useCallback, useEffect, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Button,
  Haptics,
  ImpactFeedbackStyle,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import {
  drawSample,
  loadContents,
  readLastDraws,
  saveLastDraws,
} from './catalog';
import { PackOpeningModal } from './PackOpeningModal';
import { resultLabels, useDrawDecision } from './useDrawDecision';

import type { IDemoDraw } from './catalog';

type IPackOpeningProps = {
  pack: IGachaDemoPack;
  quantity: number;
  poolSize?: number;
  onComplete: (draws: IDemoDraw[]) => void;
  onError: (message: string) => void;
  onChangePack?: () => void;
};

export function PackOpening(props: IPackOpeningProps) {
  const [round, setRound] = useState(0);
  return (
    <OpeningRound
      key={round}
      {...props}
      onReplay={() => setRound((v) => v + 1)}
    />
  );
}

function OpeningRound({
  pack,
  quantity,
  poolSize,
  onComplete,
  onError,
  onReplay,
  onChangePack,
}: IPackOpeningProps & { onReplay: () => void }) {
  const reduced = useReducedMotion();
  const [animationDone, setAnimationDone] = useState(reduced);
  const [draws, setDraws] = useState<IDemoDraw[]>();
  const [saved, setSaved] = useState(false);
  const [prepareError, setPrepareError] = useState('');
  const [index, setIndex] = useState(0);
  const [saveError, setSaveError] = useState('');
  const { settle, busy, saving } = useDrawDecision(
    pack.slug,
    draws,
    index,
    setDraws,
    setIndex,
    setSaveError,
  );
  const finishAnimation = useCallback(() => setAnimationDone(true), []);

  const revealed = useRef(false);
  const signalReveal = useCallback(() => {
    if (revealed.current) return;
    revealed.current = true;
    Haptics.success();
  }, []);
  useEffect(() => {
    if (!reduced) Haptics.impact(ImpactFeedbackStyle.Light);
  }, [reduced]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function prepare() {
      const previousDraws = readLastDraws(pack.slug);
      if (previousDraws.some((draw) => draw.status === 'revealed')) {
        setIndex(previousDraws.findIndex((item) => item.status === 'revealed'));
        setSaved(true);
        setDraws(previousDraws);
        return;
      }
      const total =
        poolSize ?? (await loadContents(pack.slug, signal, 1)).pagination.total;
      if (signal.aborted) return;
      if (!total) {
        setPrepareError('卡池暂无卡片');
        return;
      }
      const batch = await Promise.all(
        Array.from(
          { length: quantity },
          async (): Promise<IDemoDraw> => ({
            card: await drawSample(pack.slug, total, signal),
            status: 'revealed',
          }),
        ),
      );
      if (signal.aborted) return;
      setDraws(batch);
    }
    void prepare().catch(() => {
      if (!signal.aborted) setPrepareError('开包失败，请检查连接后重试。');
    });
    return () => controller.abort();
  }, [pack.slug, quantity, poolSize]);

  useEffect(() => {
    if (prepareError) onError(prepareError);
  }, [prepareError, onError]);

  useEffect(() => {
    if (!draws || saved) return;
    let active = true;
    void saveLastDraws(pack.slug, draws)
      .then(() => {
        if (active) setSaved(true);
      })
      .catch(() => {
        if (active) setPrepareError('试玩结果保存失败，请重试。');
      });
    return () => {
      active = false;
    };
  }, [draws, pack.slug, saved]);

  useEffect(() => {
    if (saved && (animationDone || reduced)) signalReveal();
  }, [animationDone, reduced, saved, signalReveal]);

  const draw = draws?.[index];
  const close = () => {
    if (draws && !saving.current) onComplete(draws);
  };
  const result =
    (animationDone || reduced) && draw && draws ? (
      <YStack width="100%" maxWidth={500} alignSelf="center" gap="$3">
        <YStack alignItems="center" gap="$1">
          <SizableText size="$bodySmMedium" color="#585953">
            {pack.name} · {draw.card.tier} 档
          </SizableText>
          <SizableText size="$headingXl" color="#22231F" textAlign="center">
            {draw.card.name}
          </SizableText>
          <SizableText size="$bodyMd" color="#53544F">
            {resultLabels[draw.status]} ·{' '}
            {new BigNumber(draw.card.buybackBaseValueInUsd)
              .shiftedBy(-2)
              .toFixed(2)}{' '}
            试玩额度
          </SizableText>
        </YStack>
        {draws.length > 1 ? (
          <XStack jc="space-between" ai="center">
            <Button
              testID="gacha-result-previous"
              size="small"
              variant="tertiary"
              disabled={busy || index === 0}
              onPress={() => setIndex(index - 1)}
            >
              上一张
            </Button>
            <SizableText color="#53544F" size="$bodySm">
              {index + 1} / {draws.length}
            </SizableText>
            <Button
              testID="gacha-result-next"
              size="small"
              variant="tertiary"
              disabled={busy || index === draws.length - 1}
              onPress={() => setIndex(index + 1)}
            >
              下一张
            </Button>
          </XStack>
        ) : null}
        {saveError ? (
          <SizableText color="$textCritical">{saveError}</SizableText>
        ) : null}
        {draw.status === 'revealed' ? (
          <XStack gap="$3">
            <Button
              testID="gacha-keep"
              flex={1}
              disabled={busy}
              onPress={() => settle('kept')}
            >
              保留卡片
            </Button>
            <Button
              testID="gacha-sell"
              flex={1}
              variant="primary"
              disabled={busy}
              onPress={() => settle('sold')}
            >
              模拟回购
            </Button>
          </XStack>
        ) : null}
        {draws.every((item) => item.status !== 'revealed') ? (
          <XStack gap="$3">
            <Button
              testID="gacha-change-pack"
              flex={1}
              onPress={onChangePack ?? close}
            >
              换个卡包
            </Button>
            <Button
              testID="gacha-open"
              flex={1}
              variant="primary"
              onPress={onReplay}
            >
              {quantity === 1 ? '再开一包' : `再开 ${quantity} 包`}
            </Button>
          </XStack>
        ) : null}
      </YStack>
    ) : undefined;
  return (
    <PackOpeningModal
      pack={pack}
      card={draw?.card}
      resultIndex={index}
      result={result}
      reduced={reduced}
      onClose={close}
      onBurst={signalReveal}
      canPresent={saved}
      onReveal={finishAnimation}
    />
  );
}
