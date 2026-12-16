export type IConfirmAccountSelectRequest = {
  id: number;
  /** False as soon as a newer request of the same key has started. */
  isLatest: () => boolean;
  /**
   * Call when this request's selection is in storage, whether or not the
   * request goes on to confirm: a newer request can still supersede it.
   */
  markSaved: () => void;
  /**
   * True when a newer request of the same key saved its selection. Waits for
   * the newer requests that have not saved yet to end.
   */
  hasNewerSaved: () => Promise<boolean>;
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
 * commits, or fail validation without taking the selection over. How the
 * newer one ends does not say it either: it resolves false after a successful
 * save when it is superseded later, and a caller may swallow its rejection.
 * The only fact an older request can rely on is a newer save.
 */
export class ConfirmAccountSelectRequests {
  private sequence = 0;

  private latestIdByKey = new Map<string, number>();

  private endingsByKey = new Map<string, Map<number, Promise<void>>>();

  // The newest request of a key that saved. Kept while any request of the key
  // is still running: requests end in any order, so the one that saved can be
  // gone before an older one gets to ask.
  private newestSavedIdByKey = new Map<string, number>();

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
    const hasNewerSaved = async (): Promise<boolean> => {
      if ((this.newestSavedIdByKey.get(key) ?? 0) > id) {
        return true;
      }
      const newerEndings = [...endings]
        .filter(([otherId]) => otherId > id)
        .map(([, ended]) => ended);
      if (!newerEndings.length) {
        return false;
      }
      await Promise.all(newerEndings);
      // Look again: one of them may have saved, and others may have started
      // while waiting. A finished request has already left the map.
      return hasNewerSaved();
    };
    return {
      id,
      isLatest: () => this.latestIdByKey.get(key) === id,
      markSaved: () => {
        this.newestSavedIdByKey.set(
          key,
          Math.max(id, this.newestSavedIdByKey.get(key) ?? 0),
        );
      },
      hasNewerSaved,
      end: () => {
        // The id is not handed back to an older request: once the newest one
        // is over, the key simply has no latest request.
        if (this.latestIdByKey.get(key) === id) {
          this.latestIdByKey.delete(key);
        }
        // Leave the map before waking the waiting requests, so their next
        // look does not find this one again.
        endings.delete(id);
        if (!endings.size) {
          this.endingsByKey.delete(key);
          this.newestSavedIdByKey.delete(key);
        }
        markEnded();
      },
    };
  }
}
