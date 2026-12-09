import {
  APP_UPDATE_ALLOWED_TRANSITIONS,
  APP_UPDATE_IN_FLIGHT_STATUSES,
  EAppUpdateStatus,
  isLegalAppUpdateTransition,
} from '.';

describe('AppUpdate state machine graph invariants', () => {
  it('defines allowed transitions for every EAppUpdateStatus and enforces NoCorruptInstall graph invariant', () => {
    const allStatuses = Object.values(EAppUpdateStatus);
    expect(Object.keys(APP_UPDATE_ALLOWED_TRANSITIONS).toSorted()).toEqual(
      allStatuses.toSorted(),
    );

    // Only verifyPackage (and idempotent ready) may transition to ready.
    for (const from of allStatuses) {
      const canReachReady = isLegalAppUpdateTransition(
        from,
        EAppUpdateStatus.ready,
      );
      if (
        from === EAppUpdateStatus.verifyPackage ||
        from === EAppUpdateStatus.ready
      ) {
        expect(canReachReady).toBe(true);
      } else {
        expect(canReachReady).toBe(false);
      }
    }

    // Every in-flight state must be able to unwind to notify and done.
    for (const inFlight of APP_UPDATE_IN_FLIGHT_STATUSES) {
      expect(
        isLegalAppUpdateTransition(inFlight, EAppUpdateStatus.notify),
      ).toBe(true);
      expect(isLegalAppUpdateTransition(inFlight, EAppUpdateStatus.done)).toBe(
        true,
      );
    }
  });
});
