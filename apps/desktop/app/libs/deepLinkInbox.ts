import type { IDesktopDeepLinkDelivery } from './deepLinkHandler';

// Keep links in preload until the renderer has handed them to its route handler.
export function createDeepLinkInbox(ack: (deliveryId: number) => void) {
  const pending = new Map<number, IDesktopDeepLinkDelivery>();
  const listeners = new Set<(data: IDesktopDeepLinkDelivery) => void>();

  const acknowledge = (deliveryId: number) => {
    if (pending.delete(deliveryId)) ack(deliveryId);
  };

  return {
    receive(data: IDesktopDeepLinkDelivery) {
      pending.set(data.deliveryId, data);
      if (pending.size > 5) {
        const oldest = pending.keys().next();
        if (!oldest.done) pending.delete(oldest.value);
      }
      if (listeners.size) {
        for (const listener of listeners) listener(data);
        acknowledge(data.deliveryId);
      }
    },
    subscribe(listener: (data: IDesktopDeepLinkDelivery) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    peek: () => [...pending.values()],
    acknowledge,
    // Older OTA renderers use CLEAR after copying the pending links.
    clear: () => {
      for (const id of pending.keys()) acknowledge(id);
    },
  };
}
