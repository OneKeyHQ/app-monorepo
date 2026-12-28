import { ipcRenderer } from 'electron';

// Runs in the isolated world before the provider preload. Each message sent
// to the host carries the origin of the document that sent it, read here when
// the message is sent. The page cannot change this value.
export function attachSenderOriginToHostMessages(): void {
  const sendToHost = ipcRenderer.sendToHost.bind(ipcRenderer);
  ipcRenderer.sendToHost = (channel: string, data?: unknown) => {
    sendToHost(channel, data, globalThis.location.origin);
  };
}
