import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';

import { isDefinitelyNotSubmittedError } from './renaissNetwork';

import type { IRenaissNetwork } from './renaissNetwork';

export type IPendingKind = 'pull' | 'buyback';

export type IPendingPullRecord =
  | {
      kind: 'pull';
      payload: Record<string, unknown>;
      deadline: number;
      updatedAt: number;
    }
  | { kind: 'pull'; requestId: string; updatedAt: number };

export type IPendingBuybackRecord =
  | { kind: 'buyback'; submitted: true; updatedAt: number }
  | { kind: 'buyback'; requestId: string; updatedAt: number };

export type IPendingOrderRecord = IPendingPullRecord | IPendingBuybackRecord;

const STORAGE_PREFIX = 'gacha:pending:v1';
const PULL_REPLAY_DEADLINE_BUFFER_S = 30;
const activeKeys = new Set<string>();

export function buildPendingKey({
  network,
  kind,
  owner,
  item,
  quantity,
}: {
  network: IRenaissNetwork;
  kind: IPendingKind;
  owner: string;
  item: string;
  quantity?: number;
}) {
  const parts = [
    STORAGE_PREFIX,
    network,
    kind,
    owner.toLowerCase(),
    item.toLowerCase(),
  ];
  if (kind === 'pull' && quantity !== undefined) {
    parts.push(String(quantity));
  }
  return parts.join(':');
}

function isValidPendingRecord(value: unknown): value is IPendingOrderRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  if (typeof r.updatedAt !== 'number' || !Number.isFinite(r.updatedAt)) {
    return false;
  }
  if (r.kind === 'pull') {
    if (typeof r.requestId === 'string' && r.requestId.length > 0) return true;
    return (
      Boolean(r.payload) &&
      typeof r.payload === 'object' &&
      !Array.isArray(r.payload) &&
      typeof r.deadline === 'number' &&
      Number.isFinite(r.deadline)
    );
  }
  if (r.kind === 'buyback') {
    if (typeof r.requestId === 'string' && r.requestId.length > 0) return true;
    return r.submitted === true;
  }
  return false;
}

async function readRecord(key: string): Promise<IPendingOrderRecord | null> {
  const raw = await appStorage.getItem(key);
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidPendingRecord(parsed)) {
      await removeRecord(key);
      return null;
    }
    return parsed;
  } catch {
    await removeRecord(key);
    return null;
  }
}

async function writeRecord(key: string, record: IPendingOrderRecord) {
  await appStorage.setItem(key, JSON.stringify(record));
}

async function removeRecord(key: string) {
  await appStorage.removeItem(key);
}

export async function peekPendingOrder(params: {
  network: IRenaissNetwork;
  kind: IPendingKind;
  owner: string;
  item: string;
  quantity?: number;
}): Promise<IPendingOrderRecord | null> {
  return readRecord(buildPendingKey(params));
}

export async function clearPendingOrder(
  params: {
    network: IRenaissNetwork;
    kind: IPendingKind;
    owner: string;
    item: string;
    quantity?: number;
  },
  requestId: string,
): Promise<boolean> {
  const key = buildPendingKey(params);
  if (!requestId || activeKeys.has(key)) return false;
  const existing = await readRecord(key);
  if (!existing) return true;
  if ('requestId' in existing && existing.requestId === requestId) {
    await removeRecord(key);
    return true;
  }
  return false;
}

/**
 * Explicit escape hatch for clearing an unknown buyback marker (`submitted: true`)
 * after the user has verified wallet activity or the card left the buyback window.
 */
export async function clearUnknownBuyback(params: {
  network: IRenaissNetwork;
  owner: string;
  settlementId: string;
}): Promise<boolean> {
  const key = buildPendingKey({
    network: params.network,
    kind: 'buyback',
    owner: params.owner,
    item: params.settlementId,
  });
  if (activeKeys.has(key)) return false;
  const existing = await readRecord(key);
  if (!existing) return true;
  if (existing.kind === 'buyback' && 'submitted' in existing) {
    await removeRecord(key);
    return true;
  }
  return false;
}

/**
 * Serialized local-first submission & recovery matching OK-68739 invariants:
 * 1. If a requestId is already recorded locally, return it directly.
 * 2. For pull without requestId: replay the persisted signed payload while its
 *    deadline is still valid; once expired, drop it and prepare a fresh quote.
 * 3. For buyback without requestId: never auto-retry; keep marker and alert the
 *    user (explicitly clearable via `clearUnknownBuyback`).
 * 4. Persist before submitting; clear on deterministic non-submission errors
 *    (4xx / 422 / 32400 / 32409 / 32503), including on pull replay.
 */
export async function submitOrRecoverOrder(
  params: {
    network: IRenaissNetwork;
    kind: IPendingKind;
    owner: string;
    item: string;
    quantity?: number;
  },
  preparePayload: () => Promise<Record<string, unknown>>,
  forward: (payload: Record<string, unknown>) => Promise<{ requestId: string }>,
  onSubmitting?: () => void,
): Promise<string> {
  const key = buildPendingKey(params);
  if (activeKeys.has(key)) {
    throw new OneKeyLocalError('订单正在提交中，请稍候。');
  }
  activeKeys.add(key);
  try {
    let existing = await readRecord(key);
    if (existing && 'requestId' in existing) {
      onSubmitting?.();
      return existing.requestId;
    }
    if (existing && params.kind === 'buyback') {
      throw new OneKeyLocalError(
        '上一笔回购提交结果未知，请先查看钱包活动确认结果后再操作。',
      );
    }

    // Drop expired pull signatures so a dead deadline never locks pack × quantity.
    if (
      existing &&
      existing.kind === 'pull' &&
      'payload' in existing &&
      typeof existing.deadline === 'number' &&
      existing.deadline <= Date.now() / 1000 + PULL_REPLAY_DEADLINE_BUFFER_S
    ) {
      await removeRecord(key);
      existing = null;
    }

    const isReplay = Boolean(
      existing && existing.kind === 'pull' && 'payload' in existing,
    );
    const payload =
      existing && existing.kind === 'pull' && 'payload' in existing
        ? existing.payload
        : await preparePayload();

    onSubmitting?.();

    if (!isReplay) {
      const rawDeadline = payload.deadline;
      const deadline =
        typeof rawDeadline === 'number' && Number.isFinite(rawDeadline)
          ? rawDeadline
          : Math.floor(Date.now() / 1000) + 3600;
      await writeRecord(
        key,
        params.kind === 'pull'
          ? { kind: 'pull', payload, deadline, updatedAt: Date.now() }
          : { kind: 'buyback', submitted: true, updatedAt: Date.now() },
      );
    }

    try {
      const { requestId } = await forward(payload);
      await writeRecord(
        key,
        params.kind === 'pull'
          ? { kind: 'pull', requestId, updatedAt: Date.now() }
          : { kind: 'buyback', requestId, updatedAt: Date.now() },
      );
      return requestId;
    } catch (error) {
      if (isDefinitelyNotSubmittedError(error)) {
        await removeRecord(key);
      }
      throw error;
    }
  } finally {
    activeKeys.delete(key);
  }
}

export function clearActivePendingLocksForTest() {
  activeKeys.clear();
}
