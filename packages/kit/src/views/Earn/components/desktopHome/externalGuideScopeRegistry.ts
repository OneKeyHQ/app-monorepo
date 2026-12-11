import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

type IExternalGuideScopeSnapshot = {
  generation: number;
  identityGeneration: number;
  verifiedScope?: string;
};
let snapshot: IExternalGuideScopeSnapshot = {
  generation: 0,
  identityGeneration: 0,
};
let lastVerifiedScope: string | undefined;
const listeners = new Set<() => void>();
const events = [
  EAppEventBusNames.AccountUpdate,
  EAppEventBusNames.AccountRemove,
  EAppEventBusNames.WalletRemove,
  EAppEventBusNames.WalletClear,
] as const;

function notify() {
  listeners.forEach((listener) => listener());
}

function invalidate() {
  snapshot = {
    generation: snapshot.generation + 1,
    identityGeneration: snapshot.identityGeneration,
  };
  notify();
}

export function subscribeExternalGuideScope(listener: () => void) {
  if (!listeners.size)
    events.forEach((event) => appEventBus.on(event, invalidate));
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      events.forEach((event) => appEventBus.off(event, invalidate));
      snapshot = {
        generation: snapshot.generation + 1,
        identityGeneration: snapshot.identityGeneration + 1,
      };
      lastVerifiedScope = undefined;
    }
  };
}

export function getExternalGuideScopeSnapshot() {
  return snapshot;
}

export function verifyExternalGuideScope(generation: number, scope: string) {
  if (generation !== snapshot.generation) return false;
  if (snapshot.verifiedScope !== scope) {
    const identityGeneration =
      snapshot.identityGeneration +
      (lastVerifiedScope && lastVerifiedScope !== scope ? 1 : 0);
    lastVerifiedScope = scope;
    snapshot = { generation, identityGeneration, verifiedScope: scope };
    notify();
  }
  return true;
}
