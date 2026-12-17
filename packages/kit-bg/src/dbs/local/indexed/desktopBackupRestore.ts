import { DEFAULT_VERIFY_STRING } from '@onekeyhq/shared/src/consts/dbConsts';
import type { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import { reportDesktopIndexedDbStartupFault } from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';

import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  LEGACY_INDEXED_DB_NAME,
} from '../consts';

import type {
  IDBContext,
  IDesktopLegacyMigrationMarker,
  IIndexedDBSchemaMap,
} from '../types';

type IAccountBucket = IndexedDBPromised<IIndexedDBSchemaMap>;

function getDesktopWalletHasPassword(verifyString: unknown): boolean {
  if (typeof verifyString !== 'string' || !verifyString) {
    throw new DOMException(
      'Invalid wallet password verification state',
      'InvalidWalletPasswordVerification',
    );
  }
  return verifyString !== DEFAULT_VERIFY_STRING;
}

export function validateDesktopBackupPasswordVerification(
  context: IDBContext | undefined,
  credentialCount: number,
) {
  if (context || credentialCount > 0) {
    getDesktopWalletHasPassword(context?.verifyString);
  }
}

export function validateDesktopWalletBucketMarker(
  bucket: IAccountBucket,
  marker: IDesktopLegacyMigrationMarker | undefined,
) {
  if (
    marker !== undefined &&
    (marker?.id !== LEGACY_INDEXED_DB_NAME ||
      (marker.state !== 'kept' && marker.state !== 'copied'))
  ) {
    const error = new DOMException(
      'Invalid wallet bucket marker',
      'LegacyMigrationMarkerInvalid',
    );
    reportDesktopIndexedDbStartupFault(
      bucket.name,
      'migration-marker',
      error,
      DESKTOP_LEGACY_MIGRATION_STORE,
    );
    throw error;
  }
  return marker;
}
