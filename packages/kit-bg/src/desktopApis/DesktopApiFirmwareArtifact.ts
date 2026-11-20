import path from 'node:path';

import { FirmwareArtifactNode } from '@onekeyfe/react-native-range-downloader/node';
import { app, session } from 'electron';

import { FirmwareArtifactDesktopError } from './FirmwareArtifactDesktopError';

import type { IDesktopApi } from './instance/IDesktopApi';

export { isFirmwareArtifactUrlAllowed } from '@onekeyfe/react-native-range-downloader/node';

class DesktopApiFirmwareArtifact extends FirmwareArtifactNode {
  constructor(_params: { desktopApi: IDesktopApi }) {
    super({
      rootPath: path.join(app.getPath('userData'), 'firmware-artifacts'),
      fetch: (request, options) =>
        session.defaultSession.fetch(
          request instanceof URL ? request.href : request,
          options,
        ),
      errorClass: FirmwareArtifactDesktopError,
    });
  }
}

export default DesktopApiFirmwareArtifact;
