import {
  EKeylessMigrationPhase,
  type IKeylessMigrationProgress,
} from '@onekeyhq/shared/types/keylessMigration';

import { EAtomNames } from '../atomNames';
import { globalAtom } from '../utils';

export type IKeylessPinConfirmStatusAtomData = {
  socialUserIdHash: string | undefined;
  socialProvider: string | undefined;
  needRemind: boolean | undefined;
  remindTime: number | undefined;
  confirmedCount: number | undefined;
} | null;

export const {
  target: keylessPinConfirmStatusAtom,
  use: useKeylessPinConfirmStatusAtom,
} = globalAtom<IKeylessPinConfirmStatusAtomData>({
  name: EAtomNames.keylessPinConfirmStatusAtom,
  initialValue: null,
});

// last cancel verify pin time atom
export const {
  target: keylessLastCancelVerifyPinTimeAtom,
  use: useKeylessLastCancelVerifyPinTimeAtom,
} = globalAtom<number | undefined>({
  persist: true,
  name: EAtomNames.keylessLastCancelVerifyPinTimeAtom,
  initialValue: undefined,
});

export type IKeylessBackendShareV2MigrationPersistAtomData = {
  byWalletId: Record<
    string,
    {
      ownerId?: string;
      keylessProvider?: string;
      socialUserIdHash?: string;
      lastPassiveAttemptAt?: number;
      lastPassiveFailedAt?: number;
      succeededAt?: number;
    }
  >;
};

export const {
  target: keylessBackendShareV2MigrationPersistAtom,
  use: useKeylessBackendShareV2MigrationPersistAtom,
} = globalAtom<IKeylessBackendShareV2MigrationPersistAtomData>({
  persist: true,
  name: EAtomNames.keylessBackendShareV2MigrationPersistAtom,
  initialValue: {
    byWalletId: {},
  },
});

export const INITIAL_KEYLESS_MIGRATION_PROGRESS: IKeylessMigrationProgress = {
  phase: EKeylessMigrationPhase.Idle,
  scanScannedCount: 0,
  scanTotalCount: 0,
  totalCount: 0,
  completedCount: 0,
  succeededCount: 0,
  failedCount: 0,
  skippedCount: 0,
  items: [],
};

// Non-persistent runtime progress atom for the on-demand keyless migration flow.
export const {
  target: keylessMigrationProgressAtom,
  use: useKeylessMigrationProgressAtom,
} = globalAtom<IKeylessMigrationProgress>({
  name: EAtomNames.keylessMigrationProgressAtom,
  initialValue: INITIAL_KEYLESS_MIGRATION_PROGRESS,
});
