import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useReducedMotion } from 'react-native-reanimated';

import {
  Button,
  Haptics,
  ImpactFeedbackStyle,
  Page,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import {
  drawSample,
  getCachedPoolSize,
  loadContents,
  readLastDraws,
  saveLastDraws,
} from './catalog';
import { PackOpeningModal } from './PackOpeningModal';
import { useDrawDecision } from './useDrawDecision';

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
  const cachedPoolSize = useRef<{ slug: string; total: number } | undefined>(
    undefined,
  );
  const effectivePoolSize =
    props.poolSize ??
    (cachedPoolSize.current?.slug === props.pack.slug
      ? cachedPoolSize.current.total
      : undefined);
  const handlePoolSize = useCallback(
    (total: number) => {
      cachedPoolSize.current = { slug: props.pack.slug, total };
    },
    [props.pack.slug],
  );
  return (
    <OpeningRound
      key={round}
      {...props}
      poolSize={effectivePoolSize}
      onPoolSize={handlePoolSize}
      onReplay={() => setRound((v) => v + 1)}
    />
  );
}

function OpeningRound({
  pack,
  quantity,
  poolSize,
  onPoolSize,
  onComplete,
  onError,
  onReplay,
  onChangePack,
}: IPackOpeningProps & {
  onPoolSize: (total: number) => void;
  onReplay: () => void;
}) {
  const reduced = useReducedMotion();
  const [restoredDraws] = useState(() => {
    const previousDraws = readLastDraws(pack.slug);
    return previousDraws.some((draw) => draw.status === 'revealed')
      ? previousDraws
      : undefined;
  });
  const [animationDone, setAnimationDone] = useState(reduced);
  const [draws, setDraws] = useState<IDemoDraw[] | undefined>(restoredDraws);
  const [saved, setSaved] = useState(() => Boolean(restoredDraws));
  const [prepareError, setPrepareError] = useState('');
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      restoredDraws?.findIndex((item) => item.status === 'revealed') ?? 0,
    ),
  );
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
  const signalTear = useCallback(() => {
    if (!reduced) {
      Haptics.impact(ImpactFeedbackStyle.Medium ?? ImpactFeedbackStyle.Light);
    }
  }, [reduced]);
  const signalReveal = useCallback(() => {
    if (revealed.current) return;
    revealed.current = true;
    Haptics.success();
  }, []);

  useEffect(() => {
    if (restoredDraws) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function prepare() {
      const total =
        poolSize ??
        getCachedPoolSize?.(pack.slug) ??
        (await loadContents(pack.slug, signal, 1)).pagination.total;
      if (signal.aborted) return;
      if (!total) {
        setPrepareError('卡池暂无卡片');
        return;
      }
      onPoolSize(total);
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
  }, [onPoolSize, pack.slug, quantity, poolSize, restoredDraws]);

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

  const preloadCardUrls = useMemo(
    () => draws?.map((item) => item.card.frontImageUrl),
    [draws],
  );
  const preloadTokenIds = useMemo(
    () => draws?.map((item) => item.card.tokenId),
    [draws],
  );
  const draw = draws?.[index];
  const close = useCallback(() => {
    if (draws && !saving.current) onComplete(draws);
  }, [draws, onComplete, saving]);
  const result =
    draw && draws ? (
      <YStack width="100%" maxWidth={500} alignSelf="center" gap="$2">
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
            <SizableText color="$textSubdued" size="$bodySm">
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
          <Page.FooterActions
            stacked
            p="$0"
            bg="transparent"
            onConfirm={() => settle('sold')}
            onConfirmText="回购"
            confirmButtonProps={{ testID: 'gacha-sell', disabled: busy }}
            onCancel={(_close) => settle('kept')}
            onCancelText="保留卡片"
            cancelButtonProps={{ testID: 'gacha-keep', disabled: busy }}
          />
        ) : null}
        {draws.every((item) => item.status !== 'revealed') ? (
          <Page.FooterActions
            stacked
            p="$0"
            bg="transparent"
            onConfirm={onReplay}
            onConfirmText={quantity === 1 ? '再开一包' : `再开 ${quantity} 包`}
            confirmButtonProps={{ testID: 'gacha-open' }}
            onCancel={(_close) => (onChangePack ?? close)()}
            onCancelText="换个卡包"
            cancelButtonProps={{ testID: 'gacha-change-pack' }}
          />
        ) : null}
      </YStack>
    ) : undefined;
  return (
    <PackOpeningModal
      pack={pack}
      card={draw?.card}
      preloadCardUrls={preloadCardUrls}
      preloadTokenIds={preloadTokenIds}
      resultIndex={index}
      result={result}
      showResult={animationDone || reduced}
      status={draw?.status}
      reduced={reduced}
      onClose={close}
      onTear={signalTear}
      onBurst={signalReveal}
      canPresent={saved}
      onReveal={finishAnimation}
    />
  );
}
