import { migrationFundingKey } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { PROMISE_CONCURRENCY_LIMIT } from '@onekeyhq/shared/src/utils/promiseUtils';
import type { IKeylessMigrationAssetItem as IAsset } from '@onekeyhq/shared/types/keylessMigration';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

type ISource = { coin: IAsset; tokens: IAsset[] };
type IQueue<T> = { source: T; next: number; due: IAsset[] };
type IReadSlot = { networkId: string; source?: string; txid?: string };
const MAX_RECEIPTS_PER_SOURCE = Math.floor(PROMISE_CONCURRENCY_LIMIT / 2);

// A deadline stops waiting for an RPC but doesn't necessarily stop the RPC.
// Receipts and lost-broadcast lookups share the same background ServiceSend
// instance across reviews, retries, target changes and resumed runs.
class SweepReadPool {
  private readonly reads = new Set<IReadSlot>();
  readonly listeners = new Set<() => void>();

  get full() {
    return this.reads.size >= PROMISE_CONCURRENCY_LIMIT;
  }

  canStart(networkId: string, token?: IAsset) {
    if (this.full) return false;
    // Physical reads can outlive their queue. Leave room for other addresses
    // on this network and never duplicate a hung receipt on resume.
    if (token) {
      const source = migrationFundingKey(token);
      const same = Array.from(this.reads).filter(
        (slot) => slot.source === source,
      );
      if (
        same.length >= MAX_RECEIPTS_PER_SOURCE ||
        (token.txid && same.some((slot) => slot.txid === token.txid))
      )
        return false;
    }
    // The last slot is for a network not yet in flight. A retry is still
    // a physical request and must respect the very same reservation.
    return (
      this.reads.size < PROMISE_CONCURRENCY_LIMIT - 1 ||
      !Array.from(this.reads).some((slot) => slot.networkId === networkId)
    );
  }

  tryRun<T>(networkId: string, read: () => Promise<T>, token?: IAsset) {
    if (!this.canStart(networkId, token)) return undefined;
    return this.run(
      {
        networkId,
        source: token && migrationFundingKey(token),
        txid: token?.txid,
      },
      read,
    );
  }

  private async run<T>(slot: IReadSlot, read: () => Promise<T>): Promise<T> {
    this.reads.add(slot);
    try {
      return await read();
    } finally {
      this.reads.delete(slot);
      for (const listener of this.listeners) listener();
    }
  }
}

const pools = new WeakMap<IBackgroundApi['serviceSend'], SweepReadPool>();

export function getSweepReadPool(service: IBackgroundApi['serviceSend']) {
  let pool = pools.get(service);
  if (!pool) {
    pool = new SweepReadPool();
    pools.set(service, pool);
  }
  return pool;
}

export function scheduleSweepReceipts<T extends ISource>({
  api,
  sources,
  active,
  pollMs,
  read,
  onReceiptDone,
}: {
  api: IBackgroundApi;
  sources: Set<T>;
  active: (group: T) => boolean;
  pollMs: number;
  read: (group: T, token: IAsset) => Promise<'retry' | 'done'>;
  onReceiptDone?: () => void;
}) {
  const pool = getSweepReadPool(api.serviceSend);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const byNetwork = new Map<string, IQueue<T>[]>();
  for (const source of sources) {
    if (active(source)) {
      const { networkId } = source.coin;
      const queues = byNetwork.get(networkId) ?? [];
      queues.push({ source, next: 0, due: [] });
      byNetwork.set(networkId, queues);
    }
  }
  const networks = Array.from(byNetwork, ([networkId, queues]) => ({
    networkId,
    queues,
    cursor: 0,
  }));
  let cursor = 0;
  let closed = false;

  // Pull one task at a time. Rotate networks and, within each network,
  // source addresses. A due recheck never joins the end of the initial list.
  function take(due: boolean) {
    for (let n = 0; n < networks.length; n += 1) {
      const network = networks[cursor];
      cursor = (cursor + 1) % networks.length;
      const { networkId, queues } = network;
      if (pool.canStart(networkId)) {
        for (let i = 0; i < queues.length; i += 1) {
          const queue = queues[network.cursor];
          network.cursor = (network.cursor + 1) % queues.length;
          if (active(queue.source)) {
            const token = due ? queue.due[0] : queue.source.tokens[queue.next];
            if (token && pool.canStart(networkId, token)) {
              if (due) queue.due.shift();
              else queue.next += 1;
              return { queue, token };
            }
          }
        }
      }
    }
    return undefined;
  }

  async function dispatch(queue: IQueue<T>, token: IAsset) {
    // take() selects a runnable network synchronously, before yielding.
    const outcome = await pool.tryRun(
      queue.source.coin.networkId,
      () => read(queue.source, token),
      token,
    );
    if (closed || !active(queue.source)) return;
    // Start any follow-up work only after the physical txid slot is free.
    if (outcome === 'done') onReceiptDone?.();
    else if (outcome === 'retry') {
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (!closed && active(queue.source)) {
          queue.due.push(token);
          fill();
        }
      }, pollMs);
      timers.add(timer);
    }
  }

  function fill() {
    if (closed) return;
    while (!pool.full) {
      const task = take(true) ?? take(false);
      if (!task) return;
      void dispatch(task.queue, task.token);
    }
  }

  pool.listeners.add(fill);
  fill();
  return () => {
    closed = true;
    pool.listeners.delete(fill);
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  };
}
