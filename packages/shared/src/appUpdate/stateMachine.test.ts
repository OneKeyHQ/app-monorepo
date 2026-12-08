import {
  APP_UPDATE_IN_FLIGHT_STATUSES,
  isLegalAppUpdateTransition,
  transitionAppUpdateStatus,
} from './stateMachine';
import { EAppUpdateStatus } from './type';

describe('AppUpdate explicit state machine', () => {
  it('blocks illegal jumps directly into ready without passing verifyPackage (V1)', () => {
    const illegalPredecessors = [
      EAppUpdateStatus.done,
      EAppUpdateStatus.notify,
      EAppUpdateStatus.downloadPackage,
      EAppUpdateStatus.downloadPackageFailed,
      EAppUpdateStatus.downloadASC,
      EAppUpdateStatus.downloadASCFailed,
      EAppUpdateStatus.verifyASC,
      EAppUpdateStatus.verifyASCFailed,
      EAppUpdateStatus.verifyPackageFailed,
      EAppUpdateStatus.failed,
      EAppUpdateStatus.manualInstall,
      EAppUpdateStatus.updateIncomplete,
    ];
    for (const status of illegalPredecessors) {
      expect(isLegalAppUpdateTransition(status, EAppUpdateStatus.ready)).toBe(
        false,
      );
      expect(transitionAppUpdateStatus(status, EAppUpdateStatus.ready)).toEqual(
        {
          allowed: false,
          status,
        },
      );
    }
    expect(
      isLegalAppUpdateTransition(
        EAppUpdateStatus.verifyPackage,
        EAppUpdateStatus.ready,
      ),
    ).toBe(true);
  });

  it('blocks skipping downloadASC or verifyASC stages', () => {
    expect(
      isLegalAppUpdateTransition(
        EAppUpdateStatus.downloadPackage,
        EAppUpdateStatus.verifyASC,
      ),
    ).toBe(false);
    expect(
      isLegalAppUpdateTransition(
        EAppUpdateStatus.downloadPackage,
        EAppUpdateStatus.verifyPackage,
      ),
    ).toBe(false);
    expect(
      isLegalAppUpdateTransition(
        EAppUpdateStatus.downloadASC,
        EAppUpdateStatus.verifyPackage,
      ),
    ).toBe(false);
  });

  it('allows unwinding any in-flight state back to notify on cancel (V3/V5)', () => {
    for (const status of APP_UPDATE_IN_FLIGHT_STATUSES) {
      expect(isLegalAppUpdateTransition(status, EAppUpdateStatus.notify)).toBe(
        true,
      );
      expect(
        transitionAppUpdateStatus(status, EAppUpdateStatus.notify),
      ).toEqual({
        allowed: true,
        status: EAppUpdateStatus.notify,
      });
    }
  });

  it('permits the full happy path notify -> downloadPackage -> downloadASC -> verifyASC -> verifyPackage -> ready -> done', () => {
    const chain = [
      EAppUpdateStatus.notify,
      EAppUpdateStatus.downloadPackage,
      EAppUpdateStatus.downloadASC,
      EAppUpdateStatus.verifyASC,
      EAppUpdateStatus.verifyPackage,
      EAppUpdateStatus.ready,
      EAppUpdateStatus.done,
    ];
    for (let i = 0; i < chain.length - 1; i += 1) {
      expect(isLegalAppUpdateTransition(chain[i], chain[i + 1])).toBe(true);
    }
  });
});
