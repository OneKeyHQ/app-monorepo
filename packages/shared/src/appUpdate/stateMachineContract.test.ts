import fs from 'fs';
import path from 'path';

import {
  APP_UPDATE_ALLOWED_TRANSITIONS,
  APP_UPDATE_CANCEL,
  APP_UPDATE_IN_FLIGHT_STATUSES,
  APP_UPDATE_RECOVERY_STATUSES,
  APP_UPDATE_TERMINAL_STATUSES,
  APP_UPDATE_TIMEOUT,
  EAppUpdateStatus,
  canCommitAppUpdate,
  canRetryAppUpdate,
  isLegalAppUpdateTransition,
} from '.';

describe('AppUpdate state machine invariants & TLA+ spec alignment', () => {
  it('keeps UpdatePolicy.tla UpdateStatuses 1:1 aligned with EAppUpdateStatus', () => {
    const tlaSource = fs.readFileSync(
      path.join(__dirname, 'formal/UpdatePolicy.tla'),
      'utf8',
    );
    const match = tlaSource.match(/UpdateStatuses\s*==\s*\{([^}]+)\}/);
    expect(match).not.toBeNull();
    const tlaStatuses = Array.from(match![1].matchAll(/"([^"]+)"/g))
      .map((m) => m[1])
      .toSorted();
    const tsStatuses = Object.values(EAppUpdateStatus).toSorted();
    expect(tlaStatuses).toEqual(tsStatuses);
  });

  it('keeps a return to notify distinct from completing the update', () => {
    expect(APP_UPDATE_TERMINAL_STATUSES.has(EAppUpdateStatus.notify)).toBe(
      false,
    );
    expect(APP_UPDATE_RECOVERY_STATUSES.has(EAppUpdateStatus.notify)).toBe(
      true,
    );
    for (const from of APP_UPDATE_IN_FLIGHT_STATUSES) {
      expect(APP_UPDATE_CANCEL[from]).toBe(EAppUpdateStatus.notify);
      expect(APP_UPDATE_TIMEOUT[from]).toBe(`${from}Failed`);
    }
  });

  it('requires verification when entering ready and limits automatic recovery to three retries', () => {
    expect(
      canCommitAppUpdate(
        EAppUpdateStatus.verifyPackage,
        EAppUpdateStatus.ready,
        false,
      ),
    ).toBe(false);
    expect(
      canCommitAppUpdate(
        EAppUpdateStatus.verifyPackage,
        EAppUpdateStatus.ready,
        true,
      ),
    ).toBe(true);
    expect([0, 1, 2, 3, 4].map(canRetryAppUpdate)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });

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
