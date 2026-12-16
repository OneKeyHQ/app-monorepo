// How one confirmAccountSelect request ended. 'dropped' is a plain `false`:
// the request told nobody anything. The other two gave its caller a definite
// answer, so the request settled the selection on its own.
export type IConfirmAccountSelectEnding = 'confirmed' | 'dropped' | 'rejected';

export type IConfirmAccountSelectRequest = {
  id: number;
  /** False as soon as a newer request of the same key has started. */
  isLatest: () => boolean;
  /**
   * True when a newer request of the same key settled the selection on its
   * own: it confirmed, or it rejected and its caller reports that failure.
   * Waits for the newer requests to end. Requests that were only dropped do
   * not count, however many there were, because then this request is the last
   * one able to report anything.
   */
  hasNewerSettled: () => Promise<boolean>;
  /** Call exactly once, when the request is over. */
  end: (ending: IConfirmAccountSelectEnding) => void;
};

/**
 * The confirmAccountSelect requests of one actions instance. Keyed by scene +
 * selector num, so concurrent selections in different scenes cannot cancel
 * each other.
 *
 * A pending newer request says that this one was superseded. It does not say
 * that the newer one will save: it can be superseded in turn before it
 * commits, or fail validation without taking the selection over. A request
 * that needs to know has to wait for how the newer ones end.
 */
export class ConfirmAccountSelectRequests {
  private sequence = 0;

  private latestIdByKey = new Map<string, number>();

  private endingsByKey = new Map<string, Map<number, Promise<void>>>();

  // The newest request of a key that confirmed or rejected. Kept while any
  // request of the key is still running: requests end in any order, so the
  // one that settled can be gone before an older one gets to ask.
  private newestSettledIdByKey = new Map<string, number>();

  begin(key: string): IConfirmAccountSelectRequest {
    const id = (this.sequence += 1);
    this.latestIdByKey.set(key, id);
    // This request stays in `endings` until it ends, so the map it captured
    // is the one every newer request of the key registers in.
    const endings =
      this.endingsByKey.get(key) ?? new Map<number, Promise<void>>();
    this.endingsByKey.set(key, endings);
    let markEnded: () => void = () => undefined;
    endings.set(
      id,
      new Promise<void>((resolve) => {
        markEnded = resolve;
      }),
    );
    const hasNewerSettled = async (): Promise<boolean> => {
      if ((this.newestSettledIdByKey.get(key) ?? 0) > id) {
        return true;
      }
      const newerEndings = [...endings]
        .filter(([otherId]) => otherId > id)
        .map(([, ended]) => ended);
      if (!newerEndings.length) {
        return false;
      }
      await Promise.all(newerEndings);
      // Look again: one of them may have settled, and others may have started
      // while waiting. A finished request has already left the map.
      return hasNewerSettled();
    };
    return {
      id,
      isLatest: () => this.latestIdByKey.get(key) === id,
      hasNewerSettled,
      end: (ending) => {
        // The id is not handed back to an older request: once the newest one
        // is over, the key simply has no latest request.
        if (this.latestIdByKey.get(key) === id) {
          this.latestIdByKey.delete(key);
        }
        if (ending !== 'dropped') {
          this.newestSettledIdByKey.set(
            key,
            Math.max(id, this.newestSettledIdByKey.get(key) ?? 0),
          );
        }
        // Leave the map before waking the waiting requests, so their next
        // look does not find this one again.
        endings.delete(id);
        if (!endings.size) {
          this.endingsByKey.delete(key);
          this.newestSettledIdByKey.delete(key);
        }
        markEnded();
      },
    };
  }
}
