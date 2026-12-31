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

// Runs in the isolated world before the provider preload. The host passes the
// site a message is for after its data; the message is delivered only while
// that site is open, read here when the message arrives. A message without a
// site comes from a host that does not pass one and is delivered as before.
export function deliverHostMessagesToTargetOrigin(): void {
  const on = ipcRenderer.on.bind(ipcRenderer);
  ipcRenderer.on = (channel, listener) =>
    on(channel, (event, data: unknown, targetOrigin: unknown, ...rest) => {
      if (
        typeof targetOrigin === 'string' &&
        targetOrigin !== globalThis.location.origin
      ) {
        return;
      }
      listener(event, data, targetOrigin, ...rest);
    });
}
