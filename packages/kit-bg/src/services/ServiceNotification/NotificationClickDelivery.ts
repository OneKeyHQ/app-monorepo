import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type { IPendingNotificationClick } from '@onekeyhq/shared/types/notification';

export type INotificationClickSource = 'launch' | 'expo' | 'jpush' | 'provider';

const REPEAT_TAP_WINDOW_MS = 2000;
const PROVIDER_REPLAY_WINDOW_MS = 30_000;

type IClick = {
  sources: Set<INotificationClickSource>;
  processing: Promise<void>;
};

type ICompletedClick = Pick<IClick, 'sources'> & {
  completedAt: number;
};

export class NotificationClickDelivery {
  private readonly active = new Map<string, IClick>();

  private readonly pending = new Map<string, IPendingNotificationClick>();

  private readonly completed = new LRUCache<string, ICompletedClick>({
    max: 50,
  });

  start({
    notificationId,
    source,
    deferToForeground,
    prepare,
    onMerged,
  }: {
    notificationId: string;
    source: INotificationClickSource;
    deferToForeground: boolean;
    prepare: () => Promise<void>;
    onMerged: (alreadyCompleted: boolean) => void;
  }): Promise<void> {
    const active = this.active.get(notificationId);
    if (active) {
      active.sources.add(source);
      onMerged(false);
      return active.processing;
    }
    const completed = this.completed.get(notificationId);
    if (completed && this.isDuplicate(completed, source, deferToForeground)) {
      completed.sources.add(source);
      onMerged(true);
      return Promise.resolve();
    }

    const processing = Promise.resolve()
      .then(prepare)
      .then(() => {
        if (!deferToForeground) {
          this.complete(notificationId);
        }
      })
      .catch((error: unknown) => {
        this.active.delete(notificationId);
        throw error;
      });
    this.active.set(notificationId, {
      sources: new Set([source]),
      processing,
    });
    return processing;
  }

  private isDuplicate(
    completed: ICompletedClick,
    source: INotificationClickSource,
    deferToForeground: boolean,
  ) {
    const elapsed = Date.now() - completed.completedAt;
    if (deferToForeground && !completed.sources.has(source)) {
      if (source === 'launch') {
        return true;
      }
      if (source === 'expo' || source === 'jpush') {
        const otherSource = source === 'expo' ? 'jpush' : 'expo';
        if (
          completed.sources.has(otherSource) ||
          completed.sources.has('launch')
        ) {
          // A provider's first callback may replay a recent tap or report a new one.
          return elapsed >= 0 && elapsed < PROVIDER_REPLAY_WINDOW_MS;
        }
      }
    }
    return elapsed >= 0 && elapsed < REPEAT_TAP_WINDOW_MS;
  }

  enqueue(intent: Omit<IPendingNotificationClick, 'deliveryId'>) {
    const deliveryId = generateUUID();
    this.pending.set(deliveryId, { ...intent, deliveryId });
  }

  peek() {
    return this.pending.values().next().value;
  }

  confirm(deliveryId: string, failed: boolean) {
    const intent = this.pending.get(deliveryId);
    if (!intent) {
      return;
    }
    this.pending.delete(deliveryId);
    const click = failed
      ? this.release(intent.notificationId)
      : this.complete(intent.notificationId);
    return click && { sources: click.sources, intent };
  }

  private release(notificationId: string) {
    const click = this.active.get(notificationId);
    this.active.delete(notificationId);
    return click;
  }

  private complete(notificationId: string) {
    const click = this.release(notificationId);
    if (!click) {
      return;
    }
    this.completed.set(notificationId, {
      sources: click.sources,
      completedAt: Date.now(),
    });
    return click;
  }
}
