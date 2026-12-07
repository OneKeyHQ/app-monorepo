import { useEffect, useRef, useState } from 'react';

import { saveLastDraws } from './catalog';

import type { IDemoDraw } from './catalog';

export const resultLabels: Record<IDemoDraw['status'], string> = {
  sold: '回购完成',
  kept: '已保留卡片',
  revealed: '回购参考值',
};

export function useDrawDecision(
  slug: string,
  draws: IDemoDraw[] | undefined,
  index: number,
  setDraws: (batch: IDemoDraw[]) => void,
  setIndex: (index: number) => void,
  onError: (message: string) => void,
) {
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const active = useRef(0);
  useEffect(
    () => () => {
      active.current += 1;
    },
    [slug],
  );
  const settle = async (status: 'kept' | 'sold') => {
    if (!draws || draws[index]?.status !== 'revealed' || saving.current) return;
    saving.current = true;
    setBusy(true);
    onError('');
    const next = draws.map((item, i) =>
      i === index ? { ...item, status } : item,
    );
    const lifetime = active.current;
    try {
      await saveLastDraws(slug, next);
      if (active.current !== lifetime) return;
      setDraws(next);
      const pending = next.findIndex((item) => item.status === 'revealed');
      if (pending >= 0) setIndex(pending);
    } catch {
      if (active.current === lifetime) onError('试玩结果保存失败，请重试。');
    } finally {
      saving.current = false;
      if (active.current === lifetime) setBusy(false);
    }
  };

  return { settle, busy, saving };
}
