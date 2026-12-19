import type {
  IDesktopDeepLinkAcknowledgement,
  IDesktopDeepLinkDelivery,
} from './deepLinkHandler';

// Keep links in preload until the renderer acknowledges route completion.
export function createDeepLinkInbox(
  ack: (deliveryId: number, kind: IDesktopDeepLinkAcknowledgement) => void,
) {
  const pending = new Map<number, IDesktopDeepLinkDelivery>();
  const listeners = new Set<(data: IDesktopDeepLinkDelivery) => void>();
  let discardedThrough = 0;
  let completionListener:
    | ((data: IDesktopDeepLinkDelivery) => void)
    | undefined;

  const consume = (
    deliveryId: number,
    kind: IDesktopDeepLinkAcknowledgement,
  ) => {
    if (pending.delete(deliveryId)) ack(deliveryId, kind);
  };

  return {
    receive(data: IDesktopDeepLinkDelivery) {
      if (data.deliveryId <= discardedThrough) return;
      pending.set(data.deliveryId, data);
      if (pending.size > 5) {
        const oldest = pending.keys().next();
        if (!oldest.done) pending.delete(oldest.value);
      }
      if (completionListener) {
        completionListener(data);
      } else if (listeners.size) {
        // Older OTA renderers acknowledge live deliveries at handoff.
        for (const listener of listeners) listener(data);
        consume(data.deliveryId, 'legacy-handoff');
      }
    },
    subscribe(listener: (data: IDesktopDeepLinkDelivery) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeForCompletion: (
      listener: (data: IDesktopDeepLinkDelivery) => void,
    ) => {
      completionListener = listener;
      return () => {
        if (completionListener === listener) completionListener = undefined;
      };
    },
    discardThrough(deliveryId: number) {
      // An open-URL event may still arrive after the reset reply.
      if (!Number.isSafeInteger(deliveryId) || deliveryId <= discardedThrough) {
        return;
      }
      discardedThrough = deliveryId;
      for (const id of pending.keys()) {
        if (id <= deliveryId) pending.delete(id);
      }
    },
    peek: () => [...pending.values()],
    acknowledge: (deliveryId: number) => consume(deliveryId, 'completed'),
    // Older OTA renderers use CLEAR after copying the pending links.
    clear: () => {
      for (const id of pending.keys()) consume(id, 'legacy-handoff');
    },
  };
}
