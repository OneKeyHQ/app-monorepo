import path from 'node:path';

import { FirmwareArtifactNode } from '@onekeyfe/react-native-range-downloader/node';
import { app, session } from 'electron';

import { FirmwareArtifactDesktopError } from './FirmwareArtifactDesktopError';

import type { IDesktopApi } from './instance/IDesktopApi';

export { isFirmwareArtifactUrlAllowed } from '@onekeyfe/react-native-range-downloader/node';

class DesktopApiFirmwareArtifact {
  private readonly firmwareArtifact: FirmwareArtifactNode;

  constructor(_params: { desktopApi: IDesktopApi }) {
    this.firmwareArtifact = new FirmwareArtifactNode({
      rootPath: path.join(app.getPath('userData'), 'firmware-artifacts'),
      fetch: (request, options) =>
        session.defaultSession.fetch(
          request instanceof URL ? request.href : request,
          options,
        ),
      errorClass: FirmwareArtifactDesktopError,
    });
  }

  getCapabilities() {
    return this.firmwareArtifact.getCapabilities();
  }

  download(input: Parameters<FirmwareArtifactNode['download']>[0]) {
    return this.firmwareArtifact.download(input);
  }

  cancelDownloads(transactionId: string) {
    return this.firmwareArtifact.cancelDownloads(transactionId);
  }

  materialize(input: Parameters<FirmwareArtifactNode['materialize']>[0]) {
    return this.firmwareArtifact.materialize(input);
  }

  open(artifactRef: string) {
    return this.firmwareArtifact.open(artifactRef);
  }

  read(input: Parameters<FirmwareArtifactNode['read']>[0]) {
    return this.firmwareArtifact.read(input);
  }

  close(readerId: string) {
    return this.firmwareArtifact.close(readerId);
  }

  createLease(transactionId: string) {
    return this.firmwareArtifact.createLease(transactionId);
  }

  retain(input: Parameters<FirmwareArtifactNode['retain']>[0]) {
    return this.firmwareArtifact.retain(input);
  }

  releaseLease(input: Parameters<FirmwareArtifactNode['releaseLease']>[0]) {
    return this.firmwareArtifact.releaseLease(input);
  }

  sweepOrphans() {
    return this.firmwareArtifact.sweepOrphans();
  }
}

export default DesktopApiFirmwareArtifact;
