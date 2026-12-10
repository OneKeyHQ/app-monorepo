'use strict';

// Browser/worker endowment repairs adapted from @lavamoat/webpack runtime repairs
// so @onekeyhq/lavamoat-rspack stays self-contained without depending on @lavamoat/webpack.

const EVENT_SETTER_REPAIR = `
if ('event' in globalThis) {
  globalThis.event = undefined;
}
`;

const GLOBAL_THIS_REPAIR = `
(function () {
  const { getOwnPropertyNames } = Object;
  function getPrototypeChain(value) {
    const protoChain = [];
    let current = value;
    while (current && (typeof current === 'object' || typeof current === 'function')) {
      protoChain.push(current);
      current = Reflect.getPrototypeOf(current);
    }
    return protoChain;
  }
  function elevateSecretPrototype(globalRef) {
    if (
      'window' in globalRef &&
      typeof globalRef.window === 'object' &&
      globalRef !== globalRef.window
    ) {
      const win = globalRef.window;
      const windowProtoChain = getPrototypeChain(win);
      const globalProtoChain = getPrototypeChain(globalRef);
      windowProtoChain.pop();
      const considerKeys = windowProtoChain.flatMap((proto) => getOwnPropertyNames(proto));
      const globalKeys = new Set(globalProtoChain.flatMap((proto) => getOwnPropertyNames(proto)));
      for (const key of considerKeys) {
        if (!globalKeys.has(key) && key in globalThis && typeof win[key] !== 'undefined') {
          try {
            globalRef[key] = globalRef[key];
          } catch {}
        }
      }
    }
    return globalRef;
  }
  elevateSecretPrototype(globalThis);
})();
`;

const MESSAGE_EVENT_REPAIR = `
(function () {
  if (typeof MessageEvent === 'undefined' || !MessageEvent.prototype) {
    return;
  }
  const { defineProperty } = Object;
  const { call } = Function.prototype;
  const messageToGlobalMap = new WeakMap();
  const theRealGlobalThis = globalThis;
  const mep = MessageEvent.prototype;
  const lastResortGlobal = new Compartment().globalThis;
  const original = Object.getOwnPropertyDescriptor(mep, 'source');
  if (original && original.get) {
    const sourceGetter = call.bind(original.get);
    defineProperty(mep, 'source', {
      ...original,
      get() {
        const w = sourceGetter(this);
        if (w === theRealGlobalThis || w === theRealGlobalThis.window) {
          return messageToGlobalMap.get(this) || lastResortGlobal;
        }
        return w;
      },
    });
  }
  exports.MessageEvent = (endowments, _realGlobal, packageCompartmentGlobal) => {
    const originalConstructor = endowments.MessageEvent;
    if (!originalConstructor) return;
    endowments.MessageEvent = function MessageEvent(type, eventInitDict) {
      const nestedResult = new originalConstructor(type, eventInitDict);
      messageToGlobalMap.set(nestedResult, packageCompartmentGlobal);
      return nestedResult;
    };
    endowments.MessageEvent.prototype = originalConstructor.prototype;
  };
  const listenerMapsByGlobal = new WeakMap();
  const getCaptureFlag = (options) =>
    Boolean(typeof options === 'boolean' ? options : options && options.capture);
  const getListenerBucket = (compartmentGlobal, listener, createIfMissing) => {
    let byListener = listenerMapsByGlobal.get(compartmentGlobal);
    if (!byListener) {
      if (!createIfMissing) return undefined;
      byListener = new WeakMap();
      listenerMapsByGlobal.set(compartmentGlobal, byListener);
    }
    let byCapture = byListener.get(listener);
    if (!byCapture) {
      if (!createIfMissing) return undefined;
      byCapture = new Map();
      byListener.set(listener, byCapture);
    }
    return byCapture;
  };
  exports.addEventListener = (endowments, realGlobal, packageCompartmentGlobal) => {
    const originalListener = endowments.addEventListener;
    if (!originalListener) return;
    endowments.addEventListener = (type, listener, options) => {
      if (
        type === 'message' &&
        (typeof listener === 'function' ||
          (typeof listener === 'object' && listener !== null))
      ) {
        const capture = getCaptureFlag(options);
        const bucket = getListenerBucket(packageCompartmentGlobal, listener, true);
        let wrappedListener = bucket.get(capture);
        if (!wrappedListener) {
          const isOnce = Boolean(
            typeof options === 'object' && options !== null && options.once,
          );
          wrappedListener = (event) => {
            if (isOnce) {
              bucket.delete(capture);
            }
            messageToGlobalMap.set(event, packageCompartmentGlobal);
            if (typeof listener === 'function') {
              return listener.call(packageCompartmentGlobal, event);
            }
            if (typeof listener.handleEvent === 'function') {
              return listener.handleEvent(event);
            }
            return undefined;
          };
          bucket.set(capture, wrappedListener);
        }
        return originalListener.call(realGlobal, type, wrappedListener, options);
      }
      return originalListener.call(packageCompartmentGlobal, type, listener, options);
    };
  };
  exports.removeEventListener = (endowments, realGlobal, packageCompartmentGlobal) => {
    const originalRemove = endowments.removeEventListener;
    if (!originalRemove) return;
    endowments.removeEventListener = (type, listener, options) => {
      if (
        type === 'message' &&
        (typeof listener === 'function' ||
          (typeof listener === 'object' && listener !== null))
      ) {
        const capture = getCaptureFlag(options);
        const bucket = getListenerBucket(packageCompartmentGlobal, listener, false);
        const wrappedListener = bucket && bucket.get(capture);
        if (wrappedListener) {
          bucket.delete(capture);
          return originalRemove.call(realGlobal, type, wrappedListener, options);
        }
      }
      return originalRemove.call(packageCompartmentGlobal, type, listener, options);
    };
  };
})();
`;

const REPAIRS = [
  { target: ['event'], source: EVENT_SETTER_REPAIR },
  { target: ['globalThis'], source: GLOBAL_THIS_REPAIR },
  {
    target: ['MessageEvent', 'addEventListener', 'removeEventListener'],
    source: MESSAGE_EVENT_REPAIR,
  },
];

function buildRepairs(policy, skipRepairs) {
  const repairsAvailable =
    Array.isArray(skipRepairs) && skipRepairs.length > 0
      ? REPAIRS.filter(
          (repair) =>
            !repair.target.some((target) => skipRepairs.includes(target)),
        )
      : REPAIRS;

  const allGlobalsInvolved = new Set(['globalThis']);
  for (const resource of Object.values(policy?.resources || {})) {
    if (resource?.globals) {
      for (const globalKey of Object.keys(resource.globals)) {
        allGlobalsInvolved.add(globalKey.split('.')[0]);
      }
    }
  }

  return repairsAvailable
    .filter((repair) =>
      repair.target.some((target) => allGlobalsInvolved.has(target)),
    )
    .map((repair) => repair.source)
    .join(';\n;');
}

module.exports = {
  buildRepairs,
};
