export type IConfirmAccountSelectRequest = {
  id: number;
  /** False as soon as a newer request of the same key has started. */
  isLatest: () => boolean;
  /**
   * Call when this request settled the selection for the requests before it:
   * storage has handled its selection, or it confirmed. The first does not
   * imply the second, because a newer request can still supersede it, nor the
   * second the first, because a confirm does not look at what its save
   * reported.
   */
  markSettled: () => void;
  /**
   * True when a newer request of the same key settled the selection. Resolves
   * on the first one that does, or false once no newer request is running.
   */
  hasNewerSettled: () => Promise<boolean>;
  /** Call exactly once, when the request is over. */
  end: () => void;
};

/**
 * The confirmAccountSelect requests of one actions instance. Keyed by scene +
 * selector num, so concurrent selections in different scenes cannot cancel
 * each other.
 *
 * A pending newer request says that this one was superseded. It does not say
 * that the newer one will save: it can be superseded in turn before it
 * commits, or fail validation without taking the selection over. Resolving
 * false or rejecting does not say it either: the newer one resolves false
 * after a successful save when it is superseded later, and a caller may
 * swallow its rejection. An older request can rely on two facts only: a
 * newer save that storage handled, or a newer confirm.
 */
export class ConfirmAccountSelectRequests {
  private sequence = 0;

  private latestIdByKey = new Map<string, number>();

  private runningIdsByKey = new Map<string, Set<number>>();

  // The newest request of a key that settled the selection. Kept while any
  // request of the key is still running: requests end in any order, so the
  // one that settled can be gone before an older one gets to ask.
  private newestSettledIdByKey = new Map<string, number>();

  // Requests waiting in hasNewerSettled. Every settle and every end of their
  // key wakes them to look again, so a settle is seen when it happens, not
  // when some other request in between finally ends.
  private waitersByKey = new Map<string, Array<() => void>>();

  private wake(key: string) {
    const waiters = this.waitersByKey.get(key);
    this.waitersByKey.delete(key);
    waiters?.forEach((wakeUp) => wakeUp());
  }

  begin(key: string): IConfirmAccountSelectRequest {
    const id = (this.sequence += 1);
    this.latestIdByKey.set(key, id);
    // This request stays in `runningIds` until it ends, so the set it
    // captured is the one every newer request of the key registers in.
    const runningIds = this.runningIdsByKey.get(key) ?? new Set<number>();
    this.runningIdsByKey.set(key, runningIds);
    runningIds.add(id);
    const hasNewerSettled = async (): Promise<boolean> => {
      if ((this.newestSettledIdByKey.get(key) ?? 0) > id) {
        return true;
      }
      if (![...runningIds].some((otherId) => otherId > id)) {
        return false;
      }
      await new Promise<void>((resolve) => {
        const waiters = this.waitersByKey.get(key) ?? [];
        this.waitersByKey.set(key, waiters);
        waiters.push(resolve);
      });
      return hasNewerSettled();
    };
    return {
      id,
      isLatest: () => this.latestIdByKey.get(key) === id,
      markSettled: () => {
        this.newestSettledIdByKey.set(
          key,
          Math.max(id, this.newestSettledIdByKey.get(key) ?? 0),
        );
        this.wake(key);
      },
      hasNewerSettled,
      end: () => {
        // The id is not handed back to an older request: once the newest one
        // is over, the key simply has no latest request.
        if (this.latestIdByKey.get(key) === id) {
          this.latestIdByKey.delete(key);
        }
        runningIds.delete(id);
        if (!runningIds.size) {
          this.runningIdsByKey.delete(key);
          this.newestSettledIdByKey.delete(key);
        }
        this.wake(key);
      },
    };
  }
}
