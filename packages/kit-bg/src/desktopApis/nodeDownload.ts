import {
  classifyNodeError as classifyBundleDownloadError,
  downloadNodeFile as downloadBundleFile,
} from '@onekeyfe/react-native-bundle-update/node';

import {
  createUpdateError,
  getUpdateError,
  runUpdateOperation,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

import type { INodeDownloadOptions } from '@onekeyfe/react-native-bundle-update/node';

export { stripSensitiveHeaders } from '@onekeyfe/react-native-bundle-update/node';
export type {
  INodeDownloadOptions,
  INodeDownloadProgress,
} from '@onekeyfe/react-native-bundle-update/node';

export function classifyNodeError(error: unknown) {
  return createUpdateError(
    getUpdateError(classifyBundleDownloadError(error), 'download'),
  );
}

export function downloadNodeFile(options: INodeDownloadOptions) {
  return runUpdateOperation('download', () => downloadBundleFile(options));
}
